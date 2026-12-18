import { describe, expect, it } from 'bun:test'
import type { SessionUser } from '@/lib/schema/auth'
import {
  adminDashboardDataSchema,
  adminDeletePortfolioItemInputSchema,
  adminDeleteReviewInputSchema,
  adminUpdateUserRoleInputSchema,
} from '@/lib/schema/admin'
import {
  AdminError,
  getAdminDashboardDataLogic,
} from '@/server/services/admin'

const BASE_NOW = new Date('2026-12-18T10:00:00.000Z')

const adminUser: SessionUser = {
  id: 'adm-1',
  name: 'Admin Ruang Desain',
  email: 'admin@ruangdesain.id',
  image: null,
  role: 'admin',
}

const clientUser: SessionUser = {
  id: 'cli-1',
  name: 'Dina Klien',
  email: 'dina@example.com',
  image: null,
  role: 'client',
}

const designerUser: SessionUser = {
  id: 'des-1',
  name: 'Arunika Studio',
  email: 'arunika@example.com',
  image: null,
  role: 'designer',
}

describe('Task 2: Admin Schemas & Platform Overview Read Service', () => {
  it('validates admin mutation input schemas strictly', () => {
    expect(
      adminUpdateUserRoleInputSchema.safeParse({
        userId: 'usr-1',
        role: 'admin',
      }).success,
    ).toBe(true)
    expect(
      adminUpdateUserRoleInputSchema.safeParse({
        userId: '   ',
        role: 'client',
      }).success,
    ).toBe(false)
    expect(
      adminUpdateUserRoleInputSchema.safeParse({
        userId: 'usr-1',
        role: 'superadmin',
      }).success,
    ).toBe(false)

    expect(
      adminDeleteReviewInputSchema.safeParse({ reviewId: 'rev-1' }).success,
    ).toBe(true)
    expect(
      adminDeleteReviewInputSchema.safeParse({ reviewId: '' }).success,
    ).toBe(false)

    expect(
      adminDeletePortfolioItemInputSchema.safeParse({
        portfolioItemId: 'port-1',
      }).success,
    ).toBe(true)
    expect(
      adminDeletePortfolioItemInputSchema.safeParse({ portfolioItemId: ' ' })
        .success,
    ).toBe(false)
  })

  it('rejects guest (401), client (403), and designer (403) callers on getAdminDashboardDataLogic', async () => {
    await expect(
      getAdminDashboardDataLogic(null, { isDbConfigured: () => true }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 })

    await expect(
      getAdminDashboardDataLogic(clientUser, { isDbConfigured: () => true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    await expect(
      getAdminDashboardDataLogic(designerUser, { isDbConfigured: () => true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    try {
      await getAdminDashboardDataLogic(clientUser, {
        isDbConfigured: () => true,
      })
    } catch (err) {
      expect(err).toBeInstanceOf(AdminError)
    }
  })

  it('returns zeroed overview cleanly when database is unconfigured', async () => {
    const empty = await getAdminDashboardDataLogic(adminUser, {
      isDbConfigured: () => false,
    })
    expect(adminDashboardDataSchema.safeParse(empty).success).toBe(true)
    expect(empty.overview.totalUsers).toBe(0)
    expect(empty.overview.inEscrowBalance).toBe(0)
    expect(empty.users).toEqual([])
    expect(empty.orders).toEqual([])
    expect(empty.payments).toEqual([])
    expect(empty.reviews).toEqual([])
    expect(empty.portfolioItems).toEqual([])
  })

  it('aggregates user counts, effective order statuses, multi-addon escrow ledger sums, and ratings accurately', async () => {
    const recent = new Date(BASE_NOW.getTime() - 2 * 60 * 60 * 1000)
    const oldApplied = new Date(BASE_NOW.getTime() - 72 * 60 * 60 * 1000)

    const result = await getAdminDashboardDataLogic(adminUser, {
      isDbConfigured: () => true,
      now: () => BASE_NOW,
      loadSnapshot: async () => ({
        users: [
          {
            id: 'adm-1',
            name: 'Admin Ruang Desain',
            email: 'admin@ruangdesain.id',
            image: null,
            role: 'admin',
            createdAt: recent,
          },
          {
            id: 'cli-1',
            name: 'Dina Klien',
            email: 'dina@example.com',
            image: null,
            role: 'client',
            createdAt: recent,
          },
          {
            id: 'des-1',
            name: 'Arunika Studio',
            email: 'arunika@example.com',
            image: null,
            role: 'designer',
            createdAt: recent,
          },
          {
            id: 'usr-new',
            name: 'Baru Masuk',
            email: 'baru@example.com',
            image: null,
            role: null,
            createdAt: recent,
          },
        ],
        designerProfiles: [
          {
            id: 'prof-1',
            userId: 'des-1',
            city: 'Bandung',
          },
        ],
        orders: [
          {
            id: 'ord-delivered',
            briefId: 'brf-1',
            roomCategory: 'living_room',
            clientId: 'cli-1',
            designerId: 'des-1',
            status: 'delivered',
            activeOfferId: 'off-1',
            paymentExpiresAt: null,
            revisionsUsed: 2,
            extraRevisionsGranted: 1,
            createdAt: recent,
            updatedAt: recent,
          },
          {
            id: 'ord-completed',
            briefId: 'brf-2',
            roomCategory: 'bedroom',
            clientId: 'cli-1',
            designerId: 'des-1',
            status: 'completed',
            activeOfferId: 'off-2',
            paymentExpiresAt: null,
            revisionsUsed: 1,
            extraRevisionsGranted: 0,
            createdAt: recent,
            updatedAt: recent,
          },
          {
            id: 'ord-stale-applied',
            briefId: 'brf-3',
            roomCategory: 'kitchen',
            clientId: 'cli-1',
            designerId: 'des-1',
            status: 'applied',
            activeOfferId: null,
            paymentExpiresAt: null,
            revisionsUsed: 0,
            extraRevisionsGranted: 0,
            createdAt: oldApplied,
            updatedAt: oldApplied,
          },
        ],
        offers: [
          {
            id: 'off-1',
            orderId: 'ord-delivered',
            price: 1_000_000,
            maxRevisions: 2,
            expiresAt: recent,
          },
          {
            id: 'off-2',
            orderId: 'ord-completed',
            price: 2_000_000,
            maxRevisions: 2,
            expiresAt: recent,
          },
        ],
        revisionAddons: [
          {
            id: 'addon-1',
            orderId: 'ord-delivered',
            price: 150_000,
            status: 'paid',
          },
          {
            id: 'addon-2',
            orderId: 'ord-delivered',
            price: 200_000,
            status: 'pending',
          },
        ],
        payments: [
          {
            id: 'pay-1',
            orderId: 'ord-delivered',
            revisionAddonId: null,
            invoiceNumber: 'DSN001',
            amount: 1_000_000,
            status: 'paid',
            paymentMethod: 'QRIS_DOKU',
            paidAt: recent,
            createdAt: recent,
          },
          {
            id: 'pay-2',
            orderId: 'ord-delivered',
            revisionAddonId: 'addon-1',
            invoiceNumber: 'DSNREV001',
            amount: 150_000,
            status: 'paid',
            paymentMethod: 'VIRTUAL_ACCOUNT_BCA',
            paidAt: recent,
            createdAt: recent,
          },
          {
            id: 'pay-3',
            orderId: 'ord-completed',
            revisionAddonId: null,
            invoiceNumber: 'DSN002',
            amount: 2_000_000,
            status: 'paid',
            paymentMethod: 'QRIS_DOKU',
            paidAt: recent,
            createdAt: recent,
          },
        ],
        ledgerEntries: [
          { entryType: 'payment_received', amount: 1_000_000 },
          { entryType: 'payment_received', amount: 150_000 },
          { entryType: 'payment_received', amount: 2_000_000 },
          { entryType: 'escrow_release', amount: 2_000_000 },
        ],
        reviews: [
          {
            id: 'rev-1',
            orderId: 'ord-completed',
            clientId: 'cli-1',
            designerId: 'des-1',
            rating: 5,
            comment: 'Sangat memuaskan!',
            createdAt: recent,
          },
          {
            id: 'rev-2',
            orderId: 'ord-delivered',
            clientId: 'cli-1',
            designerId: 'des-1',
            rating: 4,
            comment: 'Bagus',
            createdAt: recent,
          },
        ],
        portfolioItems: [
          {
            id: 'port-1',
            designerId: 'prof-1',
            title: 'Kamar Japandi',
            category: 'bedroom',
            imageUrl: 'https://cdn.example.com/japandi.webp',
            completionYear: 2025,
            isCover: true,
            createdAt: recent,
          },
        ],
      }),
    })

    expect(result.overview).toEqual({
      totalUsers: 4,
      clientCount: 1,
      designerCount: 1,
      adminCount: 1,
      unassignedCount: 1,
      totalOrders: 3,
      activeOrdersCount: 1,
      completedOrdersCount: 1,
      closedOrdersCount: 1,
      totalEscrowReceived: 3_150_000,
      inEscrowBalance: 1_150_000,
      totalEscrowReleased: 2_000_000,
      paidRevisionAddonsCount: 1,
      paidRevisionAddonsTotal: 150_000,
      totalPortfolioItems: 1,
      totalReviews: 2,
      averageRating: 4.5,
    })

    const deliveredOrder = result.orders.find((o) => o.id === 'ord-delivered')
    expect(deliveredOrder).toMatchObject({
      effectiveStatus: 'delivered',
      offerPrice: 1_000_000,
      paidRevisionAddonsTotal: 150_000,
      revisionsUsed: 2,
      maxRevisions: 2,
      extraRevisionsGranted: 1,
    })
    const expiredOrder = result.orders.find((o) => o.id === 'ord-stale-applied')
    expect(expiredOrder?.effectiveStatus).toBe('expired')

    const addonPayment = result.payments.find(
      (p) => p.invoiceNumber === 'DSNREV001',
    )
    expect(addonPayment?.kind).toBe('revision_addon')
    expect(result.reviews).toHaveLength(2)
    expect(result.portfolioItems).toHaveLength(1)
  })
})
