import { describe, expect, test } from 'bun:test'
import { ORDER_STATUSES } from '@/lib/schema/domain'
import {
  ALLOWED_ORDER_TRANSITIONS,
  APPLIED_RESPONSE_WINDOW_MS,
  MAX_OFFER_DELIVERABLES,
  MAX_OFFER_DURATION_DAYS,
  MAX_OFFER_PRICE_IDR,
  MAX_OFFER_REVISIONS,
  OFFER_VALIDITY_WINDOW_MS,
  canTransitionOrderStatus,
  computeDesignerLedgerSummary,
  formatCountdownLabel,
  formatOrderStatusLabel,
  getAppliedExpiryAt,
  getOrderStatusBadgeVariant,
  isTerminalOrderStatus,
  resolveEffectiveOrderStatus,
  sendOfferInputSchema,
} from '@/lib/schema/orders'

const BASE_NOW = new Date('2026-11-30T10:00:00.000Z')

describe('Task 1: Isomorphic Order State Machine, Expiry Windows, Ledger & Offer Schemas', () => {
  test('enforces all 13 PRD Section 5 order lifecycle transitions and terminal locks', () => {
    expect(Object.keys(ALLOWED_ORDER_TRANSITIONS).sort()).toEqual(
      [...ORDER_STATUSES].sort(),
    )

    // Allowed forward & negotiation paths
    expect(canTransitionOrderStatus('applied', 'offered')).toBe(true)
    expect(canTransitionOrderStatus('applied', 'declined')).toBe(true)
    expect(canTransitionOrderStatus('applied', 'expired')).toBe(true)
    expect(canTransitionOrderStatus('applied', 'cancelled')).toBe(true)
    expect(canTransitionOrderStatus('offered', 'offered')).toBe(true)
    expect(canTransitionOrderStatus('offered', 'awaiting_payment')).toBe(true)
    expect(canTransitionOrderStatus('offered', 'rejected')).toBe(true)
    expect(canTransitionOrderStatus('offered', 'cancelled')).toBe(true)
    expect(canTransitionOrderStatus('awaiting_payment', 'consultation')).toBe(
      true,
    )
    expect(
      canTransitionOrderStatus('awaiting_payment', 'payment_expired'),
    ).toBe(true)
    expect(canTransitionOrderStatus('awaiting_payment', 'cancelled')).toBe(true)
    expect(canTransitionOrderStatus('consultation', 'in_progress')).toBe(true)
    expect(canTransitionOrderStatus('in_progress', 'delivered')).toBe(true)
    expect(canTransitionOrderStatus('delivered', 'revision_requested')).toBe(
      true,
    )
    expect(canTransitionOrderStatus('delivered', 'completed')).toBe(true)
    expect(canTransitionOrderStatus('revision_requested', 'delivered')).toBe(
      true,
    )

    // Blocked post-payment & invalid jumps
    expect(canTransitionOrderStatus('awaiting_payment', 'offered')).toBe(false)
    expect(canTransitionOrderStatus('consultation', 'cancelled')).toBe(false)
    expect(canTransitionOrderStatus('in_progress', 'offered')).toBe(false)
    expect(canTransitionOrderStatus('completed', 'in_progress')).toBe(false)
    expect(canTransitionOrderStatus('expired', 'offered')).toBe(false)

    expect(isTerminalOrderStatus('completed')).toBe(true)
    expect(isTerminalOrderStatus('declined')).toBe(true)
    expect(isTerminalOrderStatus('rejected')).toBe(true)
    expect(isTerminalOrderStatus('expired')).toBe(true)
    expect(isTerminalOrderStatus('payment_expired')).toBe(true)
    expect(isTerminalOrderStatus('cancelled')).toBe(true)
    expect(isTerminalOrderStatus('offered')).toBe(false)

    for (const status of ORDER_STATUSES) {
      expect(formatOrderStatusLabel(status).length).toBeGreaterThan(0)
      expect(['default', 'secondary', 'outline', 'destructive']).toContain(
        getOrderStatusBadgeVariant(status),
      )
    }
  })

  test('resolves lazy 48h applied and 24h offered expiry windows cleanly', () => {
    expect(APPLIED_RESPONSE_WINDOW_MS).toBe(48 * 60 * 60 * 1000)
    expect(OFFER_VALIDITY_WINDOW_MS).toBe(24 * 60 * 60 * 1000)

    const appliedAt = new Date(BASE_NOW.getTime() - 48 * 60 * 60 * 1000)
    const exactBoundary = getAppliedExpiryAt(appliedAt)
    expect(exactBoundary.getTime()).toBe(BASE_NOW.getTime())

    // Exact deadline stays valid; 1 ms past transitions to expired
    expect(
      resolveEffectiveOrderStatus({
        status: 'applied',
        createdAt: appliedAt,
        activeOfferExpiresAt: null,
        now: BASE_NOW,
      }),
    ).toBe('applied')
    expect(
      resolveEffectiveOrderStatus({
        status: 'applied',
        createdAt: appliedAt,
        activeOfferExpiresAt: null,
        now: new Date(BASE_NOW.getTime() + 1),
      }),
    ).toBe('expired')

    // Offered window uses active offer expiresAt
    expect(
      resolveEffectiveOrderStatus({
        status: 'offered',
        createdAt: new Date(BASE_NOW.getTime() - 72 * 60 * 60 * 1000),
        activeOfferExpiresAt: BASE_NOW,
        now: BASE_NOW,
      }),
    ).toBe('offered')
    expect(
      resolveEffectiveOrderStatus({
        status: 'offered',
        createdAt: new Date(BASE_NOW.getTime() - 72 * 60 * 60 * 1000),
        activeOfferExpiresAt: BASE_NOW,
        now: new Date(BASE_NOW.getTime() + 1),
      }),
    ).toBe('expired')

    // Post-payment statuses ignore stale timestamps
    expect(
      resolveEffectiveOrderStatus({
        status: 'consultation',
        createdAt: new Date(BASE_NOW.getTime() - 99 * 60 * 60 * 1000),
        activeOfferExpiresAt: new Date(BASE_NOW.getTime() - 99 * 60 * 60 * 1000),
        now: BASE_NOW,
      }),
    ).toBe('consultation')
  })

  test('sendOfferInputSchema validates whole IDR price, duration, deduplicated deliverables, and revision bounds', () => {
    expect(MAX_OFFER_PRICE_IDR).toBe(2_147_483_647)
    expect(MAX_OFFER_DURATION_DAYS).toBe(365)
    expect(MAX_OFFER_DELIVERABLES).toBe(20)
    expect(MAX_OFFER_REVISIONS).toBe(50)

    const valid = sendOfferInputSchema.parse({
      orderId: 'order-1',
      price: 4_500_000,
      durationDays: 14,
      deliverables: ['  Denah Layout 2D ', 'Render 3D', 'Denah Layout 2D'],
      maxRevisions: 2,
    })
    expect(valid.deliverables).toEqual(['Denah Layout 2D', 'Render 3D'])
    expect(valid.maxRevisions).toBe(2)

    expect(
      sendOfferInputSchema.safeParse({
        orderId: 'order-1',
        price: 0,
        durationDays: 7,
        deliverables: ['Denah 2D'],
      }).success,
    ).toBe(false)

    expect(
      sendOfferInputSchema.safeParse({
        orderId: 'order-1',
        price: 4_500_000,
        durationDays: 7,
        deliverables: ['   '],
      }).success,
    ).toBe(false)

    expect(
      sendOfferInputSchema.safeParse({
        orderId: 'order-1',
        price: 2_200_000_000,
        durationDays: 7,
        deliverables: ['Denah 2D'],
      }).success,
    ).toBe(false)

    expect(
      sendOfferInputSchema.safeParse({
        orderId: 'order-1',
        price: 3_000_000,
        durationDays: 10,
        deliverables: ['Denah 2D'],
        maxRevisions: -1,
      }).success,
    ).toBe(false)
  })

  test('computes append-only designer ledger balances and formats countdown labels cleanly', () => {
    expect(
      computeDesignerLedgerSummary([
        { entryType: 'payment_received', amount: 4_500_000 },
        { entryType: 'payment_received', amount: 3_000_000 },
        { entryType: 'escrow_release', amount: 4_500_000 },
      ]),
    ).toEqual({
      inEscrowBalance: 3_000_000,
      availableBalance: 4_500_000,
    })

    // Guards negative escrow anomalies cleanly
    expect(
      computeDesignerLedgerSummary([
        { entryType: 'escrow_release', amount: 1_000_000 },
      ]),
    ).toEqual({
      inEscrowBalance: 0,
      availableBalance: 1_000_000,
    })

    expect(formatCountdownLabel(null, BASE_NOW)).toBeNull()
    expect(
      formatCountdownLabel(new Date(BASE_NOW.getTime() - 1000), BASE_NOW),
    ).toBe('Batas waktu berakhir')
    expect(
      formatCountdownLabel(
        new Date(BASE_NOW.getTime() + (2 * 24 + 3) * 60 * 60 * 1000),
        BASE_NOW,
      ),
    ).toBe('Sisa 2 hari 3 jam')
    expect(
      formatCountdownLabel(
        new Date(BASE_NOW.getTime() + 45 * 60 * 1000),
        BASE_NOW,
      ),
    ).toBe('Sisa 45 menit')
  })
})
