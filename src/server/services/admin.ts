import { asc, desc, eq } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  briefs,
  designerProfiles,
  ledgerEntries,
  offers,
  orders,
  payments,
  portfolioItems,
  reviews,
  revisionAddons,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import {
  adminDashboardDataSchema,
  adminDeletePortfolioItemInputSchema,
  adminDeleteReviewInputSchema,
  adminUpdateUserRoleInputSchema,
} from '@/lib/schema/admin.ts'
import type {
  AdminDashboardData,
  AdminDeletePortfolioItemInput,
  AdminDeleteReviewInput,
  AdminUpdateUserRoleInput,
} from '@/lib/schema/admin.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import { roomCategorySchema, userRoleSchema } from '@/lib/schema/domain.ts'
import type {
  LedgerEntryType,
  OrderStatus,
  PaymentStatus,
  RevisionAddonStatus,
  RoomCategory,
  UserRole,
} from '@/lib/schema/domain.ts'
import {
  computeDesignerLedgerSummary,
  resolveEffectiveOrderStatus,
} from '@/lib/schema/orders.ts'

export type AdminErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'SERVICE_UNAVAILABLE'

/** Structured domain error raised by admin queries and moderation actions. */
export class AdminError extends Error {
  readonly code: AdminErrorCode
  readonly statusCode: number

  constructor(code: AdminErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'AdminError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface AdminSnapshot {
  users: readonly {
    id: string
    name: string
    email: string
    image: string | null
    role: string | null
    createdAt: Date | string
  }[]
  designerProfiles: readonly {
    id: string
    userId: string
    city: string | null
  }[]
  orders: readonly {
    id: string
    briefId: string
    roomCategory: string
    clientId: string
    designerId: string
    status: OrderStatus
    activeOfferId: string | null
    paymentExpiresAt: Date | string | null
    revisionsUsed: number
    extraRevisionsGranted: number
    createdAt: Date | string
    updatedAt: Date | string
  }[]
  offers: readonly {
    id: string
    orderId: string
    price: number
    maxRevisions: number | null
    expiresAt: Date | string
  }[]
  revisionAddons: readonly {
    id: string
    orderId: string
    price: number
    status: RevisionAddonStatus
  }[]
  payments: readonly {
    id: string
    orderId: string
    revisionAddonId: string | null
    invoiceNumber: string
    amount: number
    status: PaymentStatus
    paymentMethod: string | null
    paidAt: Date | string | null
    createdAt: Date | string
  }[]
  ledgerEntries: readonly {
    entryType: LedgerEntryType
    amount: number
  }[]
  reviews: readonly {
    id: string
    orderId: string
    clientId: string
    designerId: string
    rating: number
    comment: string | null
    createdAt: Date | string
  }[]
  portfolioItems: readonly {
    id: string
    designerId: string
    title: string
    category: string
    imageUrl: string
    completionYear: number | null
    isCover: boolean
    createdAt: Date | string
  }[]
}

export interface AdminDashboardDeps {
  isDbConfigured?: () => boolean
  loadSnapshot?: () => Promise<AdminSnapshot>
  now?: () => Date
}

export interface AdminMutationTx {
  findUserById: (
    userId: string,
  ) => Promise<{ id: string; role: string | null } | null>
  updateUserRole: (
    userId: string,
    role: UserRole,
    now: Date,
  ) => Promise<boolean>
  ensureDesignerProfile: (userId: string, now: Date) => Promise<void>
  deleteReviewById: (reviewId: string) => Promise<boolean>
  findPortfolioItemById: (
    portfolioItemId: string,
  ) => Promise<{ id: string; designerId: string; isCover: boolean } | null>
  deletePortfolioItemById: (portfolioItemId: string) => Promise<boolean>
  promoteNextPortfolioCover: (designerId: string) => Promise<string | null>
}

export interface AdminMutationDeps {
  isDbConfigured?: () => boolean
  runInTransaction?: <T>(cb: (tx: AdminMutationTx) => Promise<T>) => Promise<T>
  now?: () => Date
}

const CLOSED_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'declined',
  'rejected',
  'expired',
  'payment_expired',
  'cancelled',
])

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
}

