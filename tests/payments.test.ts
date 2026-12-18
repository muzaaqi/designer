import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import crypto from 'node:crypto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider } from '@tanstack/react-router'
import { describe, expect, test } from 'bun:test'
import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getRouter } from '@/router'
import type { SessionUser } from '@/lib/schema/auth'
import { ledgerEntries, orders, payments } from '@/server/db/schema/index'
import {
  PAYMENT_VALIDITY_WINDOW_MS,
  getPaymentExpiryAt,
  resolveEffectiveOrderStatus,
} from '@/lib/schema/orders'

const BASE_NOW = new Date('2026-11-30T10:00:00.000Z')

const clientUser: SessionUser = {
  id: 'cli-1',
  email: 'client@example.com',
  name: 'Sinta Client',
  image: null,
  role: 'client',
}

describe('Task 1: Payment Schema Constraints, 24h Expiry Sync & Payment Contracts', () => {
  test('exposes orders.payment_expires_at, payments columns/partial unique index, and ledger unique order+entry index', () => {
    const orderCols = getTableColumns(orders)
    expect(orderCols.paymentExpiresAt.name).toBe('payment_expires_at')

    expect(getTableName(payments)).toBe('payments')
    const paymentCols = getTableColumns(payments)
    expect(paymentCols.expiresAt.name).toBe('expires_at')
    expect(paymentCols.paymentMethod.name).toBe('payment_method')

    const paymentConfig = getTableConfig(payments)
    const pendingIdx = paymentConfig.indexes.find(
      (idx) => idx.config.name === 'payments_order_pending_uidx',
    )
    expect(pendingIdx?.config.unique).toBe(true)
    expect(
      pendingIdx?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['order_id'])

    const ledgerConfig = getTableConfig(ledgerEntries)
    const ledgerUid = ledgerConfig.indexes.find(
      (idx) => idx.config.name === 'ledger_entries_order_type_uidx',
    )
    expect(ledgerUid?.config.unique).toBe(true)
    expect(
      ledgerUid?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['order_id', 'entry_type'])
  })

  test('resolveEffectiveOrderStatus enforces 24h awaiting_payment -> payment_expired while keeping paid/cancelled untouched', () => {
    expect(PAYMENT_VALIDITY_WINDOW_MS).toBe(24 * 60 * 60 * 1000)

    const acceptedAt = BASE_NOW
    const exactDeadline = getPaymentExpiryAt(acceptedAt)
    expect(exactDeadline.getTime()).toBe(BASE_NOW.getTime() + 24 * 60 * 60 * 1000)

    // Exact boundary stays awaiting_payment
    expect(
      resolveEffectiveOrderStatus({
        status: 'awaiting_payment',
        createdAt: new Date(BASE_NOW.getTime() - 48 * 60 * 60 * 1000),
        activeOfferExpiresAt: new Date(BASE_NOW.getTime() - 12 * 60 * 60 * 1000),
        paymentExpiresAt: exactDeadline,
        now: exactDeadline,
      }),
    ).toBe('awaiting_payment')

    // 1ms past paymentExpiresAt becomes payment_expired
    expect(
      resolveEffectiveOrderStatus({
        status: 'awaiting_payment',
        createdAt: new Date(BASE_NOW.getTime() - 48 * 60 * 60 * 1000),
        activeOfferExpiresAt: null,
        paymentExpiresAt: exactDeadline,
        now: new Date(exactDeadline.getTime() + 1),
      }),
    ).toBe('payment_expired')

    // Falls back cleanly to paymentUpdatedAt + 24h when paymentExpiresAt is null
    expect(
      resolveEffectiveOrderStatus({
        status: 'awaiting_payment',
        createdAt: new Date(BASE_NOW.getTime() - 72 * 60 * 60 * 1000),
        activeOfferExpiresAt: null,
        paymentExpiresAt: null,
        paymentUpdatedAt: BASE_NOW,
        now: new Date(BASE_NOW.getTime() + 24 * 60 * 60 * 1000 + 1),
      }),
    ).toBe('payment_expired')

    // Paid/cancelled statuses never downgrade to payment_expired
    for (const fixedStatus of ['consultation', 'completed', 'cancelled'] as const) {
      expect(
        resolveEffectiveOrderStatus({
          status: fixedStatus,
          createdAt: new Date(BASE_NOW.getTime() - 99 * 60 * 60 * 1000),
          activeOfferExpiresAt: null,
          paymentExpiresAt: new Date(BASE_NOW.getTime() - 10_000),
          now: BASE_NOW,
        }),
      ).toBe(fixedStatus)
    }
  })

  test('payment DTOs and computeDokuDueMinutes clamp 1..1440 minutes and validate summary contracts', async () => {
    const {
      DOKU_INVOICE_PREFIX,
      DOKU_MAX_DUE_MINUTES,
      MAX_DOKU_INVOICE_NUMBER_LENGTH,
      ORDER_PAYMENT_MAX_POLL_MS,
      ORDER_PAYMENT_POLL_INTERVAL_MS,
      computeDokuDueMinutes,
      createOrderPaymentInputSchema,
      createOrderPaymentResultSchema,
      orderPaymentSummarySchema,
      reconcileOrderPaymentInputSchema,
      resolvePaymentDeadline,
    } = await import('@/lib/schema/payments')

    expect(DOKU_INVOICE_PREFIX).toBe('DSN')
    expect(MAX_DOKU_INVOICE_NUMBER_LENGTH).toBe(30)
    expect(DOKU_MAX_DUE_MINUTES).toBe(1440)
    expect(ORDER_PAYMENT_POLL_INTERVAL_MS).toBe(3000)
    expect(ORDER_PAYMENT_MAX_POLL_MS).toBe(120_000)

    const fullDayDeadline = new Date(BASE_NOW.getTime() + 24 * 60 * 60 * 1000)
    expect(computeDokuDueMinutes(fullDayDeadline, BASE_NOW)).toBe(1440)
    expect(
      computeDokuDueMinutes(new Date(BASE_NOW.getTime() + 48 * 60 * 60 * 1000), BASE_NOW),
    ).toBe(1440)
    expect(computeDokuDueMinutes(new Date(BASE_NOW.getTime() + 15_000), BASE_NOW)).toBe(1)
    expect(computeDokuDueMinutes(BASE_NOW, BASE_NOW)).toBe(0)
    expect(computeDokuDueMinutes(new Date(BASE_NOW.getTime() - 1000), BASE_NOW)).toBe(0)

    const fallbackDeadline = resolvePaymentDeadline({
      paymentExpiresAt: null,
      orderPaymentExpiresAt: null,
      orderUpdatedAt: BASE_NOW,
    })
    expect(fallbackDeadline.getTime()).toBe(fullDayDeadline.getTime())

    expect(
      createOrderPaymentInputSchema.safeParse({ orderId: ' ord-1 ' }).data,
    ).toEqual({ orderId: 'ord-1' })
    expect(
      reconcileOrderPaymentInputSchema.parse({ orderId: 'ord-1' }),
    ).toEqual({ orderId: 'ord-1', reconcile: false })

    expect(
      createOrderPaymentResultSchema.safeParse({
        orderId: 'ord-1',
        invoiceNumber: 'DSN1234567890ABCDEF',
        paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/abc123',
        amount: 4_500_000,
        expiresAt: fullDayDeadline.toISOString(),
        reused: false,
      }).success,
    ).toBe(true)

    const summary = orderPaymentSummarySchema.parse({
      orderId: 'ord-1',
      orderStatus: 'awaiting_payment',
      effectiveStatus: 'awaiting_payment',
      designerName: 'Nadia Kusuma Studio',
      designerProfileId: 'prof-1',
      roomCategory: 'living_room',
      offer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 14,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
        status: 'accepted',
        expiresAt: fullDayDeadline.toISOString(),
        createdAt: BASE_NOW.toISOString(),
      },
      paymentExpiresAt: fullDayDeadline.toISOString(),
      payment: null,
      canPay: true,
      isPaid: false,
      isExpired: false,
    })
    expect(summary.canPay).toBe(true)
    expect(summary.payment).toBeNull()
  })

  test('acceptOfferLogic stamps 24h paymentExpiresAt and cancelOrderLogic enforces awaiting_payment expiry & cancels pending payments', async () => {
    const { acceptOfferLogic, cancelOrderLogic } = await import(
      '@/server/services/orders'
    )

    let recordedPatch:
      | {
          status: string
          paymentExpiresAt?: Date | null
        }
      | undefined
    let cancelledPendingCalled = false
    let paymentExpiredOrderId: string | null = null

    const createTx = (opts: {
      status: 'offered' | 'awaiting_payment'
      paymentExpiresAt?: Date | null
      updatedAt?: Date
    }) => ({
      findLockedOrder: async () => ({
        id: 'ord-1',
        briefId: 'brief-1',
        clientId: 'cli-1',
        designerId: 'des-1',
        status: opts.status,
        declineReason: null,
        activeOfferId: 'off-1',
        workStartedAt: null,
        deadlineAt: null,
        paymentExpiresAt: opts.paymentExpiresAt ?? null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: BASE_NOW,
        updatedAt: opts.updatedAt ?? BASE_NOW,
      }),
      findOfferById: async () => ({
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 10,
        deliverables: ['Denah 2D'],
        maxRevisions: 2,
        status: opts.status === 'offered' ? ('pending' as const) : ('accepted' as const),
        expiresAt: new Date(BASE_NOW.getTime() + 60_000),
        createdAt: BASE_NOW,
      }),
      markExpired: async () => {},
      markPaymentExpired: async (orderId: string) => {
        paymentExpiredOrderId = orderId
      },
      cancelPendingPayments: async () => {
        cancelledPendingCalled = true
      },
      supersedePendingOffers: async () => {},
      insertOffer: async () => {
        throw new Error('unused')
      },
      updateOfferStatus: async () => {},
      updateOrderState: async (
        _orderId: string,
        patch: { status: string; paymentExpiresAt?: Date | null },
      ) => {
        recordedPatch = patch
      },
    })

    await acceptOfferLogic(
      clientUser,
      { orderId: 'ord-1', offerId: 'off-1' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(createTx({ status: 'offered' })),
        now: () => BASE_NOW,
      },
    )

    expect(recordedPatch?.status).toBe('awaiting_payment')
    expect(recordedPatch?.paymentExpiresAt?.getTime()).toBe(
      BASE_NOW.getTime() + 24 * 60 * 60 * 1000,
    )

    // Cancelling valid awaiting_payment triggers cancelPendingPayments
    const cancelResult = await cancelOrderLogic(
      clientUser,
      { orderId: 'ord-1' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) =>
          fn(
            createTx({
              status: 'awaiting_payment',
              paymentExpiresAt: new Date(BASE_NOW.getTime() + 60_000),
            }),
          ),
        now: () => BASE_NOW,
      },
    )
    expect(cancelResult.status).toBe('cancelled')
    expect(cancelledPendingCalled).toBe(true)

    // Cancelling expired awaiting_payment marks payment_expired & throws CONFLICT
    await expect(
      cancelOrderLogic(
        clientUser,
        { orderId: 'ord-1' },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) =>
            fn(
              createTx({
                status: 'awaiting_payment',
                paymentExpiresAt: new Date(BASE_NOW.getTime() - 1000),
              }),
            ),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(paymentExpiredOrderId as unknown as string).toBe('ord-1')
  })
})

