import crypto from 'node:crypto'
import { getServerEnv } from '@/server/env.ts'
import type { ServerEnv } from '@/server/env.ts'
import {
  DOKU_INVOICE_PREFIX,
  DOKU_MAX_DUE_MINUTES,
  MAX_DOKU_INVOICE_NUMBER_LENGTH,
} from '@/lib/schema/payments.ts'

export type DokuErrorCode =
  | 'CONFIG_ERROR'
  | 'API_ERROR'
  | 'INVALID_SIGNATURE'
  | 'TIMESTAMP_EXPIRED'
  | 'INVALID_PAYLOAD'
  | 'CLIENT_MISMATCH'

/** Structured domain error raised by DOKU Checkout, Check Status, and Webhook verification. */
export class DokuError extends Error {
  readonly code: DokuErrorCode
  readonly statusCode: number

  constructor(code: DokuErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'DokuError'
    this.code = code
    this.statusCode = statusCode
  }
}

export type DokuFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>

export interface DokuServiceDeps {
  env?: Partial<ServerEnv>
  fetchImpl?: DokuFetch
  now?: () => Date
}

export interface CreateDokuInvoiceParams {
  orderId: string
  amount: number // Whole rupiah > 0
  invoiceNumber: string
  clientName: string
  clientEmail: string
  description: string
  callbackUrl: string
  callbackUrlResult?: string
  paymentDueMinutes?: number // Clamped 1..1440 (24h)
}

export interface DokuInvoiceResult {
  invoiceNumber: string
  paymentUrl: string
  sessionId?: string
  expiresAt: Date
}

export type DokuVerifiedStatus =
  | 'paid'
  | 'expired'
  | 'ignored_failed'
  | 'refunded'
  | 'pending'

export interface DokuWebhookEvent {
  invoiceNumber: string
  hintOrderId: string | null
  amount: number
  status: DokuVerifiedStatus
  transactionStatus: string
  paymentMethod?: string
  rawBody: string
}

export interface DokuOrderStatusResult {
  invoiceNumber: string
  amount: number
  status: 'paid' | 'expired' | 'refunded' | 'pending'
  transactionStatus: string
  dokuOrderStatus?: string
  paymentMethod?: string
  rawBody: string
}

function resolveDokuRuntime(deps?: DokuServiceDeps) {
  const baseEnv = getServerEnv()
  const merged: ServerEnv = {
    ...baseEnv,
    ...deps?.env,
  }
  const clientId = merged.DOKU_CLIENT_ID?.trim() || ''
  const secretKey = merged.DOKU_SECRET_KEY?.trim() || ''

  if (!clientId || !secretKey) {
    throw new DokuError(
      'CONFIG_ERROR',
      'Kredensial DOKU (DOKU_CLIENT_ID, DOKU_SECRET_KEY) belum dikonfigurasi.',
      503,
    )
  }

  return {
    clientId,
    secretKey,
    baseUrl: merged.DOKU_IS_PRODUCTION
      ? 'https://api.doku.com'
      : 'https://api-sandbox.doku.com',
    notificationPath: merged.DOKU_NOTIFICATION_PATH || '/api/payments/webhook/doku',
    appBaseUrl: merged.BETTER_AUTH_URL.replace(/\/+$/, ''),
    fetchImpl: deps?.fetchImpl ?? fetch,
    now: deps?.now ?? (() => new Date()),
  }
}

function sanitizeDokuError(errorText: string): string {
  return errorText.replace(/[a-zA-Z0-9_-]{20,}/g, '[REDACTED]')
}

function buildDokuSignature(params: {
  clientId: string
  requestId: string
  requestTimestamp: string
  requestTarget: string
  secretKey: string
  rawBody?: string
}): string {
  const lines = [
    `Client-Id:${params.clientId}`,
    `Request-Id:${params.requestId}`,
    `Request-Timestamp:${params.requestTimestamp}`,
    `Request-Target:${params.requestTarget}`,
  ]

  if (typeof params.rawBody === 'string') {
    const digest = crypto
      .createHash('sha256')
      .update(params.rawBody, 'utf8')
      .digest('base64')
    lines.push(`Digest:${digest}`)
  }

  const componentString = lines.join('\n')
  const hmac = crypto
    .createHmac('sha256', params.secretKey)
    .update(componentString, 'utf8')
    .digest('base64')

  return `HMACSHA256=${hmac}`
}

