import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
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

  test('getOrderDetailLogic populates extraRevisionsGranted, activeRevisionAddon, expired pending addon, and paidRevisionAddonsTotal', async () => {
    const { getOrderDetailLogic } = await import('@/server/services/orders')

    const detail = await getOrderDetailLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      isR2Configured: () => false,
      now: () => BASE_NOW,
      loadDetailSnapshot: async () => ({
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
          status: 'delivered',
          declineReason: null,
          activeOfferId: 'off-1',
          workStartedAt: BASE_NOW,
          deadlineAt: new Date(BASE_NOW.getTime() + 5 * 86_400_000),
          completedAt: null,
          revisionsUsed: 3,
          extraRevisionsGranted: 1,
          createdAt: BASE_NOW,
          updatedAt: BASE_NOW,
        },
        brief: {
          id: 'brief-1',
          roomCategory: 'bedroom',
          lengthM: 3.5,
          widthM: 4.2,
          ceilingHeightM: 3.0,
          floorAreaM2: 14.7,
          roomPhotoKeys: [],
          sketchKey: null,
          stylePreference: 'Japandi',
          budgetMin: null,
          budgetMax: null,
          constraintsNotes: null,
          inspirationUrls: [],
          createdAt: BASE_NOW,
        },
        offers: [
          {
            id: 'off-1',
            orderId: 'ord-1',
            designerId: 'des-user-1',
            price: 1_000_000,
            durationDays: 5,
            deliverables: ['Denah 2D'],
            maxRevisions: 2,
            status: 'accepted',
            expiresAt: BASE_NOW,
            createdAt: BASE_NOW,
          },
        ],
        messagesPreview: [],
        unreadCount: 0,
        revisionAddons: [
          {
            id: 'addon-paid-1',
            orderId: 'ord-1',
            designerId: 'des-user-1',
            price: 150_000,
            notes: 'Revisi 3',
            status: 'paid',
            expiresAt: BASE_NOW,
            paidAt: BASE_NOW,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
            pendingPaymentInvoiceNumber: null,
            pendingPaymentUrl: null,
            pendingPaymentExpiresAt: null,
            pendingPaymentStatus: null,
          },
          {
            id: 'addon-pending-active',
            orderId: 'ord-1',
            designerId: 'des-user-1',
            price: 200_000,
            notes: 'Revisi 4',
            status: 'pending',
            expiresAt: new Date(BASE_NOW.getTime() + 12 * 60 * 60 * 1000),
            paidAt: null,
            createdAt: BASE_NOW,
            updatedAt: BASE_NOW,
            pendingPaymentInvoiceNumber: 'DSN-REV-123',
            pendingPaymentUrl: 'https://sandbox.doku.com/checkout/rev-123',
            pendingPaymentExpiresAt: new Date(
              BASE_NOW.getTime() + 12 * 60 * 60 * 1000,
            ),
            pendingPaymentStatus: 'pending',
          },
        ],
      }),
    })

    expect(detail?.order.extraRevisionsGranted).toBe(1)
    expect(detail?.paidRevisionAddonsTotal).toBe(150_000)
    expect(detail?.revisionAddons).toHaveLength(2)
    expect(detail?.activeRevisionAddon).toMatchObject({
      id: 'addon-pending-active',
      price: 200_000,
      status: 'pending',
      pendingPaymentInvoiceNumber: 'DSN-REV-123',
      pendingPaymentUrl: 'https://sandbox.doku.com/checkout/rev-123',
    })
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

function renderOrdersWithRouter(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterContextProvider, {
        router: getRouter(),
        children: createElement(TooltipProvider, {
          children: node,
        }),
      }),
    }),
  )
}