function toIsoRequired(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime())
    ? new Date(0).toISOString()
    : date.toISOString()
}

function toIsoNullable(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function parseRoomCategory(raw: string): RoomCategory {
  const parsed = roomCategorySchema.safeParse(raw)
  return parsed.success ? parsed.data : 'bedroom'
}

function parseUserRoleOrNull(raw: string | null | undefined): UserRole | null {
  if (!raw) return null
  const parsed = userRoleSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** Enforces that the caller is an authenticated `admin` user. */
export function assertAdminCaller(callerUser: SessionUser | null): SessionUser {
  if (!callerUser) {
    throw new AdminError(
      'UNAUTHORIZED',
      'Masuk terlebih dahulu untuk mengakses panel admin.',
      401,
    )
  }
  if (callerUser.role !== 'admin') {
    throw new AdminError(
      'FORBIDDEN',
      'Hanya akun Admin yang dapat mengakses halaman dan tindakan ini.',
      403,
    )
  }
  return callerUser
}

async function loadAdminSnapshotFromDb(): Promise<AdminSnapshot> {
  const [
    userRows,
    profileRows,
    orderRows,
    offerRows,
    addonRows,
    paymentRows,
    ledgerRows,
    reviewRows,
    portfolioRows,
  ] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        createdAt: user.createdAt,
      })
      .from(user)
      .orderBy(desc(user.createdAt)),
    db
      .select({
        id: designerProfiles.id,
        userId: designerProfiles.userId,
        city: designerProfiles.city,
      })
      .from(designerProfiles),
    db
      .select({
        id: orders.id,
        briefId: orders.briefId,
        roomCategory: briefs.roomCategory,
        clientId: orders.clientId,
        designerId: orders.designerId,
        status: orders.status,
        activeOfferId: orders.activeOfferId,
        paymentExpiresAt: orders.paymentExpiresAt,
        revisionsUsed: orders.revisionsUsed,
        extraRevisionsGranted: orders.extraRevisionsGranted,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      })
      .from(orders)
      .innerJoin(briefs, eq(orders.briefId, briefs.id))
      .orderBy(desc(orders.updatedAt)),
    db
      .select({
        id: offers.id,
        orderId: offers.orderId,
        price: offers.price,
        maxRevisions: offers.maxRevisions,
        expiresAt: offers.expiresAt,
      })
      .from(offers),
    db
      .select({
        id: revisionAddons.id,
        orderId: revisionAddons.orderId,
        price: revisionAddons.price,
        status: revisionAddons.status,
      })
      .from(revisionAddons),
    db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        revisionAddonId: payments.revisionAddonId,
        invoiceNumber: payments.invoiceNumber,
        amount: payments.amount,
        status: payments.status,
        paymentMethod: payments.paymentMethod,
        paidAt: payments.paidAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .orderBy(desc(payments.createdAt)),
    db
      .select({
        entryType: ledgerEntries.entryType,
        amount: ledgerEntries.amount,
      })
      .from(ledgerEntries),
    db
      .select({
        id: reviews.id,
        orderId: reviews.orderId,
        clientId: reviews.clientId,
        designerId: reviews.designerId,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      .orderBy(desc(reviews.createdAt)),
    db
      .select({
        id: portfolioItems.id,
        designerId: portfolioItems.designerId,
        title: portfolioItems.title,
        category: portfolioItems.category,
        imageUrl: portfolioItems.imageUrl,
        completionYear: portfolioItems.completionYear,
        isCover: portfolioItems.isCover,
        createdAt: portfolioItems.createdAt,
      })
      .from(portfolioItems)
      .orderBy(desc(portfolioItems.createdAt)),
  ])

  return {
    users: userRows,
    designerProfiles: profileRows,
    orders: orderRows,
    offers: offerRows,
    revisionAddons: addonRows,
    payments: paymentRows,
    ledgerEntries: ledgerRows,
    reviews: reviewRows,
    portfolioItems: portfolioRows,
  }
}

