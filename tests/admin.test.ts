import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider } from '@tanstack/react-router'
import { describe, expect, it } from 'bun:test'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { SessionUser } from '@/lib/schema/auth'
import {
  adminDashboardDataSchema,
  adminDeletePortfolioItemInputSchema,
  adminDeleteReviewInputSchema,
  adminUpdateUserRoleInputSchema,
} from '@/lib/schema/admin'
import type { AdminDashboardData } from '@/lib/schema/admin'
import {
  AdminError,
  deletePortfolioItemByAdminLogic,
  deleteReviewByAdminLogic,
  getAdminDashboardDataLogic,
  updateUserRoleByAdminLogic,
} from '@/server/services/admin'
import type { AdminMutationTx } from '@/server/services/admin'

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

describe('Task 3: Admin Mutation Services & Server Functions', () => {
  it('updateUserRoleByAdminLogic blocks non-admins, prevents self-demotion, and ensures designer profile on designer promotion', async () => {
    const users = [
      { id: 'adm-1', role: 'admin' as string | null },
      { id: 'cli-1', role: 'client' as string | null },
    ]
    const ensuredDesignerIds: string[] = []

    const deps = {
      isDbConfigured: () => true,
      now: () => BASE_NOW,
      runInTransaction: async <T>(cb: (tx: AdminMutationTx) => Promise<T>) =>
        cb({
          findUserById: async (id) => users.find((u) => u.id === id) ?? null,
          updateUserRole: async (id, role) => {
            const target = users.find((u) => u.id === id)
            if (!target) return false
            target.role = role
            return true
          },
          ensureDesignerProfile: async (id) => {
            ensuredDesignerIds.push(id)
          },
          deleteReviewById: async () => false,
          findPortfolioItemById: async () => null,
          deletePortfolioItemById: async () => false,
          promoteNextPortfolioCover: async () => null,
        }),
    }

    await expect(
      updateUserRoleByAdminLogic(
        clientUser,
        { userId: 'cli-1', role: 'admin' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Self-demotion blocked (409)
    await expect(
      updateUserRoleByAdminLogic(
        adminUser,
        { userId: 'adm-1', role: 'client' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    // Nonexistent user (404)
    await expect(
      updateUserRoleByAdminLogic(
        adminUser,
        { userId: 'usr-missing', role: 'designer' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })

    // Switching client -> designer ensures designer_profiles row
    const updated = await updateUserRoleByAdminLogic(
      adminUser,
      { userId: 'cli-1', role: 'designer' },
      deps,
    )
    expect(updated).toEqual({ userId: 'cli-1', role: 'designer' })
    expect(users.find((u) => u.id === 'cli-1')?.role).toBe('designer')
    expect(ensuredDesignerIds).toEqual(['cli-1'])
  })

  it('deleteReviewByAdminLogic and deletePortfolioItemByAdminLogic enforce admin auth, 404s, and cover reassignment', async () => {
    const reviewsStore = [{ id: 'rev-1' }]
    const portfolioStore = [
      { id: 'port-cover', designerId: 'prof-1', isCover: true, sortOrder: 0 },
      { id: 'port-next', designerId: 'prof-1', isCover: false, sortOrder: 1 },
    ]

    const deps = {
      isDbConfigured: () => true,
      now: () => BASE_NOW,
      runInTransaction: async <T>(cb: (tx: AdminMutationTx) => Promise<T>) =>
        cb({
          findUserById: async () => null,
          updateUserRole: async () => false,
          ensureDesignerProfile: async () => {},
          deleteReviewById: async (reviewId) => {
            const idx = reviewsStore.findIndex((r) => r.id === reviewId)
            if (idx < 0) return false
            reviewsStore.splice(idx, 1)
            return true
          },
          findPortfolioItemById: async (portfolioItemId) =>
            portfolioStore.find((p) => p.id === portfolioItemId) ?? null,
          deletePortfolioItemById: async (portfolioItemId) => {
            const idx = portfolioStore.findIndex((p) => p.id === portfolioItemId)
            if (idx < 0) return false
            portfolioStore.splice(idx, 1)
            return true
          },
          promoteNextPortfolioCover: async (designerId) => {
            const next = portfolioStore
              .filter((p) => p.designerId === designerId)
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .at(0)
            if (!next) return null
            next.isCover = true
            return next.id
          },
        }),
    }

    await expect(
      deleteReviewByAdminLogic(designerUser, { reviewId: 'rev-1' }, deps),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    await expect(
      deleteReviewByAdminLogic(adminUser, { reviewId: 'rev-missing' }, deps),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })

    const deletedRev = await deleteReviewByAdminLogic(
      adminUser,
      { reviewId: 'rev-1' },
      deps,
    )
    expect(deletedRev).toEqual({ reviewId: 'rev-1' })
    expect(reviewsStore).toHaveLength(0)

    await expect(
      deletePortfolioItemByAdminLogic(
        clientUser,
        { portfolioItemId: 'port-cover' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    await expect(
      deletePortfolioItemByAdminLogic(
        adminUser,
        { portfolioItemId: 'port-missing' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })

    const deletedPort = await deletePortfolioItemByAdminLogic(
      adminUser,
      { portfolioItemId: 'port-cover' },
      deps,
    )
    expect(deletedPort).toEqual({
      portfolioItemId: 'port-cover',
      promotedCoverId: 'port-next',
    })
    expect(portfolioStore).toHaveLength(1)
    expect(portfolioStore[0]?.isCover).toBe(true)
  })

  it('isolates server-only modules from src/server/functions/admin.ts and exports exact 4 server functions', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/admin.ts'),
      'utf8',
    )
    const staticImports =
      fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('@/server/services')
      expect(line).not.toContain('drizzle-orm')
    }

    const adminFns = await import('@/server/functions/admin')
    expect(Object.keys(adminFns).sort()).toEqual([
      'deletePortfolioItemByAdminFn',
      'deleteReviewByAdminFn',
      'getAdminDashboardDataFn',
      'updateUserRoleByAdminFn',
    ])
  })
})

function renderAdminWithProviders(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterContextProvider, {
        router: getRouter(),
        children: createElement(TooltipProvider, { children: node }),
      }),
    }),
  )
}

function makeSampleAdminDashboardData(): AdminDashboardData {
  return adminDashboardDataSchema.parse({
    overview: {
      totalUsers: 4,
      clientCount: 1,
      designerCount: 1,
      adminCount: 1,
      unassignedCount: 1,
      totalOrders: 2,
      activeOrdersCount: 1,
      completedOrdersCount: 1,
      closedOrdersCount: 0,
      totalEscrowReceived: 3_150_000,
      inEscrowBalance: 1_150_000,
      totalEscrowReleased: 2_000_000,
      paidRevisionAddonsCount: 1,
      paidRevisionAddonsTotal: 150_000,
      totalPortfolioItems: 1,
      totalReviews: 1,
      averageRating: 5,
    },
    users: [
      {
        id: 'adm-1',
        name: 'Admin Ruang Desain',
        email: 'admin@ruangdesain.id',
        image: null,
        role: 'admin',
        createdAt: '2026-12-01T08:00:00.000Z',
        designerProfileId: null,
        designerCity: null,
        portfolioCount: 0,
        ordersAsClientCount: 0,
        ordersAsDesignerCount: 0,
      },
      {
        id: 'des-1',
        name: 'Arunika Studio',
        email: 'arunika@example.com',
        image: null,
        role: 'designer',
        createdAt: '2026-12-02T08:00:00.000Z',
        designerProfileId: 'prof-1',
        designerCity: 'Bandung',
        portfolioCount: 3,
        ordersAsClientCount: 0,
        ordersAsDesignerCount: 2,
      },
    ],
    orders: [
      {
        id: 'ord-delivered-1',
        roomCategory: 'living_room',
        status: 'delivered',
        effectiveStatus: 'delivered',
        clientName: 'Dina Klien',
        designerName: 'Arunika Studio',
        offerPrice: 1_000_000,
        paidRevisionAddonsTotal: 150_000,
        revisionsUsed: 2,
        maxRevisions: 2,
        extraRevisionsGranted: 1,
        latestPaymentStatus: 'paid',
        latestInvoiceNumber: 'DSNREV001',
        createdAt: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ],
    payments: [
      {
        id: 'pay-1',
        orderId: 'ord-delivered-1',
        invoiceNumber: 'DSN001',
        kind: 'order',
        amount: 1_000_000,
        status: 'paid',
        paymentMethod: 'QRIS_DOKU',
        clientName: 'Dina Klien',
        designerName: 'Arunika Studio',
        paidAt: '2026-12-10T09:00:00.000Z',
        createdAt: '2026-12-10T08:30:00.000Z',
      },
      {
        id: 'pay-2',
        orderId: 'ord-delivered-1',
        invoiceNumber: 'DSNREV001',
        kind: 'revision_addon',
        amount: 150_000,
        status: 'paid',
        paymentMethod: 'VIRTUAL_ACCOUNT_BCA',
        clientName: 'Dina Klien',
        designerName: 'Arunika Studio',
        paidAt: '2026-12-11T09:00:00.000Z',
        createdAt: '2026-12-11T08:30:00.000Z',
      },
    ],
    reviews: [
      {
        id: 'rev-1',
        orderId: 'ord-delivered-1',
        rating: 5,
        comment: 'Desain sangat presisi dan rapi.',
        clientName: 'Dina Klien',
        designerName: 'Arunika Studio',
        roomCategory: 'living_room',
        createdAt: '2026-12-12T10:00:00.000Z',
      },
    ],
    portfolioItems: [
      {
        id: 'port-1',
        title: 'Kamar Japandi Hangat',
        category: 'bedroom',
        imageUrl: 'https://cdn.example.com/japandi.webp',
        completionYear: 2025,
        isCover: true,
        designerProfileId: 'prof-1',
        designerName: 'Arunika Studio',
        createdAt: '2026-12-03T08:00:00.000Z',
      },
    ],
  })
}

describe('Task 4: Admin Dashboard UI Panels, Skeleton & Error Boundary', () => {
  it('renders AdminDashboardView, panels, skeleton, and error boundary cleanly with zero asChild and zero emojis', async () => {
    const { AdminDashboardView } = await import(
      '@/components/admin/admin-dashboard-view'
    )
    const { AdminUsersPanel } = await import(
      '@/components/admin/admin-users-panel'
    )
    const { AdminOrdersFinancePanel } = await import(
      '@/components/admin/admin-orders-finance-panel'
    )
    const { AdminModerationPanel } = await import(
      '@/components/admin/admin-moderation-panel'
    )
    const { AdminSkeleton } = await import('@/components/admin/admin-skeleton')
    const { AdminErrorBoundary } = await import(
      '@/components/admin/admin-error-boundary'
    )

    const sampleData = makeSampleAdminDashboardData()

    const dashboardHtml = renderAdminWithProviders(
      createElement(AdminDashboardView, { viewer: adminUser, data: sampleData }),
    )
    expect(dashboardHtml).toContain('max-w-7xl')
    expect(dashboardHtml).toContain('Panel Admin')
    expect(dashboardHtml).toContain('3.150.000')
    expect(dashboardHtml).toContain('1.150.000')
    expect(dashboardHtml).toContain('Pengguna')
    expect(dashboardHtml).toContain('Pesanan &amp; Escrow')
    expect(dashboardHtml).toContain('Moderasi')
    expect(dashboardHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const usersHtml = renderAdminWithProviders(
      createElement(AdminUsersPanel, {
        viewerUserId: adminUser.id,
        users: sampleData.users,
        onMutated: () => {},
      }),
    )
    expect(usersHtml).toContain('Arunika Studio')
    expect(usersHtml).toContain('/designers/prof-1')
    expect(usersHtml).toContain('Akun Anda')

    const financeHtml = renderAdminWithProviders(
      createElement(AdminOrdersFinancePanel, {
        orders: sampleData.orders,
        payments: sampleData.payments,
      }),
    )
    expect(financeHtml).toContain('DSN001')
    expect(financeHtml).toContain('DSNREV001')
    expect(financeHtml).toContain('Penawaran Awal')
    expect(financeHtml).toContain('Revisi Tambahan')

    const moderationHtml = renderAdminWithProviders(
      createElement(AdminModerationPanel, {
        reviews: sampleData.reviews,
        portfolioItems: sampleData.portfolioItems,
        onMutated: () => {},
      }),
    )
    expect(moderationHtml).toContain('Desain sangat presisi dan rapi.')
    expect(moderationHtml).toContain('Hapus Ulasan')
    expect(moderationHtml).toContain('Kamar Japandi Hangat')
    expect(moderationHtml).toContain('Hapus Karya')

    const skeletonHtml = renderAdminWithProviders(
      createElement(AdminSkeleton, {}),
    )
    expect(skeletonHtml).toContain('max-w-7xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderAdminWithProviders(
      createElement(AdminErrorBoundary, {
        error: new Error('Gagal memuat data admin'),
      }),
    )
    expect(errorHtml).toContain('max-w-7xl')
    expect(errorHtml).toContain('Coba Lagi')

    const adminDir = resolve(process.cwd(), 'src/components/admin')
    for (const file of readdirSync(adminDir)) {
      if (!file.endsWith('.tsx')) continue
      const src = readFileSync(resolve(adminDir, file), 'utf8')
      expect(src).not.toContain('asChild')
    }
  })
})

describe('Task 5: /admin Route Contract', () => {
  it('declares admin-only beforeLoad guard, loader, pendingComponent, and errorComponent in src/routes/admin.tsx', () => {
    const routeSrc = readFileSync(
      resolve(process.cwd(), 'src/routes/admin.tsx'),
      'utf8',
    )
    expect(routeSrc).toContain("createFileRoute('/admin')")
    expect(routeSrc).toContain('requireAuthBeforeLoad')
    expect(routeSrc).toContain("allowedRoles: ['admin']")
    expect(routeSrc).toContain('getAdminDashboardDataFn')
    expect(routeSrc).toContain('pendingComponent: AdminSkeleton')
    expect(routeSrc).toContain('errorComponent: AdminErrorBoundary')
  })
})