describe('Task 2: DOKU Checkout Adapter & Check Status Fallback', () => {
  const testEnv = {
    DOKU_CLIENT_ID: 'MCH-TEST-1234',
    DOKU_SECRET_KEY: 'test-doku-secret-key-xyz',
    DOKU_IS_PRODUCTION: false,
    DOKU_NOTIFICATION_PATH: '/api/payments/webhook/doku',
    BETTER_AUTH_URL: 'https://ruangdesain.example.com',
  }

  test('generateDokuInvoiceNumber emits strict alphanumeric <= 30 chars and parseDokuExpiredDateWib decodes UTC+7', async () => {
    const { generateDokuInvoiceNumber, parseDokuExpiredDateWib } =
      await import('@/server/services/doku')

    for (let i = 0; i < 10; i++) {
      const inv = generateDokuInvoiceNumber(BASE_NOW)
      expect(inv.startsWith('DSN')).toBe(true)
      expect(inv.length).toBeLessThanOrEqual(30)
      expect(/^[A-Z0-9]+$/.test(inv)).toBe(true)
    }

    const parsedWib = parseDokuExpiredDateWib('20261201020000')
    expect(parsedWib?.toISOString()).toBe('2026-11-30T19:00:00.000Z')
    expect(parseDokuExpiredDateWib('bad-date')).toBeNull()
    expect(parseDokuExpiredDateWib('20260230120000')).toBeNull()
  })

  test('createDokuCheckoutInvoice signs POST payload with 1440m window, auto_redirect, and sanitized errors', async () => {
    const { DokuError, createDokuCheckoutInvoice } = await import(
      '@/server/services/doku'
    )

    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody = ''

    const mockFetch = async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      capturedUrl = typeof input === 'string' ? input : input.toString()
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      capturedBody = String(init?.body ?? '')
      return new Response(
        JSON.stringify({
          response: {
            payment: {
              url: 'https://sandbox.doku.com/checkout-link-v2/tok-1',
              expired_date: '20261201170000',
            },
            order: {
              invoice_number: 'DSN1234567890',
              session_id: 'sess-xyz',
            },
          },
        }),
        { status: 200 },
      )
    }

    const result = await createDokuCheckoutInvoice(
      {
        orderId: 'ord-1',
        amount: 4_500_000,
        invoiceNumber: 'DSN1234567890',
        clientName: 'Sinta',
        clientEmail: 'sinta@example.com',
        description: 'Desain Ruang Tamu 3D',
        callbackUrl: 'https://ruangdesain.example.com/orders/ord-1/payment?from=doku',
        paymentDueMinutes: 1440,
      },
      { env: testEnv, fetchImpl: mockFetch, now: () => BASE_NOW },
    )

    expect(capturedUrl).toBe('https://api-sandbox.doku.com/checkout/v1/payment')
    const parsedBody = JSON.parse(capturedBody) as {
      order: { auto_redirect: boolean; callback_url: string; invoice_number: string }
      payment: { payment_due_date: number }
      additional_info: { override_notification_url: string }
    }
    expect(parsedBody.order.auto_redirect).toBe(true)
    expect(parsedBody.payment.payment_due_date).toBe(1440)
    expect(parsedBody.additional_info.override_notification_url).toBe(
      'https://ruangdesain.example.com/api/payments/webhook/doku',
    )

    // Verify exact POST HMAC-SHA256 signature with SHA256 Digest
    const expectedDigest = crypto
      .createHash('sha256')
      .update(capturedBody)
      .digest('base64')
    const expectedSigComponents = [
      `Client-Id:${testEnv.DOKU_CLIENT_ID}`,
      `Request-Id:${capturedHeaders['Request-Id']}`,
      `Request-Timestamp:${capturedHeaders['Request-Timestamp']}`,
      'Request-Target:/checkout/v1/payment',
      `Digest:${expectedDigest}`,
    ].join('\n')
    const expectedSig = `HMACSHA256=${crypto
      .createHmac('sha256', testEnv.DOKU_SECRET_KEY)
      .update(expectedSigComponents)
      .digest('base64')}`
    expect(capturedHeaders.Signature).toBe(expectedSig)

    expect(result.paymentUrl).toBe(
      'https://sandbox.doku.com/checkout-link-v2/tok-1',
    )
    expect(result.sessionId).toBe('sess-xyz')
    expect(result.expiresAt.toISOString()).toBe('2026-12-01T10:00:00.000Z')

    // Sanitizes secret-like tokens in error text
    const errorFetch = async () =>
      new Response(
        'Upstream failed token=super_long_secret_token_value_123456',
        { status: 500 },
      )

    await expect(
      createDokuCheckoutInvoice(
        {
          orderId: 'ord-1',
          amount: 4_500_000,
          invoiceNumber: 'DSN1234567890',
          clientName: 'Sinta',
          clientEmail: 'sinta@example.com',
          description: 'Desain',
          callbackUrl: 'https://ruangdesain.example.com/orders/ord-1/payment',
        },
        { env: testEnv, fetchImpl: errorFetch, now: () => BASE_NOW },
      ),
    ).rejects.toThrow(DokuError)

    try {
      await createDokuCheckoutInvoice(
        {
          orderId: 'ord-1',
          amount: 4_500_000,
          invoiceNumber: 'DSN1234567890',
          clientName: 'Sinta',
          clientEmail: 'sinta@example.com',
          description: 'Desain',
          callbackUrl: 'https://ruangdesain.example.com/orders/ord-1/payment',
        },
        { env: testEnv, fetchImpl: errorFetch, now: () => BASE_NOW },
      )
    } catch (err) {
      expect(err).toBeInstanceOf(DokuError)
      expect((err as Error).message).not.toContain('super_long_secret_token_value_123456')
      expect((err as Error).message).toContain('[REDACTED]')
    }
  })

  test('verifyDokuWebhook enforces raw-body Digest, 300s drift, invoiceNumber lookup, and ignores Checkout FAILED', async () => {
    const { DokuError, verifyDokuWebhook } = await import(
      '@/server/services/doku'
    )

    const signWebhook = (rawBody: string, tsDate: Date = BASE_NOW) => {
      const ts = `${tsDate.toISOString().slice(0, 19)}Z`
      const reqId = 'doku-req-1'
      const digest = crypto.createHash('sha256').update(rawBody).digest('base64')
      const sigBase = [
        `Client-Id:${testEnv.DOKU_CLIENT_ID}`,
        `Request-Id:${reqId}`,
        `Request-Timestamp:${ts}`,
        `Request-Target:${testEnv.DOKU_NOTIFICATION_PATH}`,
        `Digest:${digest}`,
      ].join('\n')
      const signature = `HMACSHA256=${crypto
        .createHmac('sha256', testEnv.DOKU_SECRET_KEY)
        .update(sigBase)
        .digest('base64')}`
      return {
        'client-id': testEnv.DOKU_CLIENT_ID,
        'request-id': reqId,
        'request-timestamp': ts,
        signature,
      }
    }

    // QRIS raw body with decimal 20000.00 & omitted additional_info
    const qrisRaw =
      '{"channel":{"id":"QRIS_DOKU"},"order":{"invoice_number":"DSNQRIS001","amount":20000.00},"transaction":{"status":"SUCCESS"},"extra_new_field":true}'
    const successEvent = verifyDokuWebhook(signWebhook(qrisRaw), qrisRaw, {
      env: testEnv,
      now: () => BASE_NOW,
    })
    expect(successEvent.invoiceNumber).toBe('DSNQRIS001')
    expect(successEvent.amount).toBe(20000)
    expect(successEvent.status).toBe('paid')
    expect(successEvent.paymentMethod).toBe('QRIS_DOKU')

    // DOKU Checkout FAILED must be mapped as ignored_failed
    const failedRaw = JSON.stringify({
      order: { invoice_number: 'DSNFAIL001', amount: '150000' },
      transaction: { status: 'FAILED' },
      channel: { id: 'EMONEY_OVO' },
    })
    const failedEvent = verifyDokuWebhook(signWebhook(failedRaw), failedRaw, {
      env: testEnv,
      now: () => BASE_NOW,
    })
    expect(failedEvent.status).toBe('ignored_failed')
    expect(failedEvent.amount).toBe(150000)

    // EXPIRED notification maps cleanly to expired
    const expiredRaw = JSON.stringify({
      order: { invoice_number: 'DSNEXP001', amount: 150000 },
      transaction: { status: 'EXPIRED' },
    })
    const expiredEvent = verifyDokuWebhook(signWebhook(expiredRaw), expiredRaw, {
      env: testEnv,
      now: () => BASE_NOW,
    })
    expect(expiredEvent.status).toBe('expired')

    // Rejects stale timestamp (> 300s), mismatched signature, wrong Client-Id, malformed JSON
    const staleHeaders = signWebhook(
      qrisRaw,
      new Date(BASE_NOW.getTime() - 301 * 1000),
    )
    expect(() =>
      verifyDokuWebhook(staleHeaders, qrisRaw, { env: testEnv, now: () => BASE_NOW }),
    ).toThrow(DokuError)

    const badSigHeaders = {
      ...signWebhook(qrisRaw),
      signature: 'HMACSHA256=tampered',
    }
    expect(() =>
      verifyDokuWebhook(badSigHeaders, qrisRaw, { env: testEnv, now: () => BASE_NOW }),
    ).toThrow(DokuError)

    const wrongClientHeaders = {
      ...signWebhook(qrisRaw),
      'client-id': 'MCH-OTHER',
    }
    expect(() =>
      verifyDokuWebhook(wrongClientHeaders, qrisRaw, {
        env: testEnv,
        now: () => BASE_NOW,
      }),
    ).toThrow(DokuError)

    const badJsonRaw = '{invalid-json'
    expect(() =>
      verifyDokuWebhook(signWebhook(badJsonRaw), badJsonRaw, {
        env: testEnv,
        now: () => BASE_NOW,
      }),
    ).toThrow(DokuError)
  })

  test('checkDokuOrderStatus signs GET without Digest, handles 404 null, SUCCESS paid, and ORDER_EXPIRED', async () => {
    const { checkDokuOrderStatus } = await import('@/server/services/doku')

    let capturedHeaders: Record<string, string> = {}
    let capturedUrl = ''

    const paidFetch = async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      capturedUrl = typeof input === 'string' ? input : input.toString()
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      expect(init?.method).toBe('GET')
      return new Response(
        JSON.stringify({
          order: {
            invoice_number: 'DSNSTATUS01',
            amount: 4_500_000,
            status: 'ORDER_GENERATED',
          },
          transaction: { status: 'SUCCESS' },
          channel: { id: 'VIRTUAL_ACCOUNT_BCA' },
        }),
        { status: 200 },
      )
    }

    const paidStatus = await checkDokuOrderStatus('DSNSTATUS01', {
      env: testEnv,
      fetchImpl: paidFetch,
      now: () => BASE_NOW,
    })

    expect(capturedUrl).toBe(
      'https://api-sandbox.doku.com/orders/v1/status/DSNSTATUS01',
    )
    const expectedGetComponents = [
      `Client-Id:${testEnv.DOKU_CLIENT_ID}`,
      `Request-Id:${capturedHeaders['Request-Id']}`,
      `Request-Timestamp:${capturedHeaders['Request-Timestamp']}`,
      'Request-Target:/orders/v1/status/DSNSTATUS01',
    ].join('\n')
    const expectedGetSig = `HMACSHA256=${crypto
      .createHmac('sha256', testEnv.DOKU_SECRET_KEY)
      .update(expectedGetComponents)
      .digest('base64')}`
    expect(capturedHeaders.Signature).toBe(expectedGetSig)
    expect(paidStatus?.status).toBe('paid')
    expect(paidStatus?.amount).toBe(4_500_000)
    expect(paidStatus?.paymentMethod).toBe('VIRTUAL_ACCOUNT_BCA')

    const notFoundFetch = async () =>
      new Response('Not found', { status: 404 })
    expect(
      await checkDokuOrderStatus('DSNMISSING', {
        env: testEnv,
        fetchImpl: notFoundFetch,
        now: () => BASE_NOW,
      }),
    ).toBeNull()

    const expiredOrderFetch = async () =>
      new Response(
        JSON.stringify({
          order: {
            invoice_number: 'DSNEXP02',
            amount: 4_500_000,
            status: 'ORDER_EXPIRED',
          },
          transaction: { status: 'PENDING' },
        }),
        { status: 200 },
      )
    const expiredStatus = await checkDokuOrderStatus('DSNEXP02', {
      env: testEnv,
      fetchImpl: expiredOrderFetch,
      now: () => BASE_NOW,
    })
    expect(expiredStatus?.status).toBe('expired')
  })
})