/** Pure admin dashboard aggregation logic computing overview KPIs, users, orders, escrow, and moderation feeds. */
export async function getAdminDashboardDataLogic(
  callerUser: SessionUser | null,
  deps?: AdminDashboardDeps,
): Promise<AdminDashboardData> {
  assertAdminCaller(callerUser)

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return adminDashboardDataSchema.parse({
      overview: {
        totalUsers: 0,
        clientCount: 0,
        designerCount: 0,
        adminCount: 0,
        unassignedCount: 0,
        totalOrders: 0,
        activeOrdersCount: 0,
        completedOrdersCount: 0,
        closedOrdersCount: 0,
        totalEscrowReceived: 0,
        inEscrowBalance: 0,
        totalEscrowReleased: 0,
        paidRevisionAddonsCount: 0,
        paidRevisionAddonsTotal: 0,
        totalPortfolioItems: 0,
        totalReviews: 0,
        averageRating: null,
      },
      users: [],
      orders: [],
      payments: [],
      reviews: [],
      portfolioItems: [],
    })
  }

  const now = (deps?.now ?? (() => new Date()))()
  const loadSnapshot = deps?.loadSnapshot ?? loadAdminSnapshotFromDb
  const snapshot = await loadSnapshot()

  const userById = new Map(snapshot.users.map((u) => [u.id, u]))
  const profileByUserId = new Map(
    snapshot.designerProfiles.map((p) => [p.userId, p]),
  )
  const profileById = new Map(snapshot.designerProfiles.map((p) => [p.id, p]))
  const offerById = new Map(snapshot.offers.map((o) => [o.id, o]))
  const orderById = new Map(snapshot.orders.map((o) => [o.id, o]))

  const portfolioCountByProfileId = new Map<string, number>()
  for (const item of snapshot.portfolioItems) {
    portfolioCountByProfileId.set(
      item.designerId,
      (portfolioCountByProfileId.get(item.designerId) ?? 0) + 1,
    )
  }

  const clientOrderCountByUserId = new Map<string, number>()
  const designerOrderCountByUserId = new Map<string, number>()
  for (const ord of snapshot.orders) {
    clientOrderCountByUserId.set(
      ord.clientId,
      (clientOrderCountByUserId.get(ord.clientId) ?? 0) + 1,
    )
    designerOrderCountByUserId.set(
      ord.designerId,
      (designerOrderCountByUserId.get(ord.designerId) ?? 0) + 1,
    )
  }

  const paidAddonTotalByOrderId = new Map<string, number>()
  let paidRevisionAddonsCount = 0
  let paidRevisionAddonsTotal = 0
  for (const addon of snapshot.revisionAddons) {
    if (addon.status === 'paid') {
      paidRevisionAddonsCount += 1
      paidRevisionAddonsTotal += addon.price
      paidAddonTotalByOrderId.set(
        addon.orderId,
        (paidAddonTotalByOrderId.get(addon.orderId) ?? 0) + addon.price,
      )
    }
  }

  const latestPaymentByOrderId = new Map<
    string,
    (typeof snapshot.payments)[number]
  >()
  for (const pay of snapshot.payments) {
    if (!latestPaymentByOrderId.has(pay.orderId)) {
      latestPaymentByOrderId.set(pay.orderId, pay)
    }
  }

  let clientCount = 0
  let designerCount = 0
  let adminCount = 0
  let unassignedCount = 0

  const mappedUsers = snapshot.users.map((u) => {
    const role = parseUserRoleOrNull(u.role)
    if (role === 'client') clientCount += 1
    else if (role === 'designer') designerCount += 1
    else if (role === 'admin') adminCount += 1
    else unassignedCount += 1

    const prof = profileByUserId.get(u.id)
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      image: u.image,
      role,
      createdAt: toIsoRequired(u.createdAt),
      designerProfileId: prof?.id ?? null,
      designerCity: prof?.city ?? null,
      portfolioCount: prof ? (portfolioCountByProfileId.get(prof.id) ?? 0) : 0,
      ordersAsClientCount: clientOrderCountByUserId.get(u.id) ?? 0,
      ordersAsDesignerCount: designerOrderCountByUserId.get(u.id) ?? 0,
    }
  })

  let activeOrdersCount = 0
  let completedOrdersCount = 0
  let closedOrdersCount = 0

  const mappedOrders = snapshot.orders.map((ord) => {
    const activeOffer = ord.activeOfferId
      ? (offerById.get(ord.activeOfferId) ?? null)
      : null
    const effectiveStatus = resolveEffectiveOrderStatus({
      status: ord.status,
      createdAt: ord.createdAt,
      activeOfferExpiresAt: activeOffer?.expiresAt ?? null,
      paymentExpiresAt: ord.paymentExpiresAt,
      paymentUpdatedAt:
        ord.status === 'awaiting_payment' ? ord.updatedAt : null,
      now,
    })

    if (effectiveStatus === 'completed') {
      completedOrdersCount += 1
    } else if (CLOSED_ORDER_STATUSES.has(effectiveStatus)) {
      closedOrdersCount += 1
    } else {
      activeOrdersCount += 1
    }

    const latestPay = latestPaymentByOrderId.get(ord.id)

    return {
      id: ord.id,
      roomCategory: parseRoomCategory(ord.roomCategory),
      status: ord.status,
      effectiveStatus,
      clientName: userById.get(ord.clientId)?.name ?? 'Klien',
      designerName: userById.get(ord.designerId)?.name ?? 'Desainer',
      offerPrice: activeOffer?.price ?? null,
      paidRevisionAddonsTotal: paidAddonTotalByOrderId.get(ord.id) ?? 0,
      revisionsUsed: ord.revisionsUsed,
      maxRevisions: activeOffer?.maxRevisions ?? null,
      extraRevisionsGranted: ord.extraRevisionsGranted,
      latestPaymentStatus: latestPay?.status ?? null,
      latestInvoiceNumber: latestPay?.invoiceNumber ?? null,
      createdAt: toIsoRequired(ord.createdAt),
      updatedAt: toIsoRequired(ord.updatedAt),
    }
  })

  const ledgerSummary = computeDesignerLedgerSummary(snapshot.ledgerEntries)
  const totalEscrowReceived = snapshot.ledgerEntries
    .filter((entry) => entry.entryType === 'payment_received')
    .reduce((sum, entry) => sum + Math.max(0, Math.trunc(entry.amount)), 0)

  const mappedPayments = snapshot.payments.map((pay) => {
    const ord = orderById.get(pay.orderId)
    return {
      id: pay.id,
      orderId: pay.orderId,
      invoiceNumber: pay.invoiceNumber,
      kind: pay.revisionAddonId
        ? ('revision_addon' as const)
        : ('order' as const),
      amount: pay.amount,
      status: pay.status,
      paymentMethod: pay.paymentMethod,
      clientName: ord ? (userById.get(ord.clientId)?.name ?? 'Klien') : 'Klien',
      designerName: ord
        ? (userById.get(ord.designerId)?.name ?? 'Desainer')
        : 'Desainer',
      paidAt: toIsoNullable(pay.paidAt),
      createdAt: toIsoRequired(pay.createdAt),
    }
  })

  const mappedReviews = snapshot.reviews.map((rev) => {
    const ord = orderById.get(rev.orderId)
    return {
      id: rev.id,
      orderId: rev.orderId,
      rating: rev.rating,
      comment: rev.comment,
      clientName: userById.get(rev.clientId)?.name ?? 'Klien',
      designerName: userById.get(rev.designerId)?.name ?? 'Desainer',
      roomCategory: parseRoomCategory(ord?.roomCategory ?? 'bedroom'),
      createdAt: toIsoRequired(rev.createdAt),
    }
  })

  const averageRating =
    snapshot.reviews.length > 0
      ? Number(
          (
            snapshot.reviews.reduce((sum, r) => sum + r.rating, 0) /
            snapshot.reviews.length
          ).toFixed(2),
        )
      : null

  const mappedPortfolioItems = snapshot.portfolioItems.map((item) => {
    const prof = profileById.get(item.designerId)
    const owner = prof ? userById.get(prof.userId) : null
    return {
      id: item.id,
      title: item.title,
      category: parseRoomCategory(item.category),
      imageUrl: item.imageUrl,
      completionYear: item.completionYear,
      isCover: item.isCover,
      designerProfileId: item.designerId,
      designerName: owner?.name ?? 'Desainer',
      createdAt: toIsoRequired(item.createdAt),
    }
  })

  return adminDashboardDataSchema.parse({
    overview: {
      totalUsers: mappedUsers.length,
      clientCount,
      designerCount,
      adminCount,
      unassignedCount,
      totalOrders: mappedOrders.length,
      activeOrdersCount,
      completedOrdersCount,
      closedOrdersCount,
      totalEscrowReceived,
      inEscrowBalance: ledgerSummary.inEscrowBalance,
      totalEscrowReleased: ledgerSummary.availableBalance,
      paidRevisionAddonsCount,
      paidRevisionAddonsTotal,
      totalPortfolioItems: mappedPortfolioItems.length,
      totalReviews: mappedReviews.length,
      averageRating,
    },
    users: mappedUsers,
    orders: mappedOrders,
    payments: mappedPayments,
    reviews: mappedReviews,
    portfolioItems: mappedPortfolioItems,
  })
}

