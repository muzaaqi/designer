import crypto from 'node:crypto'
import { describe, expect, test } from 'bun:test'
import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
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