describe('Task 3: Escrow Payment Service, Idempotent Webhook Processor & Webhook Route', () => {
  const designerUser: SessionUser = {
    id: 'des-1',
    email: 'designer@example.com',
    name: 'Nadia Studio',
    image: null,
    role: 'designer',
  }

  const otherClientUser: SessionUser = {
    id: 'cli-other',
    email: 'other@example.com',
    name: 'Other Client',
    image: null,
    role: 'client',
  }

  test('getOrderPaymentSummaryLogic and createOrReuseOrderPaymentLogic enforce auth, ownership, and 24h expiry', async () => {
    const { PaymentError, createOrReuseOrderPaymentLogic, getOrderPaymentSummaryLogic } =
      await import('@/server/services/payments')

    await expect(
      getOrderPaymentSummaryLogic(null, 'ord-1', {}, { isDbConfigured: () => true }),
    ).rejects.toThrow(PaymentError)

    await expect(
      getOrderPaymentSummaryLogic(
        designerUser,
        'ord-1',
        {},
        { isDbConfigured: () => true },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const makeSnapshot = (overrides?: {
      status?: 'awaiting_payment' | 'consultation' | 'payment_expired' | 'cancelled'
      paymentExpiresAt?: Date | null
      clientId?: string
    }) => ({
      order: {
        id: 'ord-1',
        clientId: overrides?.clientId ?? 'cli-1',
        clientName: 'Sinta Client',
        clientEmail: 'client@example.com',
        designerId: 'des-1',
        designerName: 'Nadia Studio',
        designerProfileId: 'prof-1',
        roomCategory: 'living_room' as const,
        status: overrides?.status ?? 'awaiting_payment',
        activeOfferId: 'off-1',
        paymentExpiresAt:
          overrides?.paymentExpiresAt ??
          new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
        updatedAt: BASE_NOW,
        createdAt: BASE_NOW,
      },
      offer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 14,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
        status: 'accepted' as const,
        expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000).toISOString(),
        createdAt: BASE_NOW.toISOString(),
      },
      payment: null,
    })

    // Cross-client IDOR blocked
    await expect(
      getOrderPaymentSummaryLogic(
        otherClientUser,
        'ord-1',
        {},
        {
          isDbConfigured: () => true,
          loadOrderPaymentSnapshot: async () => makeSnapshot(),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Expired awaiting_payment triggers markOrderExpired lazily on summary read
    let markedExpiredOrderId: string | null = null
    const expiredSummary = await getOrderPaymentSummaryLogic(
      clientUser,
      'ord-1',
      {},
      {
        isDbConfigured: () => true,
        loadOrderPaymentSnapshot: async () =>
          makeSnapshot({
            paymentExpiresAt: new Date(BASE_NOW.getTime() - 1000),
          }),
        markOrderExpired: async (id) => {
          markedExpiredOrderId = id
        },
        now: () => BASE_NOW,
      },
    )
    expect(markedExpiredOrderId as unknown as string).toBe('ord-1')
    expect(expiredSummary?.effectiveStatus).toBe('payment_expired')
    expect(expiredSummary?.canPay).toBe(false)
    expect(expiredSummary?.isExpired).toBe(true)

    // Expired awaiting_payment rejects invoice creation cleanly
    await expect(
      createOrReuseOrderPaymentLogic(clientUser, 'ord-1', {
        isDbConfigured: () => true,
        runInTransaction: async (fn) =>
          fn({
            findLockedOrderById: async () => ({
              id: 'ord-1',
              clientId: 'cli-1',
              clientName: 'Sinta Client',
              clientEmail: 'client@example.com',
              designerId: 'des-1',
              designerName: 'Nadia Studio',
              designerProfileId: 'prof-1',
              roomCategory: 'living_room',
              status: 'awaiting_payment',
              activeOfferId: 'off-1',
              paymentExpiresAt: new Date(BASE_NOW.getTime() - 1000),
              updatedAt: BASE_NOW,
              createdAt: BASE_NOW,
            }),
            findLockedOfferById: async () => makeSnapshot().offer,
            findPendingPaymentByOrder: async () => null,
            findOrderIdByInvoiceNumber: async () => 'ord-1',
            findLockedPaymentByInvoice: async () => null,
            markOrderAndPendingPaymentsExpired: async () => {},
            insertPendingPayment: async () => {
              throw new Error('unused')
            },
            markPaymentPaid: async () => {},
            markPaymentExpired: async () => {},
            updatePaymentNotificationOnly: async () => {},
            updateOrderToConsultation: async () => {},
            insertPaymentReceivedLedger: async () => {},
          }),
        now: () => BASE_NOW,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  test('createOrReuseOrderPaymentLogic reuses active pending invoice, charges DB offer price, and anchors callback URL to BETTER_AUTH_URL', async () => {
    const { createOrReuseOrderPaymentLogic } = await import(
      '@/server/services/payments'
    )

    const futureDeadline = new Date(BASE_NOW.getTime() + 10 * 60 * 60 * 1000)
    let dokuCreateCalls = 0
    let insertedAmount = 0
    let capturedCallbackUrl = ''

    const baseTx = (existingPending: {
      id: string
      orderId: string
      offerId: string
      invoiceNumber: string
      amount: number
      dokuPaymentUrl: string | null
      dokuSessionId: string | null
      paymentMethod: string | null
      status: 'pending' | 'paid' | 'expired' | 'failed'
      expiresAt: Date | null
      paidAt: Date | null
      rawNotification: string | null
      createdAt: Date
      updatedAt: Date
    } | null) => ({
      findLockedOrderById: async () => ({
        id: 'ord-1',
        clientId: 'cli-1',
        clientName: 'Sinta Client',
        clientEmail: 'client@example.com',
        designerId: 'des-1',
        designerName: 'Nadia Studio',
        designerProfileId: 'prof-1',
        roomCategory: 'living_room' as const,
        status: 'awaiting_payment' as const,
        activeOfferId: 'off-1',
        paymentExpiresAt: futureDeadline,
        updatedAt: BASE_NOW,
        createdAt: BASE_NOW,
      }),
      findLockedOfferById: async () => ({
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 14,
        deliverables: ['Denah 2D'],
        maxRevisions: 2,
        status: 'accepted' as const,
        expiresAt: futureDeadline.toISOString(),
        createdAt: BASE_NOW.toISOString(),
      }),
      findPendingPaymentByOrder: async () => existingPending,
      findOrderIdByInvoiceNumber: async () => 'ord-1',
      findLockedPaymentByInvoice: async () => null,
      markOrderAndPendingPaymentsExpired: async () => {},
      insertPendingPayment: async (data: {
        orderId: string
        offerId: string
        invoiceNumber: string
        amount: number
        dokuPaymentUrl: string
        dokuSessionId: string | null
        expiresAt: Date
      }) => {
        insertedAmount = data.amount
        return {
          id: 'pay-new',
          ...data,
          paymentMethod: null,
          status: 'pending' as const,
          paidAt: null,
          rawNotification: null,
          createdAt: BASE_NOW,
          updatedAt: BASE_NOW,
        }
      },
      markPaymentPaid: async () => {},
      markPaymentExpired: async () => {},
      updatePaymentNotificationOnly: async () => {},
      updateOrderToConsultation: async () => {},
      insertPaymentReceivedLedger: async () => {},
    })

    // First invocation creates DOKU invoice with 600 min remaining due date & DB offer amount
    const created = await createOrReuseOrderPaymentLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      getAppBaseUrl: () => 'https://ruangdesain.example.com',
      runInTransaction: async (fn) => fn(baseTx(null)),
      createCheckoutInvoice: async (params) => {
        dokuCreateCalls += 1
        capturedCallbackUrl = params.callbackUrl
        expect(params.amount).toBe(4_500_000)
        expect(params.paymentDueMinutes).toBe(600)
        return {
          invoiceNumber: params.invoiceNumber,
          paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/created-1',
          sessionId: 'sess-created-1',
          expiresAt: futureDeadline,
        }
      },
      now: () => BASE_NOW,
    })

    expect(dokuCreateCalls).toBe(1)
    expect(insertedAmount).toBe(4_500_000)
    expect(capturedCallbackUrl).toBe(
      'https://ruangdesain.example.com/orders/ord-1/payment?from=doku',
    )
    expect(created.reused).toBe(false)
    expect(created.paymentUrl).toBe(
      'https://sandbox.doku.com/checkout-link-v2/created-1',
    )

    // Second invocation reuses existing pending row without hitting DOKU API
    const reused = await createOrReuseOrderPaymentLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      getAppBaseUrl: () => 'https://ruangdesain.example.com',
      runInTransaction: async (fn) =>
        fn(
          baseTx({
            id: 'pay-existing',
            orderId: 'ord-1',
            offerId: 'off-1',
            invoiceNumber: 'DSNEXISTING01',
            amount: 4_500_000,
            dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/reused-1',
            dokuSessionId: 'sess-reused',
            paymentMethod: null,
            status: 'pending',
            expiresAt: futureDeadline,
            paidAt: null,
            rawNotification: null,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
          }),
        ),
      createCheckoutInvoice: async () => {
        throw new Error('Should not call DOKU API when active pending invoice exists')
      },
      now: () => BASE_NOW,
    })
    expect(reused.reused).toBe(true)
    expect(reused.invoiceNumber).toBe('DSNEXISTING01')
    expect(reused.paymentUrl).toBe(
      'https://sandbox.doku.com/checkout-link-v2/reused-1',
    )
  })

  test('processDokuWebhookLogic settles atomically, rejects amount tampering & cancelled orders, stays idempotent, and updates ledger SUM', async () => {
    const { computeDesignerLedgerSummary } = await import('@/lib/schema/orders')
    const { processDokuWebhookLogic } = await import('@/server/services/payments')

    const ledgerStore: { entryType: 'payment_received' | 'escrow_release'; amount: number }[] =
      []
    const paymentState = {
      id: 'pay-1',
      orderId: 'ord-1',
      offerId: 'off-1',
      invoiceNumber: 'DSNWEBHOOK01',
      amount: 4_500_000,
      dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/w1',
      dokuSessionId: 'sess-w1',
      paymentMethod: null as string | null,
      status: 'pending' as 'pending' | 'paid' | 'expired' | 'failed',
      expiresAt: new Date(BASE_NOW.getTime() + 10 * 3_600_000),
      paidAt: null as Date | null,
      rawNotification: null as string | null,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    }
    const orderState = {
      id: 'ord-1',
      clientId: 'cli-1',
      clientName: 'Sinta Client',
      clientEmail: 'client@example.com',
      designerId: 'des-1',
      designerName: 'Nadia Studio',
      designerProfileId: 'prof-1',
      roomCategory: 'living_room' as const,
      status: 'awaiting_payment' as
        | 'awaiting_payment'
        | 'consultation'
        | 'cancelled'
        | 'payment_expired',
      activeOfferId: 'off-1',
      paymentExpiresAt: new Date(BASE_NOW.getTime() + 10 * 3_600_000),
      updatedAt: BASE_NOW,
      createdAt: BASE_NOW,
    }

    const txMock = {
      findLockedOrderById: async () => orderState,
      findLockedOfferById: async () => null,
      findPendingPaymentByOrder: async () => null,
      findOrderIdByInvoiceNumber: async (inv: string) =>
        inv === paymentState.invoiceNumber ? orderState.id : null,
      findLockedPaymentByInvoice: async (inv: string) =>
        inv === paymentState.invoiceNumber ? paymentState : null,
      markOrderAndPendingPaymentsExpired: async () => {
        orderState.status = 'payment_expired'
        paymentState.status = 'expired'
      },
      insertPendingPayment: async () => paymentState,
      markPaymentPaid: async (
        _id: string,
        patch: { paidAt: Date; paymentMethod: string | null; rawNotification: string; updatedAt: Date },
      ) => {
        paymentState.status = 'paid'
        paymentState.paidAt = patch.paidAt
        paymentState.paymentMethod = patch.paymentMethod
        paymentState.rawNotification = patch.rawNotification
        paymentState.updatedAt = patch.updatedAt
      },
      markPaymentExpired: async () => {
        paymentState.status = 'expired'
      },
      updatePaymentNotificationOnly: async (
        _id: string,
        patch: { rawNotification: string; updatedAt: Date },
      ) => {
        paymentState.rawNotification = patch.rawNotification
        paymentState.updatedAt = patch.updatedAt
      },
      updateOrderToConsultation: async () => {
        orderState.status = 'consultation'
      },
      insertPaymentReceivedLedger: async (entry: { amount: number }) => {
        ledgerStore.push({ entryType: 'payment_received', amount: entry.amount })
      },
    }

    const runDeps = (mockEvent: {
      invoiceNumber: string
      amount: number
      status: 'paid' | 'expired' | 'ignored_failed' | 'refunded' | 'pending'
      paymentMethod?: string
    }) => ({
      isDbConfigured: () => true,
      verifyWebhook: (_headers: Record<string, string | undefined>, rawBody: string) => ({
        ...mockEvent,
        hintOrderId: 'ord-1',
        transactionStatus: mockEvent.status.toUpperCase(),
        rawBody,
      }),
      runInTransaction: async <T>(fn: (tx: typeof txMock) => Promise<T>) => fn(txMock),
      now: () => BASE_NOW,
    })

    // 1. Checkout FAILED attempt ignored with 200 without mutating DB
    const failedRes = await processDokuWebhookLogic(
      {},
      '{}',
      runDeps({
        invoiceNumber: 'DSNWEBHOOK01',
        amount: 4_500_000,
        status: 'ignored_failed',
        paymentMethod: 'EMONEY_OVO',
      }),
    )
    expect(failedRes.httpStatus).toBe(200)
    expect(failedRes.body.status).toBe('ignored_failed_channel')
    expect(orderState.status).toBe('awaiting_payment')

    // 2. Amount tampering rejected (400) without settling
    const tamperedRes = await processDokuWebhookLogic(
      {},
      '{}',
      runDeps({
        invoiceNumber: 'DSNWEBHOOK01',
        amount: 100,
        status: 'paid',
      }),
    )
    expect(tamperedRes.httpStatus).toBe(400)
    expect(ledgerStore).toHaveLength(0)

    // 3. Valid SUCCESS settles payment, order -> consultation, and inserts 1 payment_received ledger row
    const okRes = await processDokuWebhookLogic(
      {},
      '{"ok":true}',
      runDeps({
        invoiceNumber: 'DSNWEBHOOK01',
        amount: 4_500_000,
        status: 'paid',
        paymentMethod: 'QRIS_DOKU',
      }),
    )
    expect(okRes.httpStatus).toBe(200)
    expect(okRes.body.status).toBe('settled')
    expect(orderState.status).toBe('consultation')
    expect(paymentState.status).toBe('paid')
    expect(paymentState.paymentMethod).toBe('QRIS_DOKU')
    expect(ledgerStore).toHaveLength(1)

    const summaryAfterPay = computeDesignerLedgerSummary(ledgerStore)
    expect(summaryAfterPay.inEscrowBalance).toBe(4_500_000)
    expect(summaryAfterPay.availableBalance).toBe(0)

    // 4. Redelivered webhook returns idempotent 200 without duplicating ledger row
    const replayRes = await processDokuWebhookLogic(
      {},
      '{"ok":true}',
      runDeps({
        invoiceNumber: 'DSNWEBHOOK01',
        amount: 4_500_000,
        status: 'paid',
      }),
    )
    expect(replayRes.httpStatus).toBe(200)
    expect(replayRes.body.status).toBe('already_processed')
    expect(ledgerStore).toHaveLength(1)

    // 5. Cancelled/expired terminal order refuses late SUCCESS escrow minting
    paymentState.status = 'expired'
    orderState.status = 'cancelled'
    const lateCancelledRes = await processDokuWebhookLogic(
      {},
      '{"late":true}',
      runDeps({
        invoiceNumber: 'DSNWEBHOOK01',
        amount: 4_500_000,
        status: 'paid',
      }),
    )
    expect(lateCancelledRes.httpStatus).toBe(200)
    expect(lateCancelledRes.body.status).toBe('rejected_terminal_order')
    expect(orderState.status).toBe('cancelled')
    expect(ledgerStore).toHaveLength(1)
  })

  test('webhook route uses request.text() for raw body and server functions preserve client bundle isolation', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/payments.ts'),
      'utf8',
    )
    expect(fnSource).toContain('createServerFn')
    expect(fnSource).not.toContain("from '@/server/services/payments")
    expect(fnSource).not.toContain("from '@/server/services/doku")
    expect(fnSource).not.toContain("from '@/server/db")
    expect(fnSource).not.toContain("from '@/server/env")

    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/api/payments/webhook/doku.ts'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/api/payments/webhook/doku')")
    expect(routeSource).toContain('request.text()')
    expect(routeSource).not.toContain('request.json()')
  })
})

function renderPaymentWithProviders(
  node: ReturnType<typeof createElement>,
): string {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(RouterContextProvider, {
        router: getRouter(),
        children: createElement(TooltipProvider, { children: node }),
      }),
    ),
  )
}

