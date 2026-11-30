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