function formatDokuUtcTimestamp(date: Date): string {
  return `${date.toISOString().slice(0, 19)}Z`
}

/** Generates a DOKU Credit Card & KKI compliant alphanumeric invoice number (`<= 30` chars). */
export function generateDokuInvoiceNumber(now: Date = new Date()): string {
  const tsPart = Math.floor(now.getTime()).toString(36).toUpperCase()
  const randPart = crypto.randomBytes(5).toString('hex').toUpperCase()
  return `${DOKU_INVOICE_PREFIX}${tsPart}${randPart}`.slice(
    0,
    MAX_DOKU_INVOICE_NUMBER_LENGTH,
  )
}

/** Parses DOKU `response.payment.expired_date` (`yyyyMMddHHmmss` UTC+7 / WIB) into a UTC `Date`. */
export function parseDokuExpiredDateWib(value: string | undefined): Date | null {
  if (!value || !/^\d{14}$/.test(value)) {
    return null
  }
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(4, 6))
  const day = Number(value.slice(6, 8))
  const hour = Number(value.slice(8, 10))
  const minute = Number(value.slice(10, 12))
  const second = Number(value.slice(12, 14))

  const utcMs = Date.UTC(year, month - 1, day, hour - 7, minute, second)
  const reconstructedWib = new Date(utcMs + 7 * 3_600_000)

  if (
    reconstructedWib.getUTCFullYear() !== year ||
    reconstructedWib.getUTCMonth() !== month - 1 ||
    reconstructedWib.getUTCDate() !== day ||
    reconstructedWib.getUTCHours() !== hour ||
    reconstructedWib.getUTCMinutes() !== minute ||
    reconstructedWib.getUTCSeconds() !== second
  ) {
    return null
  }

  return new Date(utcMs)
}

/**
 * Creates a DOKU Checkout hosted payment URL using Non-SNAP HMAC-SHA256 signing.
 * Synchronizes `payment_due_date` (`1..1440` min) with the 24-hour escrow payment window.
 */