describe('Task 4: /orders/$orderId/payment UI, Polling & Non-Nested Route', () => {
  test('renders OrderPaymentView for awaiting_payment, consultation, payment_expired, and Not Found inside max-w-4xl without BottomNavigation', async () => {
    const { OrderPaymentView } = await import(
      '@/components/orders/order-payment-view'
    )

    const futureIso = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString()
    const baseSummary = {
      orderId: 'ord-1',
      orderStatus: 'awaiting_payment' as const,
      effectiveStatus: 'awaiting_payment' as const,
      designerName: 'Nadia Studio',
      designerProfileId: 'prof-1',
      roomCategory: 'living_room' as const,
      offer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 14,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
        status: 'accepted' as const,
        expiresAt: futureIso,
        createdAt: BASE_NOW.toISOString(),
      },
      paymentExpiresAt: futureIso,
      payment: null,
      canPay: true,
      isPaid: false,
      isExpired: false,
    }

    const awaitingHtml = renderPaymentWithProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: baseSummary,
        returnedFromDoku: false,
      }),
    )
    expect(awaitingHtml).toContain('max-w-4xl')
    expect(awaitingHtml).not.toContain('data-slot="bottom-navigation"')
    expect(awaitingHtml).toContain('4.500.000')
    expect(awaitingHtml).toContain('Denah 2D')
    expect(awaitingHtml).toContain('Bayar via DOKU')

    const paidHtml = renderPaymentWithProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: {
          ...baseSummary,
          orderStatus: 'consultation',
          effectiveStatus: 'consultation',
          canPay: false,
          isPaid: true,
          payment: {
            id: 'pay-1',
            invoiceNumber: 'DSNPAID001',
            amount: 4_500_000,
            status: 'paid',
            dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/p1',
            paymentMethod: 'QRIS_DOKU',
            expiresAt: futureIso,
            paidAt: BASE_NOW.toISOString(),
            createdAt: BASE_NOW.toISOString(),
            updatedAt: BASE_NOW.toISOString(),
          },
        },
        returnedFromDoku: true,
      }),
    )
    expect(paidHtml).toContain('Pembayaran Diterima')
    expect(paidHtml).toContain('/orders/ord-1')

    const expiredHtml = renderPaymentWithProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: {
          ...baseSummary,
          orderStatus: 'payment_expired',
          effectiveStatus: 'payment_expired',
          canPay: false,
          isExpired: true,
        },
        returnedFromDoku: false,
      }),
    )
    expect(expiredHtml).toContain('Waktu Bayar Habis')
    expect(expiredHtml).not.toContain('Bayar via DOKU')

    const notFoundHtml = renderPaymentWithProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: null,
        returnedFromDoku: false,
      }),
    )
    expect(notFoundHtml).toContain('Tagihan tidak ditemukan')
  })

  test('renders OrderPaymentSkeleton and OrderPaymentErrorBoundary cleanly and matches non-nested /orders/$orderId/payment route', async () => {
    const { OrderPaymentSkeleton } = await import(
      '@/components/orders/order-payment-skeleton'
    )
    const { OrderPaymentErrorBoundary } = await import(
      '@/components/orders/order-payment-error-boundary'
    )

    const skeletonHtml = renderPaymentWithProviders(
      createElement(OrderPaymentSkeleton),
    )
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderPaymentWithProviders(
      createElement(OrderPaymentErrorBoundary, {
        error: new Error('Gagal memuat tagihan'),
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Coba Lagi')

    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/orders.$orderId_.payment.tsx'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/orders/$orderId_/payment')")
    expect(routeSource).toContain("allowedRoles: ['client']")
    expect(routeSource).toContain('pendingComponent: OrderPaymentSkeleton')
    expect(routeSource).toContain('errorComponent: OrderPaymentErrorBoundary')

    const router = getRouter()
    const paymentMatches = router.matchRoutes('/orders/ord-1/payment')
    expect(paymentMatches.map((m) => m.routeId)).toEqual([
      '__root__',
      '/orders/$orderId_/payment',
    ])

    const detailMatches = router.matchRoutes('/orders/ord-1')
    expect(detailMatches.map((m) => m.routeId)).toEqual([
      '__root__',
      '/orders/$orderId',
    ])
  })
})