export async function getAdminDashboardData(
  headers: Headers,
): Promise<AdminDashboardData> {
  const admin = await requireAuthenticatedUser(headers, {
    allowedRoles: ['admin'],
  })
  return getAdminDashboardDataLogic(admin)
}

async function runDrizzleAdminTransaction<T>(
  cb: (tx: AdminMutationTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (drizzleTx) => {
    const adapter: AdminMutationTx = {
      findUserById: async (userId) => {
        const rows = await drizzleTx
          .select({ id: user.id, role: user.role })
          .from(user)
          .where(eq(user.id, userId))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      updateUserRole: async (userId, role, now) => {
        const rows = await drizzleTx
          .update(user)
          .set({ role, updatedAt: now })
          .where(eq(user.id, userId))
          .returning({ id: user.id })
        return rows.length > 0
      },
      ensureDesignerProfile: async (userId, now) => {
        await drizzleTx
          .insert(designerProfiles)
          .values({
            userId,
            lastSeenAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: designerProfiles.userId })
      },
      deleteReviewById: async (reviewId) => {
        const rows = await drizzleTx
          .delete(reviews)
          .where(eq(reviews.id, reviewId))
          .returning({ id: reviews.id })
        return rows.length > 0
      },
      findPortfolioItemById: async (portfolioItemId) => {
        const rows = await drizzleTx
          .select({
            id: portfolioItems.id,
            designerId: portfolioItems.designerId,
            isCover: portfolioItems.isCover,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      deletePortfolioItemById: async (portfolioItemId) => {
        const rows = await drizzleTx
          .delete(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .returning({ id: portfolioItems.id })
        return rows.length > 0
      },
      promoteNextPortfolioCover: async (designerId) => {
        const remaining = await drizzleTx
          .select({ id: portfolioItems.id })
          .from(portfolioItems)
          .where(eq(portfolioItems.designerId, designerId))
          .orderBy(asc(portfolioItems.sortOrder), desc(portfolioItems.createdAt))
          .limit(1)
        const next = remaining.at(0)
        if (!next) {
          return null
        }
        await drizzleTx
          .update(portfolioItems)
          .set({ isCover: true })
          .where(eq(portfolioItems.id, next.id))
        return next.id
      },
    }
    return cb(adapter)
  })
}

function assertAdminDbReady(deps?: AdminMutationDeps): void {
  const configured = (deps?.isDbConfigured ?? defaultIsDbConfigured)()
  if (!configured) {
    throw new AdminError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi.',
      503,
    )
  }
}

/** Updates a user's platform role atomically, preventing admin self-demotion and initializing designer profiles. */
export async function updateUserRoleByAdminLogic(
  callerUser: SessionUser | null,
  rawInput: AdminUpdateUserRoleInput,
  deps?: AdminMutationDeps,
): Promise<{ userId: string; role: UserRole }> {
  const admin = assertAdminCaller(callerUser)
  const parsed = adminUpdateUserRoleInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AdminError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Parameter perubahan peran tidak valid.',
      400,
    )
  }

  if (admin.id === parsed.data.userId && parsed.data.role !== 'admin') {
    throw new AdminError(
      'CONFLICT',
      'Admin tidak dapat menurunkan peran akunnya sendiri.',
      409,
    )
  }

  assertAdminDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleAdminTransaction

  return runTx(async (tx) => {
    const existing = await tx.findUserById(parsed.data.userId)
    if (!existing) {
      throw new AdminError('NOT_FOUND', 'Pengguna tidak ditemukan.', 404)
    }

    const updated = await tx.updateUserRole(
      parsed.data.userId,
      parsed.data.role,
      now,
    )
    if (!updated) {
      throw new AdminError(
        'SERVICE_UNAVAILABLE',
        'Gagal memperbarui peran pengguna.',
        500,
      )
    }

    if (parsed.data.role === 'designer') {
      await tx.ensureDesignerProfile(parsed.data.userId, now)
    }

    return { userId: parsed.data.userId, role: parsed.data.role }
  })
}

/** Removes an inappropriate or spam review from the platform. */
export async function deleteReviewByAdminLogic(
  callerUser: SessionUser | null,
  rawInput: AdminDeleteReviewInput,
  deps?: AdminMutationDeps,
): Promise<{ reviewId: string }> {
  assertAdminCaller(callerUser)
  const parsed = adminDeleteReviewInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AdminError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'ID ulasan tidak valid.',
      400,
    )
  }

  assertAdminDbReady(deps)
  const runTx = deps?.runInTransaction ?? runDrizzleAdminTransaction

  return runTx(async (tx) => {
    const deleted = await tx.deleteReviewById(parsed.data.reviewId)
    if (!deleted) {
      throw new AdminError('NOT_FOUND', 'Ulasan tidak ditemukan.', 404)
    }
    return { reviewId: parsed.data.reviewId }
  })
}