describe('Task 3: /orders Unified Hub UI & Route', () => {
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

  const sampleItems = [
    {
      id: 'ord-1',
      briefId: 'brief-1',
      status: 'offered' as const,
      roomCategory: 'bedroom' as const,
      counterpartyUserId: 'des-user-1',
      counterpartyName: 'Nadia Kusuma Studio',
      counterpartyAvatarUrl: null,
      designerProfileId: 'des-prof-1',
      offeredPrice: 4_500_000,
      offeredDurationDays: 14,
      unreadCount: 2,
      appliedExpiresAt: '2026-12-02T10:00:00.000Z',
      offerExpiresAt: '2026-12-01T10:00:00.000Z',
      deadlineAt: null,
      createdAt: '2026-11-30T08:00:00.000Z',
      updatedAt: '2026-11-30T10:00:00.000Z',
    },
    {
      id: 'ord-2',
      briefId: 'brief-2',
      status: 'in_progress' as const,
      roomCategory: 'kitchen' as const,
      counterpartyUserId: 'cli-1',
      counterpartyName: 'Sinta Client',
      counterpartyAvatarUrl: null,
      designerProfileId: 'des-prof-1',
      offeredPrice: 5_500_000,
      offeredDurationDays: 10,
      unreadCount: 0,
      appliedExpiresAt: '2026-11-28T10:00:00.000Z',
      offerExpiresAt: null,
      deadlineAt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: '2026-11-26T08:00:00.000Z',
      updatedAt: '2026-11-30T09:00:00.000Z',
    },
  ]

  test('renders Client /orders hub with BottomNavigation, status summary, Tabs, quoted price, unread badge, and order link', async () => {
    const { OrdersHubView } = await import(
      '@/components/orders/orders-hub-view'
    )

    const html = renderOrdersWithRouter(
      createElement(OrdersHubView, {
        viewer: clientUser,
        data: {
          role: 'client',
          items: [
            sampleItems[0],
            {
              ...sampleItems[1],
              status: 'applied',
              offeredPrice: null,
              offeredDurationDays: null,
              unreadCount: 0,
            },
          ],
          ledger: null,
        },
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).toContain('aria-label="Navigasi utama"')
    expect(html).toContain('data-slot="tabs"')
    expect(html).toContain('Nadia Kusuma Studio')
    expect(html).toContain('Kamar Tidur')
    expect(html).toContain('Penawaran Dikirim')
    expect(html).toContain('Rp 4.500.000')
    expect(html).toContain('Menunggu penawaran desainer')
    expect(html).toContain('2 pesan baru')
    expect(html).toContain('/orders/ord-1')
  })

  test('renders Designer /orders hub with Ledger summary, Designer tabs, and duration countdown', async () => {
    const { OrdersHubView } = await import(
      '@/components/orders/orders-hub-view'
    )

    const html = renderOrdersWithRouter(
      createElement(OrdersHubView, {
        viewer: designerUser,
        data: {
          role: 'designer',
          items: [sampleItems[1]],
          ledger: {
            inEscrowBalance: 5_500_000,
            availableBalance: 2_000_000,
          },
        },
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).toContain('aria-label="Navigasi utama"')
    expect(html).toContain('Dana di Escrow')
    expect(html).toContain('Saldo Tersedia')
    expect(html).toContain('Rp 5.500.000')
    expect(html).toContain('Rp 2.000.000')
    expect(html).toContain('Brief Masuk')
    expect(html).toContain('Berjalan')
    expect(html).toContain('Sisa')
    expect(html).toContain('/orders/ord-2')
  })

  test('renders empty states cleanly for Client and Designer and resilient skeleton/error boundaries + route', async () => {
    const { OrdersHubView } = await import(
      '@/components/orders/orders-hub-view'
    )
    const { OrdersSkeleton } = await import(
      '@/components/orders/orders-skeleton'
    )
    const { OrdersErrorBoundary } = await import(
      '@/components/orders/orders-error-boundary'
    )

    const emptyClientHtml = renderOrdersWithRouter(
      createElement(OrdersHubView, {
        viewer: clientUser,
        data: { role: 'client', items: [], ledger: null },
      }),
    )
    expect(emptyClientHtml).toContain('Belum ada pesanan')
    expect(emptyClientHtml).toContain('/explore')

    const emptyDesignerHtml = renderOrdersWithRouter(
      createElement(OrdersHubView, {
        viewer: designerUser,
        data: {
          role: 'designer',
          items: [],
          ledger: { inEscrowBalance: 0, availableBalance: 0 },
        },
      }),
    )
    expect(emptyDesignerHtml).toContain('Belum ada pesanan')
    expect(emptyDesignerHtml).toContain('/profile')

    const skeletonHtml = renderOrdersWithRouter(createElement(OrdersSkeleton))
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderOrdersWithRouter(
      createElement(OrdersErrorBoundary, {
        error: new Error('Gagal memuat daftar pesanan'),
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Coba Lagi')

    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/orders.index.tsx'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/orders/')")
    expect(routeSource).toContain('requireAuthBeforeLoad')
    expect(routeSource).toContain('getOrdersHubFn')
    expect(routeSource).toContain('pendingComponent: OrdersSkeleton')
    expect(routeSource).toContain('errorComponent: OrdersErrorBoundary')
  })
})

describe('Task 4: /orders/$orderId Workspace Components', () => {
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

  const makeDetailData = (overrides?: {
    role?: 'client' | 'designer'
    status?:
      | 'applied'
      | 'offered'
      | 'awaiting_payment'
      | 'consultation'
      | 'declined'
    activeOfferStatus?: 'pending' | 'accepted' | 'declined' | 'superseded'
  }) => {
    const status = overrides?.status ?? 'offered'
    const role = overrides?.role ?? 'client'
    const offerStatus = overrides?.activeOfferStatus ?? 'pending'
    const activeOffer =
      status === 'applied' || status === 'declined'
        ? null
        : {
            id: 'off-1',
            orderId: 'ord-1',
            designerId: 'des-user-1',
            price: 4_500_000,
            durationDays: 14,
            deliverables: ['Denah Layout 2D', 'Render 3D Utama'],
            maxRevisions: 2,
            status: offerStatus,
            expiresAt: new Date(Date.now() + 18 * 60 * 60 * 1000).toISOString(),
            createdAt: '2026-11-30T08:30:00.000Z',
          }

    return {
      role,
      effectiveStatus: status,
      appliedExpiresAt: new Date(
        Date.now() + 36 * 60 * 60 * 1000,
      ).toISOString(),
      unreadCount: 1,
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
        designerLastSeenAt: new Date().toISOString(),
        status,
        declineReason:
          status === 'declined' ? 'Jadwal penuh hingga akhir bulan' : null,
        activeOfferId: activeOffer?.id ?? null,
        workStartedAt: null,
        deadlineAt: null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: '2026-11-30T08:00:00.000Z',
        updatedAt: '2026-11-30T09:00:00.000Z',
      },
      brief: {
        id: 'brief-1',
        roomCategory: 'bedroom' as const,
        lengthM: 3.5,
        widthM: 4.2,
        ceilingHeightM: 3.0,
        floorAreaM2: 14.7,
        roomPhotoKeys: ['briefs/cli-1/p1.webp', 'briefs/cli-1/p2.webp'],
        signedPhotoUrls: [
          'https://r2.signed.example.com/briefs/cli-1/p1.webp',
          'https://r2.signed.example.com/briefs/cli-1/p2.webp',
        ],
        sketchKey: 'briefs/cli-1/denah.pdf',
        signedSketchUrl: 'https://r2.signed.example.com/briefs/cli-1/denah.pdf',
        stylePreference: 'Japandi',
        budgetMin: 3_000_000,
        budgetMax: 5_000_000,
        constraintsNotes: 'Jendela utama menghadap timur',
        inspirationUrls: ['https://cdn.example.com/insp.webp'],
        createdAt: '2026-11-30T08:00:00.000Z',
      },
      offers: activeOffer ? [activeOffer] : [],
      activeOffer,
      messagesPreview: [
        {
          id: 'msg-1',
          senderId: 'cli-1',
          senderName: 'Sinta Client',
          messageType: 'text' as const,
          content: 'Halo desainer, mohon tinjau ukuran kamar saya.',
          createdAt: '2026-11-30T08:05:00.000Z',
          readAt: null,
        },
      ],
    }
  }

  test('renders OrderDetailView inside max-w-4xl without BottomNavigation, showing timeline, Brief Card photos, and integrated #order-chat', async () => {
    const { OrderDetailView } = await import(
      '@/components/orders/order-detail-view'
    )

    const html = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: makeDetailData({ role: 'client', status: 'offered' }),
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).not.toContain('aria-label="Navigasi utama"')
    expect(html).toContain('#order-chat')
    expect(html).toContain('Chat Pesanan')
    expect(html).toContain('14.7 m²')
    expect(html).toContain('https://r2.signed.example.com/briefs/cli-1/p1.webp')
    expect(html).toContain('https://r2.signed.example.com/briefs/cli-1/denah.pdf')
    expect(html).toContain('Jendela utama menghadap timur')
    expect(html).toContain('Terima &amp; Bayar')
    expect(html).toContain('Tolak Penawaran')
    expect(html).toContain('Batalkan Pesanan')

    const aspectBlocks =
      html.match(/<div[^>]*data-slot="aspect-ratio"[^>]*>[\s\S]*?<\/div>/g) ?? []
    expect(aspectBlocks.length).toBeGreaterThanOrEqual(2)
    for (const block of aspectBlocks) {
      expect(block).not.toContain('<button')
    }
  })

  test('renders Designer offer/supersede controls when editable and locks scope/price after payment', async () => {
    const { OrderDetailView } = await import(
      '@/components/orders/order-detail-view'
    )

    const appliedDesignerHtml = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: designerUser,
        data: makeDetailData({ role: 'designer', status: 'applied' }),
      }),
    )
    expect(appliedDesignerHtml).toContain('Kirim Penawaran')
    expect(appliedDesignerHtml).toContain('Tolak Brief')
    expect(appliedDesignerHtml).toContain('name="maxRevisions"')
    expect(appliedDesignerHtml).toContain('value="2"')

    const offeredDesignerHtml = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: designerUser,
        data: makeDetailData({ role: 'designer', status: 'offered' }),
      }),
    )
    expect(offeredDesignerHtml).toContain('menggantikan')

    const lockedDesignerHtml = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: designerUser,
        data: makeDetailData({
          role: 'designer',
          status: 'consultation',
          activeOfferStatus: 'accepted',
        }),
      }),
    )
    expect(lockedDesignerHtml).toContain('Harga &amp; lingkup terkunci')
    expect(lockedDesignerHtml).not.toContain('Kirim Penawaran Baru')
  })

  test('renders Client awaiting_payment payment link and Not Found / skeleton / error boundaries cleanly', async () => {
    const { OrderDetailView } = await import(
      '@/components/orders/order-detail-view'
    )
    const { OrderDetailSkeleton } = await import(
      '@/components/orders/order-detail-skeleton'
    )
    const { OrderDetailErrorBoundary } = await import(
      '@/components/orders/order-detail-error-boundary'
    )

    const awaitingHtml = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: makeDetailData({
          role: 'client',
          status: 'awaiting_payment',
          activeOfferStatus: 'accepted',
        }),
      }),
    )
    expect(awaitingHtml).toContain('/orders/ord-1/payment')
    expect(awaitingHtml).toContain('Batalkan Pesanan')

    const notFoundHtml = renderOrdersWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-missing',
        viewer: clientUser,
        data: null,
      }),
    )
    expect(notFoundHtml).toContain('Pesanan tidak ditemukan')
    expect(notFoundHtml).toContain('/orders')

    const skeletonHtml = renderOrdersWithRouter(
      createElement(OrderDetailSkeleton),
    )
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderOrdersWithRouter(
      createElement(OrderDetailErrorBoundary, {
        error: new Error('Gagal memuat detail pesanan'),
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Coba Lagi')
  })
})