describe('Task 5: Cross-Workspace Integration & Ledger Verification', () => {
  test('OrderTimeline renders 24h awaiting_payment countdown and Designer /orders hub reflects settled escrow', async () => {
    const { OrderTimeline } = await import(
      '@/components/orders/order-timeline'
    )
    const { getOrdersHubLogic } = await import('@/server/services/orders')

    const futureIso = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
    const detailData = {
      role: 'client' as const,
      effectiveStatus: 'awaiting_payment' as const,
      appliedExpiresAt: BASE_NOW.toISOString(),
      unreadCount: 0,
      order: {
        id: 'ord-1',
        briefId: 'brief-1',
        clientId: 'cli-1',
        clientName: 'Sinta Client',
        clientAvatarUrl: null,
        designerId: 'des-1',
        designerProfileId: 'prof-1',
        designerName: 'Nadia Studio',
        designerAvatarUrl: null,
        designerLastSeenAt: BASE_NOW.toISOString(),
        status: 'awaiting_payment' as const,
        declineReason: null,
        activeOfferId: 'off-1',
        workStartedAt: null,
        deadlineAt: null,
        paymentExpiresAt: futureIso,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: BASE_NOW.toISOString(),
        updatedAt: BASE_NOW.toISOString(),
      },
      brief: {
        id: 'brief-1',
        roomCategory: 'living_room' as const,
        lengthM: 4,
        widthM: 5,
        ceilingHeightM: 3,
        floorAreaM2: 20,
        roomPhotoKeys: [],
        signedPhotoUrls: [],
        sketchKey: null,
        signedSketchUrl: null,
        stylePreference: 'Japandi',
        budgetMin: null,
        budgetMax: null,
        constraintsNotes: null,
        inspirationUrls: [],
        createdAt: BASE_NOW.toISOString(),
      },
      offers: [],
      activeOffer: null,
      messagesPreview: [],
    }

    const timelineHtml = renderPaymentWithProviders(
      createElement(OrderTimeline, { data: detailData }),
    )
    expect(timelineHtml).toContain('Batas waktu pembayaran (24 jam):')

    const designerHub = await getOrdersHubLogic(
      {
        id: 'des-1',
        email: 'designer@example.com',
        name: 'Nadia Studio',
        image: null,
        role: 'designer',
      },
      {
        isDbConfigured: () => true,
        loadHubSnapshot: async () => ({
          orders: [
            {
              id: 'ord-1',
              briefId: 'brief-1',
              status: 'consultation',
              roomCategory: 'living_room',
              counterpartyUserId: 'cli-1',
              counterpartyName: 'Sinta Client',
              counterpartyAvatarUrl: null,
              designerProfileId: 'prof-1',
              offeredPrice: 4_500_000,
              offeredDurationDays: 14,
              unreadCount: 0,
              activeOfferId: 'off-1',
              activeOfferStatus: 'accepted',
              activeOfferExpiresAt: futureIso,
              deadlineAt: null,
              paymentExpiresAt: futureIso,
              createdAt: BASE_NOW,
              updatedAt: BASE_NOW,
            },
          ],
          ledgerEntries: [
            { entryType: 'payment_received', amount: 4_500_000 },
          ],
        }),
        now: () => BASE_NOW,
      },
    )

    expect(designerHub.ledger?.inEscrowBalance).toBe(4_500_000)
    expect(designerHub.ledger?.availableBalance).toBe(0)
    expect(designerHub.items[0]?.status).toBe('consultation')
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  test('Fix 1: expires stale non-reusable pending payments before insert, handles ON CONFLICT null safely, and unwraps DrizzleQueryError.cause.code 23505', async () => {
    const { createOrReuseOrderPaymentLogic, isPgUniqueViolation } =
      await import('@/server/services/payments')

    expect(isPgUniqueViolation({ code: '23505' })).toBe(true)
    expect(isPgUniqueViolation({ cause: { code: '23505' } })).toBe(true)
    expect(isPgUniqueViolation({ cause: { code: '40P01' } })).toBe(false)

    const orderDeadline = new Date(BASE_NOW.getTime() + 60 * 60 * 1000)
    let expiredOldPendingId: string | null = null
    let phase = 0

    const stalePending = {
      id: 'pay-stale',
      orderId: 'ord-1',
      offerId: 'off-1',
      invoiceNumber: 'DSNSTALE01',
      amount: 4_500_000,
      dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/stale',
      dokuSessionId: 'sess-stale',
      paymentMethod: null,
      status: 'pending' as const,
      expiresAt: new Date(BASE_NOW.getTime() - 10_000), // invoice expired while order still open
      paidAt: null,
      rawNotification: null,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    }

    const raceWinnerPending = {
      ...stalePending,
      id: 'pay-winner',
      invoiceNumber: 'DSNRACEWIN1',
      dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/winner',
      expiresAt: orderDeadline,
    }

    const result = await createOrReuseOrderPaymentLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      getAppBaseUrl: () => 'https://ruangdesain.example.com',
      runInTransaction: async (fn) => {
        phase += 1
        return fn({
          findOrderIdByInvoiceNumber: async () => 'ord-1',
          findLockedOrderById: async () => ({
            id: 'ord-1',
            clientId: 'cli-1',
            clientName: 'Sinta Client',
            clientEmail: 'client@example.com',
            designerId: 'des-1',
            designerName: 'Nadia Studio',
            designerProfileId: 'prof-1',
            roomCategory: 'living_room',
            status: 'awaiting_payment',
            activeOfferId: 'off-1',
            paymentExpiresAt: orderDeadline,
            updatedAt: BASE_NOW,
            createdAt: BASE_NOW,
          }),
          findLockedOfferById: async () => ({
            id: 'off-1',
            orderId: 'ord-1',
            designerId: 'des-1',
            price: 4_500_000,
            durationDays: 14,
            deliverables: ['Denah 2D'],
            maxRevisions: 2,
            status: 'accepted',
            expiresAt: orderDeadline.toISOString(),
            createdAt: BASE_NOW.toISOString(),
          }),
          findPendingPaymentByOrder: async () =>
            phase === 1 ? stalePending : raceWinnerPending,
          findLockedPaymentByInvoice: async () => null,
          markOrderAndPendingPaymentsExpired: async () => {},
          insertPendingPayment: async () => null, // simulates ON CONFLICT DO NOTHING returning empty
          markPaymentPaid: async () => {},
          markPaymentExpired: async (id: string) => {
            expiredOldPendingId = id
          },
          updatePaymentNotificationOnly: async () => {},
          updateOrderToConsultation: async () => {},
          insertPaymentReceivedLedger: async () => {},
        } as never)
      },
      createCheckoutInvoice: async (params) => ({
        invoiceNumber: params.invoiceNumber,
        paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/fresh',
        sessionId: 'sess-fresh',
        expiresAt: orderDeadline,
      }),
      now: () => BASE_NOW,
    })

    expect(expiredOldPendingId as unknown as string).toBe('pay-stale')
    expect(result.reused).toBe(true)
    expect(result.invoiceNumber).toBe('DSNRACEWIN1')
  })

  test('Fix 2: orders.paymentExpiresAt overrides rounded-down payment.expiresAt in final 59s window', async () => {
    const { resolvePaymentDeadline } = await import('@/lib/schema/payments')
    const { getOrderPaymentSummaryLogic } = await import(
      '@/server/services/payments'
    )

    const orderDeadline = new Date(BASE_NOW.getTime() + 24 * 60 * 60 * 1000)
    const roundedDownInvoiceExpiry = new Date(orderDeadline.getTime() - 59_000)

    expect(
      resolvePaymentDeadline({
        orderPaymentExpiresAt: orderDeadline,
        paymentExpiresAt: roundedDownInvoiceExpiry,
        orderUpdatedAt: BASE_NOW,
      }).getTime(),
    ).toBe(orderDeadline.getTime())

    const finalMinuteNow = new Date(orderDeadline.getTime() - 30_000)
    const summary = await getOrderPaymentSummaryLogic(
      clientUser,
      'ord-1',
      {},
      {
        isDbConfigured: () => true,
        loadOrderPaymentSnapshot: async () => ({
          order: {
            id: 'ord-1',
            clientId: 'cli-1',
            clientName: 'Sinta Client',
            clientEmail: 'client@example.com',
            designerId: 'des-1',
            designerName: 'Nadia Studio',
            designerProfileId: 'prof-1',
            roomCategory: 'living_room',
            status: 'awaiting_payment',
            activeOfferId: 'off-1',
            paymentExpiresAt: orderDeadline,
            updatedAt: BASE_NOW,
            createdAt: BASE_NOW,
          },
          offer: {
            id: 'off-1',
            orderId: 'ord-1',
            designerId: 'des-1',
            price: 4_500_000,
            durationDays: 14,
            deliverables: ['Denah 2D'],
            maxRevisions: 2,
            status: 'accepted',
            expiresAt: orderDeadline.toISOString(),
            createdAt: BASE_NOW.toISOString(),
          },
          payment: {
            id: 'pay-1',
            orderId: 'ord-1',
            offerId: 'off-1',
            invoiceNumber: 'DSNROUND01',
            amount: 4_500_000,
            dokuPaymentUrl: 'https://sandbox.doku.com/checkout-link-v2/round',
            dokuSessionId: 'sess-round',
            paymentMethod: null,
            status: 'pending',
            expiresAt: roundedDownInvoiceExpiry,
            paidAt: null,
            rawNotification: null,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
          },
        }),
        now: () => finalMinuteNow,
      },
    )

    expect(summary?.canPay).toBe(true)
    expect(summary?.paymentExpiresAt).toBe(orderDeadline.toISOString())
  })

  test('Fix 3: rejects late SUCCESS webhook past 24h order deadline or on non-pending payment even before lazy expiry ran', async () => {
    const { processDokuWebhookLogic } = await import('@/server/services/payments')

    const ledgerWrites: number[] = []
    let orderStatus: 'awaiting_payment' | 'payment_expired' = 'awaiting_payment'
    let paymentStatus: 'pending' | 'expired' = 'pending'

    const lateNow = new Date(BASE_NOW.getTime() + 25 * 60 * 60 * 1000)
    const pastDeadline = new Date(BASE_NOW.getTime() + 24 * 60 * 60 * 1000)

    const lateRes = await processDokuWebhookLogic(
      {},
      '{"late_24h":true}',
      {
        isDbConfigured: () => true,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNLATE01',
          hintOrderId: 'ord-1',
          amount: 4_500_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          rawBody,
        }),
        runInTransaction: async (fn) =>
          fn({
            findOrderIdByInvoiceNumber: async () => 'ord-1',
            findLockedOrderById: async () => ({
              id: 'ord-1',
              clientId: 'cli-1',
              clientName: 'Sinta Client',
              clientEmail: 'client@example.com',
              designerId: 'des-1',
              designerName: 'Nadia Studio',
              designerProfileId: 'prof-1',
              roomCategory: 'living_room',
              status: orderStatus,
              activeOfferId: 'off-1',
              paymentExpiresAt: pastDeadline,
              updatedAt: BASE_NOW,
              createdAt: BASE_NOW,
            }),
            findLockedOfferById: async () => null,
            findPendingPaymentByOrder: async () => null,
            findLockedPaymentByInvoice: async () => ({
              id: 'pay-late',
              orderId: 'ord-1',
              offerId: 'off-1',
              invoiceNumber: 'DSNLATE01',
              amount: 4_500_000,
              dokuPaymentUrl: 'https://sandbox.doku.com/late',
              dokuSessionId: 'sess-late',
              paymentMethod: null,
              status: paymentStatus,
              expiresAt: pastDeadline,
              paidAt: null,
              rawNotification: null,
              createdAt: BASE_NOW,
              updatedAt: BASE_NOW,
            }),
            markOrderAndPendingPaymentsExpired: async () => {
              orderStatus = 'payment_expired'
              paymentStatus = 'expired'
            },
            insertPendingPayment: async () => null,
            markPaymentPaid: async () => {
              throw new Error('Must not settle past 24h deadline')
            },
            markPaymentExpired: async () => {},
            updatePaymentNotificationOnly: async () => {},
            updateOrderToConsultation: async () => {
              throw new Error('Must not transition late order')
            },
            insertPaymentReceivedLedger: async (d: { amount: number }) => {
              ledgerWrites.push(d.amount)
            },
          } as never),
        now: () => lateNow,
      },
    )

    expect(lateRes.httpStatus).toBe(200)
    expect(lateRes.body.status).toBe('rejected_terminal_order')
    expect(orderStatus as string).toBe('payment_expired')
    expect(paymentStatus as string).toBe('expired')
    expect(ledgerWrites).toHaveLength(0)

    // Non-pending payment cannot settle an awaiting_payment order either
    orderStatus = 'awaiting_payment'
    paymentStatus = 'expired'
    const nonPendingRes = await processDokuWebhookLogic(
      {},
      '{"stale_pay":true}',
      {
        isDbConfigured: () => true,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNLATE01',
          hintOrderId: 'ord-1',
          amount: 4_500_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          rawBody,
        }),
        runInTransaction: async (fn) =>
          fn({
            findOrderIdByInvoiceNumber: async () => 'ord-1',
            findLockedOrderById: async () => ({
              id: 'ord-1',
              clientId: 'cli-1',
              clientName: 'Sinta Client',
              clientEmail: 'client@example.com',
              designerId: 'des-1',
              designerName: 'Nadia Studio',
              designerProfileId: 'prof-1',
              roomCategory: 'living_room',
              status: orderStatus,
              activeOfferId: 'off-1',
              paymentExpiresAt: new Date(lateNow.getTime() + 3_600_000),
              updatedAt: BASE_NOW,
              createdAt: BASE_NOW,
            }),
            findLockedOfferById: async () => null,
            findPendingPaymentByOrder: async () => null,
            findLockedPaymentByInvoice: async () => ({
              id: 'pay-late',
              orderId: 'ord-1',
              offerId: 'off-1',
              invoiceNumber: 'DSNLATE01',
              amount: 4_500_000,
              dokuPaymentUrl: 'https://sandbox.doku.com/late',
              dokuSessionId: 'sess-late',
              paymentMethod: null,
              status: 'expired',
              expiresAt: pastDeadline,
              paidAt: null,
              rawNotification: null,
              createdAt: BASE_NOW,
              updatedAt: BASE_NOW,
            }),
            markOrderAndPendingPaymentsExpired: async () => {},
            insertPendingPayment: async () => null,
            markPaymentPaid: async () => {
              throw new Error('Must not settle expired payment')
            },
            markPaymentExpired: async () => {},
            updatePaymentNotificationOnly: async () => {},
            updateOrderToConsultation: async () => {},
            insertPaymentReceivedLedger: async (d: { amount: number }) => {
              ledgerWrites.push(d.amount)
            },
          } as never),
        now: () => lateNow,
      },
    )
    expect(nonPendingRes.body.status).toBe('rejected_terminal_order')
    expect(ledgerWrites).toHaveLength(0)
  })

  test('Fix 4: locks orders before payments in canonical lock order across webhook and reconcile paths', async () => {
    const { processDokuWebhookLogic } = await import('@/server/services/payments')

    const lockOrder: string[] = []
    const futureDeadline = new Date(BASE_NOW.getTime() + 10 * 3_600_000)

    const res = await processDokuWebhookLogic(
      {},
      '{"ok":true}',
      {
        isDbConfigured: () => true,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNLOCK01',
          hintOrderId: 'ord-1',
          amount: 4_500_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          rawBody,
        }),
        runInTransaction: async (fn) =>
          fn({
            findOrderIdByInvoiceNumber: async () => {
              lockOrder.push('lookup-invoice')
              return 'ord-1'
            },
            findLockedOrderById: async () => {
              lockOrder.push('lock-order')
              return {
                id: 'ord-1',
                clientId: 'cli-1',
                clientName: 'Sinta Client',
                clientEmail: 'client@example.com',
                designerId: 'des-1',
                designerName: 'Nadia Studio',
                designerProfileId: 'prof-1',
                roomCategory: 'living_room',
                status: 'awaiting_payment',
                activeOfferId: 'off-1',
                paymentExpiresAt: futureDeadline,
                updatedAt: BASE_NOW,
                createdAt: BASE_NOW,
              }
            },
            findLockedOfferById: async () => null,
            findPendingPaymentByOrder: async () => null,
            findLockedPaymentByInvoice: async () => {
              lockOrder.push('lock-payment')
              return {
                id: 'pay-lock',
                orderId: 'ord-1',
                offerId: 'off-1',
                invoiceNumber: 'DSNLOCK01',
                amount: 4_500_000,
                dokuPaymentUrl: 'https://sandbox.doku.com/lock',
                dokuSessionId: 'sess-lock',
                paymentMethod: null,
                status: 'pending',
                expiresAt: futureDeadline,
                paidAt: null,
                rawNotification: null,
                createdAt: BASE_NOW,
                updatedAt: BASE_NOW,
              }
            },
            markOrderAndPendingPaymentsExpired: async () => {},
            insertPendingPayment: async () => null,
            markPaymentPaid: async () => {},
            markPaymentExpired: async () => {},
            updatePaymentNotificationOnly: async () => {},
            updateOrderToConsultation: async () => {},
            insertPaymentReceivedLedger: async () => {},
          } as never),
        now: () => BASE_NOW,
      },
    )

    expect(res.body.status).toBe('settled')
    expect(lockOrder).toEqual(['lookup-invoice', 'lock-order', 'lock-payment'])
  })
})

