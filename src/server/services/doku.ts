import crypto from 'node:crypto'
import { getServerEnv } from '@/server/env.ts'

export interface CreateDokuInvoiceParams {
  orderId: string
  amount: number // Rupiah bulat
  invoiceNumber: string
  clientName: string
  clientEmail: string
  description: string
  callbackUrl: string
}

export interface DokuInvoiceResult {
  invoiceNumber: string
  paymentUrl: string
  sessionId?: string
  expiresAt: Date
}

export interface DokuWebhookEvent {
  orderId: string
  invoiceNumber: string
  amount: number
  status: 'paid' | 'failed' | 'refunded' | 'pending'
  transactionStatus: string
  paymentMethod?: string
  rawBody: string
}

/**
 * Creates DOKU Checkout sandbox hosted payment URL.
 * Protocol: Non-SNAP HMAC-SHA256 over raw JSON payload with Digest.
 */
export async function createDokuCheckoutInvoice(
  params: CreateDokuInvoiceParams
): Promise<DokuInvoiceResult> {
  const env = getServerEnv()

  if (!env.DOKU_CLIENT_ID || !env.DOKU_SECRET_KEY) {
    throw new Error('DOKU credentials (DOKU_CLIENT_ID, DOKU_SECRET_KEY) are not configured.')
  }

  const baseUrl = env.DOKU_IS_PRODUCTION
    ? 'https://api.doku.com'
    : 'https://api-sandbox.doku.com'
  const targetPath = '/checkout/v1/payment'
  const requestId = `req-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  const timestamp = `${new Date().toISOString().slice(0, 19)}Z`

  const payload = {
    order: {
      amount: params.amount,
      invoice_number: params.invoiceNumber,
      currency: 'IDR',
      callback_url: params.callbackUrl,
      line_items: [
        {
          name: params.description.slice(0, 50),
          price: params.amount,
          quantity: 1,
        },
      ],
    },
    payment: {
      payment_due_date: 60, // 60 menit
    },
    customer: {
      name: params.clientName,
      email: params.clientEmail,
    },
    additional_info: {
      order_id: params.orderId,
      override_notification_url: `${env.BETTER_AUTH_URL}${env.DOKU_NOTIFICATION_PATH}`,
    },
  }

  const rawBody = JSON.stringify(payload)
  const digest = crypto.createHash('sha256').update(rawBody).digest('base64')
  const signatureComponents = `Client-Id:${env.DOKU_CLIENT_ID}\nRequest-Id:${requestId}\nRequest-Timestamp:${timestamp}\nRequest-Target:${targetPath}\nDigest:${digest}`
  const signature = `HMACSHA256=${crypto
    .createHmac('sha256', env.DOKU_SECRET_KEY)
    .update(signatureComponents)
    .digest('base64')}`

  const response = await fetch(`${baseUrl}${targetPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Client-Id': env.DOKU_CLIENT_ID,
      'Request-Id': requestId,
      'Request-Timestamp': timestamp,
      Signature: signature,
    },
    body: rawBody,
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`DOKU Checkout API Error (${response.status}): ${errorText}`)
  }

  const data = (await response.json()) as {
    response: {
      payment: { url: string }
      order: { invoice_number: string; session_id?: string }
    }
  }

  return {
    invoiceNumber: params.invoiceNumber,
    paymentUrl: data.response.payment.url,
    sessionId: data.response.order.session_id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
  }
}

/**
 * Verifies incoming DOKU Webhook notification.
 * Performs timing-safe HMAC-SHA256 verification over raw request body and validates timestamp drift.
 */
export function verifyDokuWebhook(
  headers: Record<string, string | undefined>,
  rawBody: string
): DokuWebhookEvent {
  const env = getServerEnv()

  if (!env.DOKU_CLIENT_ID || !env.DOKU_SECRET_KEY) {
    throw new Error('DOKU credentials are not configured.')
  }

  const getHeader = (name: string): string | undefined => {
    const lower = name.toLowerCase()
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) return v
    }
    return undefined
  }

  const clientIdHeader = getHeader('Client-Id')
  const requestIdHeader = getHeader('Request-Id')
  const timestampHeader = getHeader('Request-Timestamp')
  const signatureHeader = getHeader('Signature')

  if (!clientIdHeader || !requestIdHeader || !timestampHeader || !signatureHeader) {
    throw new Error('Missing required DOKU webhook headers')
  }

  if (clientIdHeader !== env.DOKU_CLIENT_ID) {
    throw new Error('DOKU Client-Id mismatch')
  }

  // Verify timestamp drift (< 300s)
  const reqTime = new Date(timestampHeader).getTime()
  if (Number.isNaN(reqTime) || Math.abs(Date.now() - reqTime) > 300 * 1000) {
    throw new Error('DOKU webhook timestamp expired (> 300s drift)')
  }

  // Re-compute signature
  const digest = crypto.createHash('sha256').update(rawBody).digest('base64')
  const targetPath = env.DOKU_NOTIFICATION_PATH
  const componentString = `Client-Id:${clientIdHeader}\nRequest-Id:${requestIdHeader}\nRequest-Timestamp:${timestampHeader}\nRequest-Target:${targetPath}\nDigest:${digest}`
  const expectedSignature = `HMACSHA256=${crypto
    .createHmac('sha256', env.DOKU_SECRET_KEY)
    .update(componentString)
    .digest('base64')}`

  const signatureBuffer = Buffer.from(signatureHeader, 'utf8')
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8')

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    throw new Error('Invalid DOKU signature')
  }

  const body = JSON.parse(rawBody) as {
    order?: { invoice_number?: string; amount?: number }
    transaction?: { status?: string; reference_number?: string }
    channel?: { id?: string }
    additional_info?: { order_id?: string }
  }

  const orderPayload = body.order || {}
  const transactionPayload = body.transaction || {}
  const channelPayload = body.channel || {}
  const additionalInfo = body.additional_info || {}

  const invoiceNumber = orderPayload.invoice_number || ''
  const orderId = additionalInfo.order_id || invoiceNumber
  const amount = Number(orderPayload.amount || 0)
  const transStatus = (transactionPayload.status || '').toUpperCase()

  let status: 'paid' | 'failed' | 'refunded' | 'pending' = 'pending'
  if (transStatus === 'SUCCESS') {
    status = 'paid'
  } else if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(transStatus)) {
    status = 'failed'
  } else if (transStatus === 'REFUNDED') {
    status = 'refunded'
  }

  return {
    orderId,
    invoiceNumber,
    amount,
    status,
    transactionStatus: transStatus,
    paymentMethod: channelPayload.id,
    rawBody,
  }
}