describe('Task 5: /orders/$orderId Route Integration', () => {
  test('declares auth guard, participant loader, pendingComponent, and errorComponent in src/routes/orders.$orderId.tsx', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/orders.$orderId.tsx'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/orders/$orderId')")
    expect(routeSource).toContain('requireAuthBeforeLoad')
    expect(routeSource).toContain('getOrderDetailFn')
    expect(routeSource).toContain('pendingComponent: OrderDetailSkeleton')
    expect(routeSource).toContain('errorComponent: OrderDetailErrorBoundary')
  })
})

describe('Final Review Fixes (Critical & Important Findings)', () => {
  test('uses /orders/ index route so /orders/$orderId attaches to __root__ and is not swallowed by /orders layout', () => {
    const indexRouteSource = readFileSync(
      resolve(process.cwd(), 'src/routes/orders.index.tsx'),
      'utf8',
    )
    expect(indexRouteSource).toContain("createFileRoute('/orders/')")

    const router = getRouter()
    const detailMatches = router.matchRoutes('/orders/ord-1')
    const routeIds = detailMatches.map((m) => m.routeId)
    expect(routeIds).toEqual(['__root__', '/orders/$orderId'])
  })

  test('allows arbitrary whole-Rupiah offer prices by using step=1 with min=1', async () => {
    const { OrderOfferPanel } = await import(
      '@/components/orders/order-offer-panel'
    )
    const html = renderOrdersWithRouter(
      createElement(OrderOfferPanel, {
        onMutated: () => {},
        data: {
          role: 'designer',
          effectiveStatus: 'applied',
          appliedExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          unreadCount: 0,
          order: {
            id: 'ord-1',
            briefId: 'brief-1',
            clientId: 'cli-1',
            clientName: 'Sinta Client',
            clientAvatarUrl: null,
            designerId: 'des-user-1',
            designerProfileId: 'des-prof-1',
            designerName: 'Nadia Studio',
            designerAvatarUrl: null,
            designerLastSeenAt: null,
            status: 'applied',
            declineReason: null,
            activeOfferId: null,
            workStartedAt: null,
            deadlineAt: null,
            completedAt: null,
            revisionsUsed: 0,
            createdAt: '2026-11-30T08:00:00.000Z',
            updatedAt: '2026-11-30T08:00:00.000Z',
          },
          brief: {
            id: 'brief-1',
            roomCategory: 'bedroom',
            lengthM: 3.5,
            widthM: 4.2,
            ceilingHeightM: 3.0,
            floorAreaM2: 14.7,
            roomPhotoKeys: ['briefs/cli-1/p1.webp', 'briefs/cli-1/p2.webp'],
            signedPhotoUrls: [],
            sketchKey: null,
            signedSketchUrl: null,
            stylePreference: 'Japandi',
            budgetMin: null,
            budgetMax: null,
            constraintsNotes: null,
            inspirationUrls: [],
            createdAt: '2026-11-30T08:00:00.000Z',
          },
          offers: [],
          activeOffer: null,
          messagesPreview: [],
        },
      }),
    )

    expect(html).toContain('id="offer-price-input"')
    expect(html).toContain('min="1"')
    expect(html).toContain('step="1"')
    expect(html).not.toContain('step="50000"')
  })

  test('guards modal close/loading states and resets OrderOfferPanel state across orders or superseded offers', () => {
    const offerPanelSource = readFileSync(
      resolve(process.cwd(), 'src/components/orders/order-offer-panel.tsx'),
      'utf8',
    )
    expect(offerPanelSource).toContain('rejectOpen')
    expect(offerPanelSource).toContain('cancelOpen')
    expect(offerPanelSource).toContain('setRejectOpen(false)')
    expect(offerPanelSource).toContain('setCancelOpen(false)')
    expect(offerPanelSource).toContain('useEffect')

    const detailViewSource = readFileSync(
      resolve(process.cwd(), 'src/components/orders/order-detail-view.tsx'),
      'utf8',
    )
    expect(detailViewSource).toContain('key={data.order.id}')
  })

  test('uses non-overflowing SQL sum cast for ledger aggregation and scopes lazy expiry safely', () => {
    const ordersServiceSource = readFileSync(
      resolve(process.cwd(), 'src/server/services/orders.ts'),
      'utf8',
    )
    expect(ordersServiceSource).not.toContain(
      'sum(${ledgerEntries.amount}), 0)::int',
    )
    expect(ordersServiceSource).toContain('double precision')
    expect(ordersServiceSource).toContain('eq(orders.activeOfferId')
  })
})