describe('Paid Extra Revision DOKU Payment, Webhook & Check Status Settlement', () => {
  const makeStatefulRevisionPaymentEnv = (overrides?: {
    orderStatus?: 'delivered' | 'in_progress' | 'completed'
    addonStatus?: 'pending' | 'paid' | 'expired' | 'cancelled'
    addonExpiresAt?: Date
  }) => {
    const futureExpiry = new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000)
    const state = {
      order: {
        id: 'ord-1',
        clientId: 'cli-1',
        clientName: 'Sinta Client',
        clientEmail: 'client@example.com',
        designerId: 'des-1',
        designerName: 'Nadia Studio',
        designerProfileId: 'prof-1',
        roomCategory: 'living_room' as const,
        status: (overrides?.orderStatus ?? 'delivered') as
          | 'delivered'
          | 'in_progress'
          | 'completed',
        activeOfferId: 'off-1',
        paymentExpiresAt: null,
        extraRevisionsGranted: 0,
        updatedAt: BASE_NOW,
        createdAt: BASE_NOW,
      },
      addon: {
        id: 'addon-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 150_000,
        notes: 'Tambahan render sudut dapur',
        status: (overrides?.addonStatus ?? 'pending') as
          | 'pending'
          | 'paid'
          | 'declined'
          | 'expired'
          | 'cancelled',
        expiresAt: overrides?.addonExpiresAt ?? futureExpiry,
        paidAt: null as Date | null,
        createdAt: BASE_NOW,
        updatedAt: BASE_NOW,
      },
      payments: [] as Array<{
        id: string
        orderId: string
        offerId: string
        revisionAddonId: string | null
        invoiceNumber: string
        amount: number
        dokuPaymentUrl: string | null
        dokuSessionId: string | null
        paymentMethod: string | null
        status: 'pending' | 'paid' | 'expired' | 'failed'
        expiresAt: Date | null
        paidAt: Date | null
        rawNotification: string | null
        createdAt: Date
        updatedAt: Date
      }>,
      ledgerEntries: [] as Array<{
        orderId: string
        designerId: string
        entryType: 'payment_received' | 'escrow_release'
        referenceId: string | null
        amount: number
        notes: string
        createdAt: Date
      }>,
    }

    const runInTransaction = async <T>(
      fn: (tx: import('@/server/services/payments').PaymentTx) => Promise<T>,
    ) => {
      const tx: import('@/server/services/payments').PaymentTx = {
        findLockedOrderById: async (orderId) =>
          orderId === state.order.id ? { ...state.order } : null,
        findLockedOfferById: async () => null,
        findPendingPaymentByOrder: async (orderId) =>
          state.payments.find(
            (p) =>
              p.orderId === orderId &&
              p.revisionAddonId === null &&
              p.status === 'pending',
          ) ?? null,
        findOrderIdByInvoiceNumber: async (inv) =>
          state.payments.find((p) => p.invoiceNumber === inv)?.orderId ?? null,
        findLockedPaymentByInvoice: async (inv) => {
          const found = state.payments.find((p) => p.invoiceNumber === inv)
          return found ? { ...found } : null
        },
        findLockedRevisionAddonById: async (addonId) =>
          addonId === state.addon.id ? { ...state.addon } : null,
        findPendingPaymentByRevisionAddon: async (addonId) =>
          state.payments.find(
            (p) => p.revisionAddonId === addonId && p.status === 'pending',
          ) ?? null,
        markOrderAndPendingPaymentsExpired: async () => {},
        insertPendingPayment: async (data) => {
          const rec = {
            id: `pay-${state.payments.length + 1}`,
            orderId: data.orderId,
            offerId: data.offerId,
            revisionAddonId: data.revisionAddonId ?? null,
            invoiceNumber: data.invoiceNumber,
            amount: data.amount,
            dokuPaymentUrl: data.dokuPaymentUrl,
            dokuSessionId: data.dokuSessionId,
            paymentMethod: null,
            status: 'pending' as const,
            expiresAt: data.expiresAt,
            paidAt: null,
            rawNotification: null,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
          }
          state.payments.push(rec)
          return rec
        },
        markPaymentPaid: async (paymentId, patch) => {
          const target = state.payments.find((p) => p.id === paymentId)
          if (target) {
            target.status = 'paid'
            target.paidAt = patch.paidAt
            target.paymentMethod = patch.paymentMethod
            target.rawNotification = patch.rawNotification
            target.updatedAt = patch.updatedAt
          }
        },
        markPaymentExpired: async (paymentId, patch) => {
          const target = state.payments.find((p) => p.id === paymentId)
          if (target) {
            target.status = 'expired'
            target.rawNotification = patch.rawNotification
            target.updatedAt = patch.updatedAt
          }
        },
        updatePaymentNotificationOnly: async (paymentId, patch) => {
          const target = state.payments.find((p) => p.id === paymentId)
          if (target) {
            target.rawNotification = patch.rawNotification
            target.updatedAt = patch.updatedAt
          }
        },
        updateOrderToConsultation: async () => {},
        markRevisionAddonPaid: async (addonId, now) => {
          if (state.addon.id === addonId && state.addon.status === 'pending') {
            state.addon.status = 'paid'
            state.addon.paidAt = now
            state.addon.updatedAt = now
          }
        },
        markRevisionAddonExpired: async (addonId, now) => {
          if (state.addon.id === addonId && state.addon.status === 'pending') {
            state.addon.status = 'expired'
            state.addon.updatedAt = now
          }
        },
        incrementOrderExtraRevisionsGranted: async (orderId, now) => {
          if (state.order.id === orderId) {
            state.order.extraRevisionsGranted += 1
            state.order.updatedAt = now
          }
        },
        insertPaymentReceivedLedger: async (data) => {
          const refId = data.referenceId ?? null
          const exists = state.ledgerEntries.some((e) =>
            refId === null
              ? e.orderId === data.orderId &&
                e.referenceId === null &&
                e.entryType === 'payment_received'
              : e.referenceId === refId && e.entryType === 'payment_received',
          )
          if (!exists) {
            state.ledgerEntries.push({
              orderId: data.orderId,
              designerId: data.designerId,
              entryType: 'payment_received',
              referenceId: refId,
              amount: data.amount,
              notes: data.notes,
              createdAt: data.createdAt,
            })
          }
        },
      }
      return fn(tx)
    }

    return { state, runInTransaction }
  }

  test('createOrReuseRevisionAddonPaymentLogic enforces client/status/addon guards and creates/reuses DOKU invoice', async () => {
    const { createOrReuseRevisionAddonPaymentLogic } = await import(
      '@/server/services/payments'
    )

    const designerUser: SessionUser = {
      id: 'des-1',
      email: 'designer@example.com',
      name: 'Nadia Studio',
      image: null,
      role: 'designer',
    }

    await expect(
      createOrReuseRevisionAddonPaymentLogic(
        designerUser,
        { orderId: 'ord-1', addonId: 'addon-1' },
        { isDbConfigured: () => true },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    const wrongStatus = makeStatefulRevisionPaymentEnv({
      orderStatus: 'in_progress',
    })
    await expect(
      createOrReuseRevisionAddonPaymentLogic(
        clientUser,
        { orderId: 'ord-1', addonId: 'addon-1' },
        {
          isDbConfigured: () => true,
          runInTransaction: wrongStatus.runInTransaction,
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    const expiredEnv = makeStatefulRevisionPaymentEnv({
      addonExpiresAt: new Date(BASE_NOW.getTime() - 1000),
    })
    await expect(
      createOrReuseRevisionAddonPaymentLogic(
        clientUser,
        { orderId: 'ord-1', addonId: 'addon-1' },
        {
          isDbConfigured: () => true,
          runInTransaction: expiredEnv.runInTransaction,
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
    expect(expiredEnv.state.addon.status).toBe('expired')

    const { state, runInTransaction } = makeStatefulRevisionPaymentEnv()
    let capturedCallback = ''
    let dokuCalls = 0

    const created = await createOrReuseRevisionAddonPaymentLogic(
      clientUser,
      { orderId: 'ord-1', addonId: 'addon-1' },
      {
        isDbConfigured: () => true,
        getAppBaseUrl: () => 'https://ruangdesain.example.com',
        runInTransaction,
        generateInvoiceNumber: () => 'DSNREV001',
        createCheckoutInvoice: async (params) => {
          dokuCalls += 1
          capturedCallback = params.callbackUrl
          expect(params.amount).toBe(150_000)
          return {
            invoiceNumber: params.invoiceNumber,
            paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/rev-1',
            sessionId: 'sess-rev-1',
            expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
          }
        },
        now: () => BASE_NOW,
      },
    )

    expect(dokuCalls).toBe(1)
    expect(capturedCallback).toBe(
      'https://ruangdesain.example.com/orders/ord-1?revisionPayment=1',
    )
    expect(created).toMatchObject({
      orderId: 'ord-1',
      addonId: 'addon-1',
      invoiceNumber: 'DSNREV001',
      amount: 150_000,
      reused: false,
    })
    expect(state.payments[0]?.revisionAddonId).toBe('addon-1')

    const reused = await createOrReuseRevisionAddonPaymentLogic(
      clientUser,
      { orderId: 'ord-1', addonId: 'addon-1' },
      {
        isDbConfigured: () => true,
        getAppBaseUrl: () => 'https://ruangdesain.example.com',
        runInTransaction,
        createCheckoutInvoice: async () => {
          throw new Error('Should reuse existing pending invoice')
        },
        now: () => BASE_NOW,
      },
    )
    expect(reused.reused).toBe(true)
    expect(reused.invoiceNumber).toBe('DSNREV001')
  })

  test('processDokuWebhookLogic settles revision addon idempotently, rejects late completed webhook, and handles expired', async () => {
    const { processDokuWebhookLogic, createOrReuseRevisionAddonPaymentLogic } =
      await import('@/server/services/payments')

    const { state, runInTransaction } = makeStatefulRevisionPaymentEnv()
    await createOrReuseRevisionAddonPaymentLogic(
      clientUser,
      { orderId: 'ord-1', addonId: 'addon-1' },
      {
        isDbConfigured: () => true,
        getAppBaseUrl: () => 'https://ruangdesain.example.com',
        runInTransaction,
        generateInvoiceNumber: () => 'DSNREV002',
        createCheckoutInvoice: async (params) => ({
          invoiceNumber: params.invoiceNumber,
          paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/rev-2',
          sessionId: 'sess-rev-2',
          expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
        }),
        now: () => BASE_NOW,
      },
    )

    const settleRes = await processDokuWebhookLogic(
      {},
      '{"ok":true}',
      {
        isDbConfigured: () => true,
        runInTransaction,
        now: () => BASE_NOW,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNREV002',
          hintOrderId: 'ord-1',
          amount: 150_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          paymentMethod: 'QRIS_DOKU',
          rawBody,
        }),
      },
    )
    expect(settleRes.httpStatus).toBe(200)
    expect(settleRes.body.status).toBe('settled')
    expect(state.order.status).toBe('delivered')
    expect(state.order.extraRevisionsGranted).toBe(1)
    expect(state.addon.status).toBe('paid')
    expect(state.payments[0]?.status).toBe('paid')
    expect(state.ledgerEntries).toHaveLength(1)
    expect(state.ledgerEntries[0]?.referenceId).toBe('addon-1')
    expect(state.ledgerEntries[0]?.amount).toBe(150_000)

    // Replay webhook -> idempotent without double-granting quota or ledger
    const replayRes = await processDokuWebhookLogic(
      {},
      '{"ok":true}',
      {
        isDbConfigured: () => true,
        runInTransaction,
        now: () => BASE_NOW,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNREV002',
          hintOrderId: 'ord-1',
          amount: 150_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          rawBody,
        }),
      },
    )
    expect(replayRes.httpStatus).toBe(200)
    expect(replayRes.body.status).toBe('already_processed')
    expect(state.order.extraRevisionsGranted).toBe(1)
    expect(state.ledgerEntries).toHaveLength(1)

    // Late webhook after order completed -> rejected_terminal_order
    const completedEnv = makeStatefulRevisionPaymentEnv({
      orderStatus: 'completed',
    })
    completedEnv.state.payments.push({
      id: 'pay-late',
      orderId: 'ord-1',
      offerId: 'off-1',
      revisionAddonId: 'addon-1',
      invoiceNumber: 'DSNLATE01',
      amount: 150_000,
      dokuPaymentUrl: 'https://sandbox.doku.com/late-rev',
      dokuSessionId: 'sess-late-rev',
      paymentMethod: null,
      status: 'pending',
      expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
      paidAt: null,
      rawNotification: null,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    })
    const lateRes = await processDokuWebhookLogic(
      {},
      '{"late":true}',
      {
        isDbConfigured: () => true,
        runInTransaction: completedEnv.runInTransaction,
        now: () => BASE_NOW,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNLATE01',
          hintOrderId: 'ord-1',
          amount: 150_000,
          status: 'paid',
          transactionStatus: 'SUCCESS',
          rawBody,
        }),
      },
    )
    expect(lateRes.httpStatus).toBe(200)
    expect(lateRes.body.status).toBe('rejected_terminal_order')
    expect(completedEnv.state.order.extraRevisionsGranted).toBe(0)
    expect(completedEnv.state.ledgerEntries).toHaveLength(0)

    // Expired webhook marks payment & addon expired without changing order.status
    const expEnv = makeStatefulRevisionPaymentEnv({ orderStatus: 'delivered' })
    expEnv.state.payments.push({
      id: 'pay-exp',
      orderId: 'ord-1',
      offerId: 'off-1',
      revisionAddonId: 'addon-1',
      invoiceNumber: 'DSNEXP01',
      amount: 150_000,
      dokuPaymentUrl: 'https://sandbox.doku.com/exp-rev',
      dokuSessionId: 'sess-exp-rev',
      paymentMethod: null,
      status: 'pending',
      expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
      paidAt: null,
      rawNotification: null,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    })
    const expRes = await processDokuWebhookLogic(
      {},
      '{"expired":true}',
      {
        isDbConfigured: () => true,
        runInTransaction: expEnv.runInTransaction,
        now: () => BASE_NOW,
        verifyWebhook: (_h, rawBody) => ({
          invoiceNumber: 'DSNEXP01',
          hintOrderId: 'ord-1',
          amount: 150_000,
          status: 'expired',
          transactionStatus: 'EXPIRED',
          rawBody,
        }),
      },
    )
    expect(expRes.body.status).toBe('expired')
    expect(expEnv.state.addon.status).toBe('expired')
    expect(expEnv.state.payments[0]?.status).toBe('expired')
    expect(expEnv.state.order.status).toBe('delivered')
  })

  test('reconcileRevisionAddonPaymentLogic calls checkDokuOrderStatus and unlocks +1 revision quota immediately', async () => {
    const {
      createOrReuseRevisionAddonPaymentLogic,
      reconcileRevisionAddonPaymentLogic,
    } = await import('@/server/services/payments')

    const { state, runInTransaction } = makeStatefulRevisionPaymentEnv()
    await createOrReuseRevisionAddonPaymentLogic(
      clientUser,
      { orderId: 'ord-1', addonId: 'addon-1' },
      {
        isDbConfigured: () => true,
        getAppBaseUrl: () => 'https://ruangdesain.example.com',
        runInTransaction,
        generateInvoiceNumber: () => 'DSNRECONREV01',
        createCheckoutInvoice: async (params) => ({
          invoiceNumber: params.invoiceNumber,
          paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/recon-1',
          sessionId: 'sess-recon-1',
          expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
        }),
        now: () => BASE_NOW,
      },
    )

    const reconResult = await reconcileRevisionAddonPaymentLogic(
      clientUser,
      { orderId: 'ord-1', addonId: 'addon-1' },
      {
        isDbConfigured: () => true,
        runInTransaction,
        now: () => BASE_NOW,
        checkStatus: async (inv) => {
          expect(inv).toBe('DSNRECONREV01')
          return {
            invoiceNumber: inv,
            amount: 150_000,
            status: 'paid',
            transactionStatus: 'SUCCESS',
            paymentMethod: 'VIRTUAL_ACCOUNT_BCA',
            rawBody: '{"transaction":{"status":"SUCCESS"}}',
          }
        },
      },
    )

    expect(reconResult).toEqual({
      addonId: 'addon-1',
      status: 'paid',
      paymentStatus: 'paid',
      settled: true,
    })
    expect(state.order.extraRevisionsGranted).toBe(1)
    expect(state.ledgerEntries).toHaveLength(1)
    expect(state.ledgerEntries[0]?.referenceId).toBe('addon-1')
  })
})