export async function createDokuCheckoutInvoice(
  params: CreateDokuInvoiceParams,
  deps?: DokuServiceDeps,
): Promise<DokuInvoiceResult> {
  if (
    !params.invoiceNumber ||
    params.invoiceNumber.length > MAX_DOKU_INVOICE_NUMBER_LENGTH
  ) {
    throw new DokuError(
      'INVALID_PAYLOAD',
      `Nomor invoice DOKU maksimal ${MAX_DOKU_INVOICE_NUMBER_LENGTH} karakter.`,
      400,
    )
  }

  const runtime = resolveDokuRuntime(deps)
  const now = runtime.now()
  const requestedMinutes = params.paymentDueMinutes ?? DOKU_MAX_DUE_MINUTES
  const clampedDueMinutes = Math.min(
    DOKU_MAX_DUE_MINUTES,
    Math.max(1, Math.floor(requestedMinutes)),
  )

  const targetPath = '/checkout/v1/payment'
  const requestId = `req-${now.getTime()}-${crypto.randomBytes(4).toString('hex')}`
  const timestamp = formatDokuUtcTimestamp(now)

  const payload = {
    order: {
      amount: params.amount,
      invoice_number: params.invoiceNumber,
      currency: 'IDR',
      auto_redirect: true,
      callback_url: params.callbackUrl,
      ...(params.callbackUrlResult
        ? { callback_url_result: params.callbackUrlResult }
        : {}),
      line_items: [
        {
          name: params.description.slice(0, 50),
          price: params.amount,
          quantity: 1,
        },
      ],
    },
    payment: {
      payment_due_date: clampedDueMinutes,
    },
    customer: {
      name: params.clientName,
      email: params.clientEmail,
    },
    additional_info: {
      order_id: params.orderId,
      override_notification_url: `${runtime.appBaseUrl}${runtime.notificationPath}`,
    },
  }

  const rawBody = JSON.stringify(payload)
  const signature = buildDokuSignature({
    clientId: runtime.clientId,
    requestId,
    requestTimestamp: timestamp,
    requestTarget: targetPath,
    secretKey: runtime.secretKey,
    rawBody,
  })

  const response = await runtime.fetchImpl(`${runtime.baseUrl}${targetPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Client-Id': runtime.clientId,
      'Request-Id': requestId,
      'Request-Timestamp': timestamp,
      Signature: signature,
    },
    body: rawBody,
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new DokuError(
      'API_ERROR',
      `DOKU Checkout API error (${response.status}): ${sanitizeDokuError(errorText)}`,
      502,
    )
  }

  const data = (await response.json()) as {
    response?: {
      payment?: { url?: string; expired_date?: string }
      order?: { invoice_number?: string; session_id?: string }
    }
  }

  const paymentUrl = data.response?.payment?.url
  if (!paymentUrl) {
    throw new DokuError(
      'API_ERROR',
      'DOKU Checkout API tidak mengembalikan URL pembayaran.',
      502,
    )
  }

  const computedExpiry = new Date(now.getTime() + clampedDueMinutes * 60_000)
  const dokuExpiry = parseDokuExpiredDateWib(data.response?.payment?.expired_date)
  const effectiveExpiry =
    dokuExpiry && dokuExpiry.getTime() < computedExpiry.getTime()
      ? dokuExpiry
      : computedExpiry

  return {
    invoiceNumber: params.invoiceNumber,
    paymentUrl,
    sessionId: data.response?.order?.session_id,
    expiresAt: effectiveExpiry,
  }
}

/**
 * Verifies incoming DOKU HTTP Notification webhook using timing-safe HMAC-SHA256 over raw body.
 * Ignores Checkout channel `FAILED` attempts per DOKU Checkout Best Practice.
 */
export function verifyDokuWebhook(
  headers: Record<string, string | undefined>,
  rawBody: string,
  deps?: Pick<DokuServiceDeps, 'env' | 'now'>,
): DokuWebhookEvent {
  const runtime = resolveDokuRuntime(deps)

  const getHeader = (name: string): string | undefined => {
    const lower = name.toLowerCase()
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) {
        return v
      }
    }
    return undefined
  }

  const clientIdHeader = getHeader('Client-Id')
  const requestIdHeader = getHeader('Request-Id')
  const timestampHeader = getHeader('Request-Timestamp')
  const signatureHeader = getHeader('Signature')

  if (
    !clientIdHeader ||
    !requestIdHeader ||
    !timestampHeader ||
    !signatureHeader
  ) {
    throw new DokuError(
      'INVALID_PAYLOAD',
      'Header notifikasi DOKU tidak lengkap.',
      400,
    )
  }

  if (clientIdHeader !== runtime.clientId) {
    throw new DokuError('CLIENT_MISMATCH', 'Client-Id DOKU tidak cocok.', 400)
  }

  const nowMs = runtime.now().getTime()
  const reqTime = new Date(timestampHeader).getTime()
  if (Number.isNaN(reqTime) || Math.abs(nowMs - reqTime) > 300 * 1000) {
    throw new DokuError(
      'TIMESTAMP_EXPIRED',
      'Timestamp notifikasi DOKU kedaluwarsa (> 300 detik).',
      400,
    )
  }

  const expectedSignature = buildDokuSignature({
    clientId: clientIdHeader,
    requestId: requestIdHeader,
    requestTimestamp: timestampHeader,
    requestTarget: runtime.notificationPath,
    secretKey: runtime.secretKey,
    rawBody,
  })

  const signatureBuffer = Buffer.from(signatureHeader, 'utf8')
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8')
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    throw new DokuError(
      'INVALID_SIGNATURE',
      'Signature webhook DOKU tidak valid.',
      400,
    )
  }

  let parsedBody: Record<string, unknown>
  try {
    parsedBody = JSON.parse(rawBody) as Record<string, unknown>
  } catch {
    throw new DokuError(
      'INVALID_PAYLOAD',
      'Payload JSON webhook DOKU tidak valid.',
      400,
    )
  }

  const orderPayload = (parsedBody.order as Record<string, unknown> | undefined) ?? {}
  const transactionPayload =
    (parsedBody.transaction as Record<string, unknown> | undefined) ?? {}
  const channelPayload =
    (parsedBody.channel as Record<string, unknown> | undefined) ?? {}
  const additionalInfo =
    (parsedBody.additional_info as Record<string, unknown> | undefined) ?? {}

  const invoiceNumber =
    typeof orderPayload.invoice_number === 'string'
      ? orderPayload.invoice_number.trim()
      : ''
  if (!invoiceNumber) {
    throw new DokuError(
      'INVALID_PAYLOAD',
      'Nomor invoice pada notifikasi DOKU kosong.',
      400,
    )
  }

  const amount = Number(orderPayload.amount ?? 0)
  const transStatus =
    typeof transactionPayload.status === 'string'
      ? transactionPayload.status.toUpperCase()
      : ''

  let status: DokuVerifiedStatus = 'pending'
  if (transStatus === 'SUCCESS') {
    status = 'paid'
  } else if (transStatus === 'EXPIRED') {
    status = 'expired'
  } else if (transStatus === 'FAILED') {
    status = 'ignored_failed'
  } else if (transStatus === 'REFUNDED') {
    status = 'refunded'
  }

  return {
    invoiceNumber,
    hintOrderId:
      typeof additionalInfo.order_id === 'string' &&
      additionalInfo.order_id.trim().length > 0
        ? additionalInfo.order_id.trim()
        : null,
    amount: Number.isFinite(amount) ? amount : 0,
    status,
    transactionStatus: transStatus,
    paymentMethod:
      typeof channelPayload.id === 'string' ? channelPayload.id : undefined,
    rawBody,
  }
}

/**
 * Queries DOKU Check Status API (`GET /orders/v1/status/{invoiceNumber}`) as reconciliation fallback.
 * Non-SNAP GET signature explicitly omits `Digest:`.
 */
export async function checkDokuOrderStatus(
  invoiceNumber: string,
  deps?: DokuServiceDeps,
): Promise<DokuOrderStatusResult | null> {
  const runtime = resolveDokuRuntime(deps)
  const now = runtime.now()
  const requestId = `req-${now.getTime()}-${crypto.randomBytes(4).toString('hex')}`
  const timestamp = formatDokuUtcTimestamp(now)
  const targetPath = `/orders/v1/status/${encodeURIComponent(invoiceNumber)}`

  const signature = buildDokuSignature({
    clientId: runtime.clientId,
    requestId,
    requestTimestamp: timestamp,
    requestTarget: targetPath,
    secretKey: runtime.secretKey,
  })

  const response = await runtime.fetchImpl(`${runtime.baseUrl}${targetPath}`, {
    method: 'GET',
    headers: {
      'Client-Id': runtime.clientId,
      'Request-Id': requestId,
      'Request-Timestamp': timestamp,
      Signature: signature,
    },
  })

  if (response.status === 404) {
    return null
  }

  const rawBody = await response.text()
  if (!response.ok) {
    throw new DokuError(
      'API_ERROR',
      `DOKU Check Status API error (${response.status}): ${sanitizeDokuError(rawBody)}`,
      502,
    )
  }

  let body: Record<string, unknown>
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>
  } catch {
    throw new DokuError(
      'INVALID_PAYLOAD',
      'Respons JSON DOKU Check Status tidak valid.',
      502,
    )
  }

  const orderObj = (body.order as Record<string, unknown> | undefined) ?? {}
  const txObj = (body.transaction as Record<string, unknown> | undefined) ?? {}
  const channelObj = (body.channel as Record<string, unknown> | undefined) ?? {}

  const resolvedInvoice =
    typeof orderObj.invoice_number === 'string' &&
    orderObj.invoice_number.trim().length > 0
      ? orderObj.invoice_number.trim()
      : invoiceNumber
  const transStatus =
    typeof txObj.status === 'string' ? txObj.status.toUpperCase() : ''
  const dokuOrderStatus =
    typeof orderObj.status === 'string' ? orderObj.status.toUpperCase() : undefined
  const amount = Number(orderObj.amount ?? 0)

  let status: DokuOrderStatusResult['status'] = 'pending'
  if (transStatus === 'SUCCESS') {
    status = 'paid'
  } else if (
    transStatus === 'EXPIRED' ||
    dokuOrderStatus === 'ORDER_EXPIRED'
  ) {
    status = 'expired'
  } else if (transStatus === 'REFUNDED') {
    status = 'refunded'
  }

  return {
    invoiceNumber: resolvedInvoice,
    amount: Number.isFinite(amount) ? amount : 0,
    status,
    transactionStatus: transStatus,
    dokuOrderStatus,
    paymentMethod:
      typeof channelObj.id === 'string' ? channelObj.id : undefined,
    rawBody,
  }
}
