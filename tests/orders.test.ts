import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { SessionUser } from '@/lib/schema/auth'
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

describe('Task 2: Orders Services, Expiry Enforcement & Atomic Mutations', () => {
  const clientUser: SessionUser = {
    id: 'cli-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client',
  }

  const designerUser: SessionUser = {
    id: 'des-user-1',
    name: 'Nadia Kusuma Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer',
  }

  const outsiderUser: SessionUser = {
    id: 'other-user-99',
    name: 'Orang Lain',
    email: 'other@example.com',
    image: null,
    role: 'client',
  }

  test('getOrdersHubLogic aggregates role-filtered items, unread counts, designer ledger, and lazy expiry', async () => {
    const { OrderError, getOrdersHubLogic } = await import(
      '@/server/services/orders'
    )

    await expect(getOrdersHubLogic(null)).rejects.toBeInstanceOf(OrderError)

    const expiredIds: string[] = []
    const hubSnapshot = {
      orders: [
        {
          id: 'ord-1',
          briefId: 'brief-1',
          status: 'applied' as const,
          roomCategory: 'bedroom' as const,
          counterpartyUserId: 'cli-1',
          counterpartyName: 'Sinta Client',
          counterpartyAvatarUrl: null,
          designerProfileId: 'des-prof-1',
          offeredPrice: null,
          offeredDurationDays: null,
          unreadCount: 2,
          activeOfferId: null,
          activeOfferStatus: null,
          activeOfferExpiresAt: null,
          deadlineAt: null,
          createdAt: new Date(BASE_NOW.getTime() - 49 * 60 * 60 * 1000),
          updatedAt: BASE_NOW,
        },
        {
          id: 'ord-2',
          briefId: 'brief-2',
          status: 'in_progress' as const,
          roomCategory: 'kitchen' as const,
          counterpartyUserId: 'cli-2',
          counterpartyName: 'Bima Client',
          counterpartyAvatarUrl: null,
          designerProfileId: 'des-prof-1',
          offeredPrice: 5_000_000,
          offeredDurationDays: 10,
          unreadCount: 0,
          activeOfferId: 'off-2',
          activeOfferStatus: 'accepted' as const,
          activeOfferExpiresAt: BASE_NOW,
          deadlineAt: new Date(BASE_NOW.getTime() + 5 * 24 * 60 * 60 * 1000),
          createdAt: new Date(BASE_NOW.getTime() - 48 * 60 * 60 * 1000),
          updatedAt: BASE_NOW,
        },
      ],
      ledgerEntries: [
        { entryType: 'payment_received' as const, amount: 5_000_000 },
        { entryType: 'payment_received' as const, amount: 3_000_000 },
        { entryType: 'escrow_release' as const, amount: 3_000_000 },
      ],
    }

    const designerHub = await getOrdersHubLogic(designerUser, {
      isDbConfigured: () => true,
      loadHubSnapshot: async () => hubSnapshot,
      markOrdersExpired: async (expired) => {
        for (const row of expired) expiredIds.push(row.orderId)
      },
      now: () => BASE_NOW,
    })

    expect(expiredIds).toEqual(['ord-1'])
    expect(designerHub.items[0]?.status).toBe('expired')
    expect(designerHub.items[1]?.status).toBe('in_progress')
    expect(designerHub.items[0]?.unreadCount).toBe(2)
    expect(designerHub.ledger).toEqual({
      inEscrowBalance: 5_000_000,
      availableBalance: 3_000_000,
    })

    const clientHub = await getOrdersHubLogic(clientUser, {
      isDbConfigured: () => true,
      loadHubSnapshot: async () => hubSnapshot,
      markOrdersExpired: async () => {},
      now: () => BASE_NOW,
    })
    expect(clientHub.ledger).toBeNull()
  })

  test('getOrderDetailLogic enforces participant IDOR check and gracefully handles unconfigured R2', async () => {
    const { OrderError, getOrderDetailLogic } = await import(
      '@/server/services/orders'
    )

    const mockSnapshot = {
      order: {
        id: 'ord-1',
        briefId: 'brief-1',
        clientId: 'cli-1',
        clientName: 'Sinta Client',
        clientAvatarUrl: null,
        designerId: 'des-user-1',
        designerProfileId: 'des-prof-1',
        designerName: 'Nadia Kusuma Studio',
        designerAvatarUrl: null,
        designerLastSeenAt: BASE_NOW,
        status: 'applied' as const,
        declineReason: null,
        activeOfferId: null,
        workStartedAt: null,
        deadlineAt: null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: new Date(BASE_NOW.getTime() - 2 * 60 * 60 * 1000),
        updatedAt: BASE_NOW,
      },
      brief: {
        id: 'brief-1',
        roomCategory: 'bedroom' as const,
        lengthM: 3.5,
        widthM: 4.2,
        ceilingHeightM: 3.0,
        floorAreaM2: 14.7,
        roomPhotoKeys: ['briefs/cli-1/p1.webp', 'briefs/cli-1/p2.webp'],
        sketchKey: 'briefs/cli-1/sketch.pdf',
        stylePreference: 'Japandi',
        budgetMin: 2_000_000,
        budgetMax: 5_000_000,
        constraintsNotes: 'Jendela di sisi timur',
        inspirationUrls: ['https://cdn.example.com/insp.webp'],
        createdAt: BASE_NOW,
      },
      offers: [],
      messagesPreview: [],
      unreadCount: 0,
    }

    await expect(
      getOrderDetailLogic(outsiderUser, 'ord-1', {
        isDbConfigured: () => true,
        loadDetailSnapshot: async () => mockSnapshot,
      }),
    ).rejects.toBeInstanceOf(OrderError)

    const withR2 = await getOrderDetailLogic(designerUser, 'ord-1', {
      isDbConfigured: () => true,
      loadDetailSnapshot: async () => mockSnapshot,
      isR2Configured: () => true,
      signGetUrl: async (key) => `https://r2.signed.example.com/${key}`,
      now: () => BASE_NOW,
    })
    expect(withR2?.brief.signedPhotoUrls).toEqual([
      'https://r2.signed.example.com/briefs/cli-1/p1.webp',
      'https://r2.signed.example.com/briefs/cli-1/p2.webp',
    ])
    expect(withR2?.brief.signedSketchUrl).toBe(
      'https://r2.signed.example.com/briefs/cli-1/sketch.pdf',
    )

    const withoutR2 = await getOrderDetailLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      loadDetailSnapshot: async () => mockSnapshot,
      isR2Configured: () => false,
      now: () => BASE_NOW,
    })
    expect(withoutR2?.brief.signedPhotoUrls).toEqual([])
    expect(withoutR2?.brief.signedSketchUrl).toBeNull()
  })

  test('sendOfferLogic supersedes prior pending offers, blocks expired or locked orders, and enforces role', async () => {
    const { sendOfferLogic } = await import('@/server/services/orders')

    const tracker: {
      supersededOrderId: string | null
      updatedPatch: Record<string, unknown> | null
    } = {
      supersededOrderId: null,
      updatedPatch: null,
    }

    const createMockTx = (
      orderStatus:
        | 'applied'
        | 'offered'
        | 'awaiting_payment'
        | 'consultation'
        | 'completed',
      options?: { createdAt?: Date; offerExpiresAt?: Date },
    ) => ({
      findLockedOrder: async () => ({
        id: 'ord-1',
        briefId: 'brief-1',
        clientId: 'cli-1',
        designerId: 'des-user-1',
        status: orderStatus,
        declineReason: null,
        activeOfferId: orderStatus === 'offered' ? 'off-old' : null,
        workStartedAt: null,
        deadlineAt: null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: options?.createdAt ?? BASE_NOW,
        updatedAt: BASE_NOW,
      }),
      findOfferById: async (id: string) =>
        id === 'off-old'
          ? {
              id: 'off-old',
              orderId: 'ord-1',
              designerId: 'des-user-1',
              price: 3_000_000,
              durationDays: 7,
              deliverables: ['Denah 2D'],
              maxRevisions: 1,
              status: 'pending' as const,
              expiresAt:
                options?.offerExpiresAt ??
                new Date(BASE_NOW.getTime() + 10_000),
              createdAt: BASE_NOW,
            }
          : null,
      markExpired: async () => {},
      supersedePendingOffers: async (orderId: string) => {
        tracker.supersededOrderId = orderId
      },
      insertOffer: async (data: {
        orderId: string
        designerId: string
        price: number
        durationDays: number
        deliverables: string[]
        maxRevisions: number | null
        expiresAt: Date
      }) => ({
        id: 'off-new',
        ...data,
        status: 'pending' as const,
        createdAt: BASE_NOW,
      }),
      updateOfferStatus: async () => {},
      updateOrderState: async (
        _orderId: string,
        patch: Record<string, unknown>,
      ) => {
        tracker.updatedPatch = patch
      },
    })

    // Client forbidden
    await expect(
      sendOfferLogic(
        clientUser,
        {
          orderId: 'ord-1',
          price: 4_500_000,
          durationDays: 10,
          deliverables: ['Render 3D'],
          maxRevisions: 2,
        },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) => fn(createMockTx('applied')),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Superseding existing offer works cleanly
    const createdOffer = await sendOfferLogic(
      designerUser,
      {
        orderId: 'ord-1',
        price: 4_500_000,
        durationDays: 12,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
      },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(createMockTx('offered')),
        now: () => BASE_NOW,
      },
    )
    expect(createdOffer.id).toBe('off-new')
    expect(tracker.supersededOrderId).toBe('ord-1')
    expect(tracker.updatedPatch).toMatchObject({
      status: 'offered',
      activeOfferId: 'off-new',
    })

    // Expired applied brief (>48h) fails with CONFLICT
    await expect(
      sendOfferLogic(
        designerUser,
        {
          orderId: 'ord-1',
          price: 4_500_000,
          durationDays: 12,
          deliverables: ['Denah 2D'],
          maxRevisions: null,
        },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) =>
            fn(
              createMockTx('applied', {
                createdAt: new Date(BASE_NOW.getTime() - 49 * 60 * 60 * 1000),
              }),
            ),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })

    // Locked awaiting_payment / consultation fails cleanly
    await expect(
      sendOfferLogic(
        designerUser,
        {
          orderId: 'ord-1',
          price: 5_000_000,
          durationDays: 14,
          deliverables: ['Render 3D'],
          maxRevisions: null,
        },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) => fn(createMockTx('awaiting_payment')),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  test('declineOrderLogic, acceptOfferLogic, rejectOfferLogic, and cancelOrderLogic enforce expiry and transitions', async () => {
    const {
      acceptOfferLogic,
      cancelOrderLogic,
      declineOrderLogic,
      rejectOfferLogic,
    } = await import('@/server/services/orders')

    const makeStateTx = (state: {
      status: 'applied' | 'offered' | 'awaiting_payment' | 'consultation'
      offerExpiresAt?: Date
    }) => {
      const transitions: string[] = []
      return {
        transitions,
        tx: {
          findLockedOrder: async () => ({
            id: 'ord-1',
            briefId: 'brief-1',
            clientId: 'cli-1',
            designerId: 'des-user-1',
            status: state.status,
            declineReason: null,
            activeOfferId:
              state.status === 'offered' || state.status === 'awaiting_payment'
                ? 'off-1'
                : null,
            workStartedAt: null,
            deadlineAt: null,
            completedAt: null,
            revisionsUsed: 0,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
          }),
          findOfferById: async () => ({
            id: 'off-1',
            orderId: 'ord-1',
            designerId: 'des-user-1',
            price: 4_500_000,
            durationDays: 10,
            deliverables: ['Denah 2D'],
            maxRevisions: 2,
            status: 'pending' as const,
            expiresAt:
              state.offerExpiresAt ?? new Date(BASE_NOW.getTime() + 60_000),
            createdAt: BASE_NOW,
          }),
          markExpired: async () => {
            transitions.push('expired')
          },
          supersedePendingOffers: async () => {},
          insertOffer: async () => {
            throw new Error('unused')
          },
          updateOfferStatus: async (_id: string, status: string) => {
            transitions.push(`offer:${status}`)
          },
          updateOrderState: async (
            _id: string,
            patch: { status: string },
          ) => {
            transitions.push(`order:${patch.status}`)
          },
        },
      }
    }

    const declineState = makeStateTx({ status: 'applied' })
    const declined = await declineOrderLogic(
      designerUser,
      { orderId: 'ord-1', declineReason: 'Jadwal studio penuh bulan ini' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(declineState.tx),
        now: () => BASE_NOW,
      },
    )
    expect(declined.status).toBe('declined')
    expect(declineState.transitions).toContain('order:declined')

    // Expired offer rejects acceptOfferLogic cleanly
    const expiredOfferState = makeStateTx({
      status: 'offered',
      offerExpiresAt: new Date(BASE_NOW.getTime() - 1000),
    })
    await expect(
      acceptOfferLogic(
        clientUser,
        { orderId: 'ord-1', offerId: 'off-1' },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) => fn(expiredOfferState.tx),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(expiredOfferState.transitions).toContain('expired')

    const acceptState = makeStateTx({ status: 'offered' })
    const accepted = await acceptOfferLogic(
      clientUser,
      { orderId: 'ord-1', offerId: 'off-1' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(acceptState.tx),
        now: () => BASE_NOW,
      },
    )
    expect(accepted.status).toBe('awaiting_payment')
    expect(acceptState.transitions).toEqual([
      'offer:accepted',
      'order:awaiting_payment',
    ])

    const rejectState = makeStateTx({ status: 'offered' })
    const rejected = await rejectOfferLogic(
      clientUser,
      { orderId: 'ord-1', offerId: 'off-1' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(rejectState.tx),
        now: () => BASE_NOW,
      },
    )
    expect(rejected.status).toBe('rejected')

    const cancelAwaiting = makeStateTx({ status: 'awaiting_payment' })
    const cancelled = await cancelOrderLogic(
      clientUser,
      { orderId: 'ord-1' },
      {
        isDbConfigured: () => true,
        runInTransaction: async (fn) => fn(cancelAwaiting.tx),
        now: () => BASE_NOW,
      },
    )
    expect(cancelled.status).toBe('cancelled')

    const paidCancel = makeStateTx({ status: 'consultation' })
    await expect(
      cancelOrderLogic(
        clientUser,
        { orderId: 'ord-1' },
        {
          isDbConfigured: () => true,
          runInTransaction: async (fn) => fn(paidCancel.tx),
          now: () => BASE_NOW,
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  test('isolates server-only modules from src/server/functions/orders.ts', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/orders.ts'),
      'utf8',
    )
    const staticImports =
      fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('@/server/services/r2')
      expect(line).not.toContain('drizzle-orm')
    }

    const ordersFns = await import('@/server/functions/orders')
    expect(Object.keys(ordersFns).sort()).toEqual([
      'acceptOfferFn',
      'cancelOrderFn',
      'declineOrderFn',
      'getOrderDetailFn',
      'getOrdersHubFn',
      'rejectOfferFn',
      'sendOfferFn',
    ])
  })
})