/** Removes a moderated portfolio work and promotes the next remaining work as cover when needed. */
export async function deletePortfolioItemByAdminLogic(
  callerUser: SessionUser | null,
  rawInput: AdminDeletePortfolioItemInput,
  deps?: AdminMutationDeps,
): Promise<{ portfolioItemId: string; promotedCoverId: string | null }> {
  assertAdminCaller(callerUser)
  const parsed = adminDeletePortfolioItemInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AdminError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'ID karya portofolio tidak valid.',
      400,
    )
  }

  assertAdminDbReady(deps)
  const runTx = deps?.runInTransaction ?? runDrizzleAdminTransaction

  return runTx(async (tx) => {
    const target = await tx.findPortfolioItemById(parsed.data.portfolioItemId)
    if (!target) {
      throw new AdminError(
        'NOT_FOUND',
        'Karya portofolio tidak ditemukan.',
        404,
      )
    }

    const deleted = await tx.deletePortfolioItemById(target.id)
    if (!deleted) {
      throw new AdminError(
        'NOT_FOUND',
        'Karya portofolio tidak ditemukan.',
        404,
      )
    }

    const promotedCoverId = target.isCover
      ? await tx.promoteNextPortfolioCover(target.designerId)
      : null

    return {
      portfolioItemId: target.id,
      promotedCoverId,
    }
  })
}

export async function updateUserRoleByAdmin(
  headers: Headers,
  input: AdminUpdateUserRoleInput,
): Promise<{ userId: string; role: UserRole }> {
  const admin = await requireAuthenticatedUser(headers, {
    allowedRoles: ['admin'],
  })
  return updateUserRoleByAdminLogic(admin, input)
}

export async function deleteReviewByAdmin(
  headers: Headers,
  input: AdminDeleteReviewInput,
): Promise<{ reviewId: string }> {
  const admin = await requireAuthenticatedUser(headers, {
    allowedRoles: ['admin'],
  })
  return deleteReviewByAdminLogic(admin, input)
}

export async function deletePortfolioItemByAdmin(
  headers: Headers,
  input: AdminDeletePortfolioItemInput,
): Promise<{ portfolioItemId: string; promotedCoverId: string | null }> {
  const admin = await requireAuthenticatedUser(headers, {
    allowedRoles: ['admin'],
  })
  return deletePortfolioItemByAdminLogic(admin, input)
}
