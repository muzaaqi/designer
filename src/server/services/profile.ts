import { and, asc, count, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  briefs,
  designerProfiles,
  favorites,
  orders,
  portfolioItems,
  reviews,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import {
  getSessionUser,
  requireAuthenticatedUser,
} from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import { sessionUserSchema } from '@/lib/schema/auth.ts'
import {
  designerProfileInputSchema,
  favoriteToggleSchema,
  roomCategorySchema,
} from '@/lib/schema/domain.ts'
import {
  clientProfileUpdateInputSchema,
  myClientProfileDataSchema,
  myDesignerProfileDataSchema,
  portfolioItemIdSchema,
  portfolioWorkCreateSchema,
  portfolioWorkUpdateSchema,
  publicDesignerIdSchema,
  publicDesignerProfileDataSchema,
} from '@/lib/schema/profile.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import type {
  DesignerProfileInput,
  RoomCategory,
} from '@/lib/schema/domain.ts'
import type {
  ClientProfileUpdateInput,
  DesignerProfileSummary,
  MyProfileData,
  PortfolioWorkCreateInput,
  PortfolioWorkItem,
  PortfolioWorkUpdateInput,
  PublicDesignerProfileData,
  VerifiedReviewItem,
} from '@/lib/schema/profile.ts'

export type ProfileErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'

/** Domain error raised by profile, portfolio, and bookmark authorization/validation rules. */
export class ProfileError extends Error {
  readonly code: ProfileErrorCode
  readonly statusCode: number

  constructor(code: ProfileErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'ProfileError'
    this.code = code
    this.statusCode = statusCode
  }
}

export const MAX_PORTFOLIO_WORKS_PER_DESIGNER = 24

function computeReviewStats(reviewList: readonly VerifiedReviewItem[]): {
  averageRating: number | null
  reviewCount: number
} {
  const reviewCount = reviewList.length
  if (reviewCount === 0) {
    return { averageRating: null, reviewCount: 0 }
  }
  const sum = reviewList.reduce((acc, item) => acc + item.rating, 0)
  return {
    averageRating: Number((sum / reviewCount).toFixed(1)),
    reviewCount,
  }
}

function parseRoomTypes(raw: readonly string[]): RoomCategory[] {
  const result: RoomCategory[] = []
  for (const entry of raw) {
    const parsed = roomCategorySchema.safeParse(entry)
    if (parsed.success) {
      result.push(parsed.data)
    }
  }
  return result
}

function serializeDesignerProfileRow(row: {
  id: string
  userId: string
  name: string
  avatarUrl: string | null
  bio: string | null
  city: string | null
  startingPrice: number | null
  styles: string[]
  roomTypes: readonly string[]
  lastSeenAt: Date | null
}): DesignerProfileSummary {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    avatarUrl: row.avatarUrl,
    bio: row.bio,
    city: row.city,
    startingPrice: row.startingPrice,
    styles: row.styles,
    roomTypes: parseRoomTypes(row.roomTypes),
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
  }
}

function serializePortfolioRow(row: {
  id: string
  designerId: string
  title: string
  description: string | null
  imageUrl: string
  category: PortfolioWorkItem['category']
  completionYear: number | null
  isCover: boolean
  sortOrder: number
  createdAt: Date
}): PortfolioWorkItem {
  return {
    id: row.id,
    designerId: row.designerId,
    title: row.title,
    description: row.description,
    imageUrl: row.imageUrl,
    category: row.category,
    completionYear: row.completionYear,
    isCover: row.isCover,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  }
}

async function ensureDesignerProfileInDb(
  sessionUser: SessionUser,
): Promise<DesignerProfileSummary> {
  const now = new Date()
  await db
    .insert(designerProfiles)
    .values({
      userId: sessionUser.id,
      lastSeenAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: designerProfiles.userId })

  const rows = await db
    .select({
      id: designerProfiles.id,
      userId: designerProfiles.userId,
      name: user.name,
      avatarUrl: user.image,
      bio: designerProfiles.bio,
      city: designerProfiles.city,
      startingPrice: designerProfiles.startingPrice,
      styles: designerProfiles.styles,
      roomTypes: designerProfiles.roomTypes,
      lastSeenAt: designerProfiles.lastSeenAt,
    })
    .from(designerProfiles)
    .innerJoin(user, eq(designerProfiles.userId, user.id))
    .where(eq(designerProfiles.userId, sessionUser.id))
    .limit(1)

  if (rows.length === 0) {
    throw new ProfileError(
      'NOT_FOUND',
      'Profil desainer tidak ditemukan.',
      404,
    )
  }

  return serializeDesignerProfileRow(rows[0])
}

async function queryPortfolioByDesignerProfileId(
  designerProfileId: string,
): Promise<PortfolioWorkItem[]> {
  const rows = await db
    .select()
    .from(portfolioItems)
    .where(eq(portfolioItems.designerId, designerProfileId))
    .orderBy(
      desc(portfolioItems.isCover),
      asc(portfolioItems.sortOrder),
      desc(portfolioItems.createdAt),
    )

  return rows.map(serializePortfolioRow)
}

async function queryReviewsByDesignerUserId(
  designerUserId: string,
): Promise<VerifiedReviewItem[]> {
  const rows = await db
    .select({
      id: reviews.id,
      orderId: reviews.orderId,
      clientName: user.name,
      clientAvatarUrl: user.image,
      roomCategory: briefs.roomCategory,
      rating: reviews.rating,
      comment: reviews.comment,
      createdAt: reviews.createdAt,
    })
    .from(reviews)
    .innerJoin(user, eq(reviews.clientId, user.id))
    .innerJoin(orders, eq(reviews.orderId, orders.id))
    .innerJoin(briefs, eq(orders.briefId, briefs.id))
    .where(eq(reviews.designerId, designerUserId))
    .orderBy(desc(reviews.createdAt))

  return rows.map((row) => {
    const parsedRoom = roomCategorySchema.safeParse(row.roomCategory)
    return {
      id: row.id,
      orderId: row.orderId,
      clientName: row.clientName,
      clientAvatarUrl: row.clientAvatarUrl,
      roomCategory: parsedRoom.success ? parsedRoom.data : null,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt.toISOString(),
    }
  })
}

export interface MyProfileDependencies {
  countClientFavorites: (userId: string) => Promise<number>
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  findPortfolioByDesignerId: (
    designerProfileId: string,
  ) => Promise<PortfolioWorkItem[]>
  findReviewsByDesignerUserId: (
    designerUserId: string,
  ) => Promise<VerifiedReviewItem[]>
}

/** Loads authenticated user's unified `/profile` data according to role (`client` vs `designer`). */
export async function getMyProfileLogic(
  sessionUser: SessionUser,
  deps: MyProfileDependencies,
): Promise<MyProfileData> {
  if (sessionUser.role === 'client') {
    const favoritesCount = await deps.countClientFavorites(sessionUser.id)
    return myClientProfileDataSchema.parse({
      role: 'client',
      user: sessionUser,
      favoritesCount,
    })
  }

  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Pilih peran akun terlebih dahulu sebelum membuka profil.',
      403,
    )
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const [works, verifiedReviews] = await Promise.all([
    deps.findPortfolioByDesignerId(profile.id),
    deps.findReviewsByDesignerUserId(profile.userId),
  ])
  const stats = computeReviewStats(verifiedReviews)

  return myDesignerProfileDataSchema.parse({
    role: 'designer',
    user: sessionUser,
    profile,
    portfolioItems: works,
    reviews: verifiedReviews,
    averageRating: stats.averageRating,
    reviewCount: stats.reviewCount,
  })
}

export async function getMyProfile(headers: Headers): Promise<MyProfileData> {
  const sessionUser = await requireAuthenticatedUser(headers)
  return getMyProfileLogic(sessionUser, {
    countClientFavorites: async (userId) => {
      const rows = await db
        .select({ total: count() })
        .from(favorites)
        .where(eq(favorites.userId, userId))
      return rows.length > 0 ? Number(rows[0].total) : 0
    },
    ensureDesignerProfile: ensureDesignerProfileInDb,
    findPortfolioByDesignerId: queryPortfolioByDesignerProfileId,
    findReviewsByDesignerUserId: queryReviewsByDesignerUserId,
  })
}

export interface UpdateDesignerProfileDependencies {
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  saveProfile: (
    designerProfileId: string,
    input: DesignerProfileInput,
    now: Date,
  ) => Promise<DesignerProfileSummary>
  now?: () => Date
}

/** Updates studio settings (`bio`, `city`, `startingPrice`, `styles`, `roomTypes`) for the active designer. */
export async function updateDesignerProfileLogic(
  sessionUser: SessionUser,
  input: DesignerProfileInput,
  deps: UpdateDesignerProfileDependencies,
): Promise<DesignerProfileSummary> {
  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat mengubah profil studio.',
      403,
    )
  }

  const parsed = designerProfileInputSchema.safeParse(input)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new ProfileError(
      'VALIDATION_ERROR',
      firstIssue || 'Data profil desainer tidak valid.',
      400,
    )
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const now = (deps.now ?? (() => new Date()))()
  return deps.saveProfile(profile.id, parsed.data, now)
}

export async function updateDesignerProfile(
  headers: Headers,
  input: DesignerProfileInput,
): Promise<DesignerProfileSummary> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })

  return updateDesignerProfileLogic(sessionUser, input, {
    ensureDesignerProfile: ensureDesignerProfileInDb,
    saveProfile: async (profileId, data, now) => {
      await db
        .update(designerProfiles)
        .set({
          bio: data.bio ?? null,
          city: data.city ?? null,
          startingPrice: data.startingPrice ?? null,
          styles: data.styles,
          roomTypes: data.roomTypes,
          updatedAt: now,
        })
        .where(eq(designerProfiles.id, profileId))

      return ensureDesignerProfileInDb(sessionUser)
    },
  })
}

export interface UpdateClientProfileDependencies {
  saveClientIdentity: (
    userId: string,
    input: ClientProfileUpdateInput,
    now: Date,
  ) => Promise<SessionUser | null>
  now?: () => Date
}

/** Updates display `name` and public `image` URL for the authenticated Client user. */
export async function updateClientProfileLogic(
  sessionUser: SessionUser,
  rawInput: unknown,
  deps: UpdateClientProfileDependencies,
): Promise<SessionUser> {
  if (sessionUser.role !== 'client') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun client yang dapat mengubah profil client.',
      403,
    )
  }

  const parsed = clientProfileUpdateInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new ProfileError(
      'VALIDATION_ERROR',
      firstIssue || 'Data pembaruan profil client tidak valid.',
      400,
    )
  }

  const now = (deps.now ?? (() => new Date()))()
  const updated = await deps.saveClientIdentity(
    sessionUser.id,
    parsed.data,
    now,
  )
  if (!updated) {
    throw new ProfileError(
      'NOT_FOUND',
      'Akun pengguna tidak ditemukan saat menyimpan profil.',
      404,
    )
  }

  return sessionUserSchema.parse(updated)
}

export async function updateClientProfile(
  headers: Headers,
  input: ClientProfileUpdateInput,
): Promise<SessionUser> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })

  return updateClientProfileLogic(sessionUser, input, {
    saveClientIdentity: async (userId, data, now) => {
      const rows = await db
        .update(user)
        .set({
          name: data.name,
          image: data.image,
          updatedAt: now,
        })
        .where(eq(user.id, userId))
        .returning({
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: user.role,
        })

      if (rows.length === 0) {
        return null
      }

      return sessionUserSchema.parse({
        id: rows[0].id,
        name: rows[0].name,
        email: rows[0].email,
        image: rows[0].image,
        role: rows[0].role,
      })
    },
  })
}

export interface CreatePortfolioItemDependencies {
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  listPortfolioForDesigner: (
    designerProfileId: string,
  ) => Promise<Array<{ id: string; sortOrder: number; isCover: boolean }>>
  clearCoverForDesigner: (designerProfileId: string) => Promise<void>
  insertPortfolioItem: (values: {
    designerId: string
    title: string
    description: string | null
    imageUrl: string
    category: PortfolioWorkItem['category']
    completionYear: number | null
    isCover: boolean
    sortOrder: number
  }) => Promise<PortfolioWorkItem>
}

/** Adds a portfolio work inside Designer Profile, enforcing max count & single-cover invariants. */
export async function createPortfolioItemLogic(
  sessionUser: SessionUser,
  input: PortfolioWorkCreateInput,
  deps: CreatePortfolioItemDependencies,
): Promise<PortfolioWorkItem> {
  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat menambah karya portofolio.',
      403,
    )
  }

  const parsed = portfolioWorkCreateSchema.safeParse(input)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new ProfileError(
      'VALIDATION_ERROR',
      firstIssue || 'Data karya portofolio tidak valid.',
      400,
    )
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const existing = await deps.listPortfolioForDesigner(profile.id)

  if (existing.length >= MAX_PORTFOLIO_WORKS_PER_DESIGNER) {
    throw new ProfileError(
      'VALIDATION_ERROR',
      `Maksimal ${MAX_PORTFOLIO_WORKS_PER_DESIGNER} karya portofolio per profil.`,
      400,
    )
  }

  const shouldBeCover = existing.length === 0 ? true : parsed.data.isCover
  if (shouldBeCover) {
    await deps.clearCoverForDesigner(profile.id)
  }

  const nextSortOrder =
    existing.length === 0
      ? 0
      : Math.max(...existing.map((item) => item.sortOrder)) + 1

  return deps.insertPortfolioItem({
    designerId: profile.id,
    title: parsed.data.title,
    description: parsed.data.description ?? null,
    imageUrl: parsed.data.imageUrl,
    category: parsed.data.category,
    completionYear: parsed.data.completionYear ?? null,
    isCover: shouldBeCover,
    sortOrder:
      parsed.data.sortOrder > 0 ? parsed.data.sortOrder : nextSortOrder,
  })
}

async function lockDesignerProfileInTx(
  tx: Pick<typeof db, 'select'>,
  profileId: string,
): Promise<void> {
  await tx
    .select({ id: designerProfiles.id })
    .from(designerProfiles)
    .where(eq(designerProfiles.id, profileId))
    .for('update')
}

export async function createPortfolioItem(
  headers: Headers,
  input: PortfolioWorkCreateInput,
): Promise<PortfolioWorkItem> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  const profile = await ensureDesignerProfileInDb(sessionUser)

  return db.transaction(async (tx) => {
    await lockDesignerProfileInTx(tx, profile.id)
    return createPortfolioItemLogic(sessionUser, input, {
      ensureDesignerProfile: async () => profile,
      listPortfolioForDesigner: async (designerProfileId) =>
        tx
          .select({
            id: portfolioItems.id,
            sortOrder: portfolioItems.sortOrder,
            isCover: portfolioItems.isCover,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.designerId, designerProfileId)),
      clearCoverForDesigner: async (designerProfileId) => {
        await tx
          .update(portfolioItems)
          .set({ isCover: false })
          .where(eq(portfolioItems.designerId, designerProfileId))
      },
      insertPortfolioItem: async (values) => {
        const rows = await tx
          .insert(portfolioItems)
          .values(values)
          .returning()
        return serializePortfolioRow(rows[0])
      },
    })
  })
}

export interface PortfolioOwnershipRecord {
  id: string
  designerId: string
  isCover: boolean
}

export interface UpdatePortfolioItemDependencies {
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  findPortfolioItemById: (
    portfolioItemId: string,
  ) => Promise<PortfolioOwnershipRecord | null>
  clearCoverForDesigner: (designerProfileId: string) => Promise<void>
  updatePortfolioById: (
    portfolioItemId: string,
    values: {
      title: string
      description: string | null
      imageUrl: string
      category: PortfolioWorkItem['category']
      completionYear: number | null
      isCover: boolean
      sortOrder: number
    },
  ) => Promise<PortfolioWorkItem>
}

/** Updates a portfolio item after verifying designer ownership (`IDOR` check). */
export async function updatePortfolioItemLogic(
  sessionUser: SessionUser,
  input: PortfolioWorkUpdateInput,
  deps: UpdatePortfolioItemDependencies,
): Promise<PortfolioWorkItem> {
  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat mengubah karya portofolio.',
      403,
    )
  }

  const parsed = portfolioWorkUpdateSchema.safeParse(input)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new ProfileError(
      'VALIDATION_ERROR',
      firstIssue || 'Data pembaruan karya tidak valid.',
      400,
    )
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const existing = await deps.findPortfolioItemById(parsed.data.portfolioItemId)
  if (!existing) {
    throw new ProfileError('NOT_FOUND', 'Karya portofolio tidak ditemukan.', 404)
  }
  if (existing.designerId !== profile.id) {
    throw new ProfileError(
      'FORBIDDEN',
      'Kamu tidak memiliki izin mengubah karya milik desainer lain.',
      403,
    )
  }

  const nextIsCover = existing.isCover ? true : parsed.data.isCover
  if (nextIsCover && !existing.isCover) {
    await deps.clearCoverForDesigner(profile.id)
  }

  return deps.updatePortfolioById(existing.id, {
    title: parsed.data.title,
    description: parsed.data.description ?? null,
    imageUrl: parsed.data.imageUrl,
    category: parsed.data.category,
    completionYear: parsed.data.completionYear ?? null,
    isCover: nextIsCover,
    sortOrder: parsed.data.sortOrder,
  })
}

export async function updatePortfolioItem(
  headers: Headers,
  input: PortfolioWorkUpdateInput,
): Promise<PortfolioWorkItem> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  const profile = await ensureDesignerProfileInDb(sessionUser)

  return db.transaction(async (tx) => {
    await lockDesignerProfileInTx(tx, profile.id)
    return updatePortfolioItemLogic(sessionUser, input, {
      ensureDesignerProfile: async () => profile,
      findPortfolioItemById: async (portfolioItemId) => {
        const rows = await tx
          .select({
            id: portfolioItems.id,
            designerId: portfolioItems.designerId,
            isCover: portfolioItems.isCover,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .limit(1)
        return rows.length > 0 ? rows[0] : null
      },
      clearCoverForDesigner: async (designerProfileId) => {
        await tx
          .update(portfolioItems)
          .set({ isCover: false })
          .where(eq(portfolioItems.designerId, designerProfileId))
      },
      updatePortfolioById: async (portfolioItemId, values) => {
        const rows = await tx
          .update(portfolioItems)
          .set(values)
          .where(eq(portfolioItems.id, portfolioItemId))
          .returning()
        return serializePortfolioRow(rows[0])
      },
    })
  })
}

export interface DeletePortfolioItemDependencies {
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  findPortfolioItemById: (
    portfolioItemId: string,
  ) => Promise<PortfolioOwnershipRecord | null>
  deletePortfolioById: (portfolioItemId: string) => Promise<void>
  findNextPortfolioItem: (
    designerProfileId: string,
  ) => Promise<{ id: string; designerId: string } | null>
  markPortfolioAsCover: (portfolioItemId: string) => Promise<void>
}

/** Deletes a designer's portfolio work and automatically promotes the next item if the deleted work was cover. */
export async function deletePortfolioItemLogic(
  sessionUser: SessionUser,
  input: { portfolioItemId: string },
  deps: DeletePortfolioItemDependencies,
): Promise<{ deletedId: string; promotedCoverId: string | null }> {
  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat menghapus karya portofolio.',
      403,
    )
  }

  const parsed = portfolioItemIdSchema.safeParse(input)
  if (!parsed.success) {
    throw new ProfileError('VALIDATION_ERROR', 'ID karya tidak valid.', 400)
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const existing = await deps.findPortfolioItemById(parsed.data.portfolioItemId)
  if (!existing) {
    throw new ProfileError('NOT_FOUND', 'Karya portofolio tidak ditemukan.', 404)
  }
  if (existing.designerId !== profile.id) {
    throw new ProfileError(
      'FORBIDDEN',
      'Kamu tidak memiliki izin menghapus karya milik desainer lain.',
      403,
    )
  }

  await deps.deletePortfolioById(existing.id)

  let promotedCoverId: string | null = null
  if (existing.isCover) {
    const nextWork = await deps.findNextPortfolioItem(profile.id)
    if (nextWork) {
      await deps.markPortfolioAsCover(nextWork.id)
      promotedCoverId = nextWork.id
    }
  }

  return { deletedId: existing.id, promotedCoverId }
}

export async function deletePortfolioItem(
  headers: Headers,
  input: { portfolioItemId: string },
): Promise<{ deletedId: string; promotedCoverId: string | null }> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  const profile = await ensureDesignerProfileInDb(sessionUser)

  return db.transaction(async (tx) => {
    await lockDesignerProfileInTx(tx, profile.id)
    return deletePortfolioItemLogic(sessionUser, input, {
      ensureDesignerProfile: async () => profile,
      findPortfolioItemById: async (portfolioItemId) => {
        const rows = await tx
          .select({
            id: portfolioItems.id,
            designerId: portfolioItems.designerId,
            isCover: portfolioItems.isCover,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .limit(1)
        return rows.length > 0 ? rows[0] : null
      },
      deletePortfolioById: async (portfolioItemId) => {
        await tx
          .delete(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
      },
      findNextPortfolioItem: async (designerProfileId) => {
        const rows = await tx
          .select({
            id: portfolioItems.id,
            designerId: portfolioItems.designerId,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.designerId, designerProfileId))
          .orderBy(asc(portfolioItems.sortOrder), asc(portfolioItems.createdAt))
          .limit(1)
        return rows.length > 0 ? rows[0] : null
      },
      markPortfolioAsCover: async (portfolioItemId) => {
        await tx
          .update(portfolioItems)
          .set({ isCover: true })
          .where(eq(portfolioItems.id, portfolioItemId))
      },
    })
  })
}

export interface SetCoverPortfolioItemDependencies {
  ensureDesignerProfile: (
    user: SessionUser,
  ) => Promise<DesignerProfileSummary>
  findPortfolioItemById: (
    portfolioItemId: string,
  ) => Promise<PortfolioOwnershipRecord | null>
  clearCoverForDesigner: (designerProfileId: string) => Promise<void>
  markPortfolioAsCover: (portfolioItemId: string) => Promise<void>
}

/** Switches the active cover image atomically for the authenticated designer's portfolio. */
export async function setCoverPortfolioItemLogic(
  sessionUser: SessionUser,
  input: { portfolioItemId: string },
  deps: SetCoverPortfolioItemDependencies,
): Promise<{ coverId: string }> {
  if (sessionUser.role !== 'designer') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat mengatur cover portofolio.',
      403,
    )
  }

  const parsed = portfolioItemIdSchema.safeParse(input)
  if (!parsed.success) {
    throw new ProfileError('VALIDATION_ERROR', 'ID karya tidak valid.', 400)
  }

  const profile = await deps.ensureDesignerProfile(sessionUser)
  const existing = await deps.findPortfolioItemById(parsed.data.portfolioItemId)
  if (!existing) {
    throw new ProfileError('NOT_FOUND', 'Karya portofolio tidak ditemukan.', 404)
  }
  if (existing.designerId !== profile.id) {
    throw new ProfileError(
      'FORBIDDEN',
      'Kamu tidak memiliki izin mengubah cover milik desainer lain.',
      403,
    )
  }

  await deps.clearCoverForDesigner(profile.id)
  await deps.markPortfolioAsCover(existing.id)
  return { coverId: existing.id }
}

export async function setCoverPortfolioItem(
  headers: Headers,
  input: { portfolioItemId: string },
): Promise<{ coverId: string }> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  const profile = await ensureDesignerProfileInDb(sessionUser)

  return db.transaction(async (tx) => {
    await lockDesignerProfileInTx(tx, profile.id)
    return setCoverPortfolioItemLogic(sessionUser, input, {
      ensureDesignerProfile: async () => profile,
      findPortfolioItemById: async (portfolioItemId) => {
        const rows = await tx
          .select({
            id: portfolioItems.id,
            designerId: portfolioItems.designerId,
            isCover: portfolioItems.isCover,
          })
          .from(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .limit(1)
        return rows.length > 0 ? rows[0] : null
      },
      clearCoverForDesigner: async (designerProfileId) => {
        await tx
          .update(portfolioItems)
          .set({ isCover: false })
          .where(eq(portfolioItems.designerId, designerProfileId))
      },
      markPortfolioAsCover: async (portfolioItemId) => {
        await tx
          .update(portfolioItems)
          .set({ isCover: true })
          .where(eq(portfolioItems.id, portfolioItemId))
      },
    })
  })
}

/** Explicitly refreshes designer `lastSeenAt` heartbeat from `/profile`. */
export async function refreshDesignerPresence(
  headers: Headers,
): Promise<{ lastSeenAt: string }> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  await ensureDesignerProfileInDb(sessionUser)
  const now = new Date()

  await db
    .update(designerProfiles)
    .set({
      lastSeenAt: now,
      updatedAt: now,
    })
    .where(eq(designerProfiles.userId, sessionUser.id))

  return { lastSeenAt: now.toISOString() }
}

export interface PublicDesignerProfileDependencies {
  isDbConfigured: () => boolean
  findPublicDesigner: (
    designerProfileId: string,
  ) => Promise<DesignerProfileSummary | null>
  findPortfolioByDesignerId: (
    designerProfileId: string,
  ) => Promise<PortfolioWorkItem[]>
  findReviewsByDesignerUserId: (
    designerUserId: string,
  ) => Promise<VerifiedReviewItem[]>
  findClientFavoriteIds: (
    clientUserId: string,
    portfolioItemIds: readonly string[],
  ) => Promise<Set<string>>
}

/** Fetches public `/designers/$designerId` profile, works, real review aggregates, and Client bookmarks. */
export async function getPublicDesignerProfileLogic(
  designerId: string,
  viewerUser: SessionUser | null,
  deps: PublicDesignerProfileDependencies,
): Promise<PublicDesignerProfileData | null> {
  const parsed = publicDesignerIdSchema.safeParse({ designerId })
  if (!parsed.success || !deps.isDbConfigured()) {
    return null
  }

  const profile = await deps.findPublicDesigner(parsed.data.designerId)
  if (!profile) {
    return null
  }

  const [works, verifiedReviews] = await Promise.all([
    deps.findPortfolioByDesignerId(profile.id),
    deps.findReviewsByDesignerUserId(profile.userId),
  ])

  const favoriteIds =
    viewerUser?.role === 'client' && works.length > 0
      ? await deps.findClientFavoriteIds(
          viewerUser.id,
          works.map((work) => work.id),
        )
      : new Set<string>()

  const annotatedWorks = works.map((work) => ({
    ...work,
    isFavorited:
      viewerUser?.role === 'client' ? favoriteIds.has(work.id) : false,
  }))

  const stats = computeReviewStats(verifiedReviews)

  return publicDesignerProfileDataSchema.parse({
    profile,
    portfolioItems: annotatedWorks,
    reviews: verifiedReviews,
    averageRating: stats.averageRating,
    reviewCount: stats.reviewCount,
  })
}

export async function getPublicDesignerProfile(
  headers: Headers,
  input: { designerId: string },
): Promise<PublicDesignerProfileData | null> {
  const viewerUser = await getSessionUser(headers)

  return getPublicDesignerProfileLogic(input.designerId, viewerUser, {
    isDbConfigured: () => isDatabaseConfigured(getServerEnv().DATABASE_URL),
    findPublicDesigner: async (designerProfileId) => {
      const rows = await db
        .select({
          id: designerProfiles.id,
          userId: designerProfiles.userId,
          name: user.name,
          avatarUrl: user.image,
          bio: designerProfiles.bio,
          city: designerProfiles.city,
          startingPrice: designerProfiles.startingPrice,
          styles: designerProfiles.styles,
          roomTypes: designerProfiles.roomTypes,
          lastSeenAt: designerProfiles.lastSeenAt,
        })
        .from(designerProfiles)
        .innerJoin(user, eq(designerProfiles.userId, user.id))
        .where(
          and(
            eq(designerProfiles.id, designerProfileId),
            eq(user.role, 'designer'),
          ),
        )
        .limit(1)

      if (rows.length === 0) {
        return null
      }

      return serializeDesignerProfileRow(rows[0])
    },
    findPortfolioByDesignerId: queryPortfolioByDesignerProfileId,
    findReviewsByDesignerUserId: queryReviewsByDesignerUserId,
    findClientFavoriteIds: async (clientUserId, itemIds) => {
      const rows = await db
        .select({ portfolioItemId: favorites.portfolioItemId })
        .from(favorites)
        .where(
          and(
            eq(favorites.userId, clientUserId),
            inArray(favorites.portfolioItemId, [...itemIds]),
          ),
        )
      return new Set(rows.map((row) => row.portfolioItemId))
    },
  })
}

export interface ToggleFavoriteDependencies {
  portfolioExists: (portfolioItemId: string) => Promise<boolean>
  hasFavorite: (userId: string, portfolioItemId: string) => Promise<boolean>
  insertFavorite: (userId: string, portfolioItemId: string) => Promise<void>
  deleteFavorite: (userId: string, portfolioItemId: string) => Promise<void>
}

/** Toggles saved Favorite inspiration for authenticated Client accounts cleanly. */
export async function toggleFavoriteLogic(
  sessionUser: SessionUser,
  input: { portfolioItemId: string },
  deps: ToggleFavoriteDependencies,
): Promise<{ favorited: boolean }> {
  if (sessionUser.role !== 'client') {
    throw new ProfileError(
      'FORBIDDEN',
      'Hanya akun client yang dapat menyimpan inspirasi Favorit.',
      403,
    )
  }

  const parsed = favoriteToggleSchema.safeParse(input)
  if (!parsed.success) {
    throw new ProfileError(
      'VALIDATION_ERROR',
      'ID karya inspirasi tidak valid.',
      400,
    )
  }

  const exists = await deps.portfolioExists(parsed.data.portfolioItemId)
  if (!exists) {
    throw new ProfileError(
      'NOT_FOUND',
      'Karya inspirasi tidak ditemukan.',
      404,
    )
  }

  const alreadySaved = await deps.hasFavorite(
    sessionUser.id,
    parsed.data.portfolioItemId,
  )

  if (alreadySaved) {
    await deps.deleteFavorite(sessionUser.id, parsed.data.portfolioItemId)
    return { favorited: false }
  }

  await deps.insertFavorite(sessionUser.id, parsed.data.portfolioItemId)
  return { favorited: true }
}

export async function toggleFavorite(
  headers: Headers,
  input: { portfolioItemId: string },
): Promise<{ favorited: boolean }> {
  const sessionUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })

  return db.transaction(async (tx) => {
    return toggleFavoriteLogic(sessionUser, input, {
      portfolioExists: async (portfolioItemId) => {
        const rows = await tx
          .select({ id: portfolioItems.id })
          .from(portfolioItems)
          .where(eq(portfolioItems.id, portfolioItemId))
          .limit(1)
        return rows.length > 0
      },
      hasFavorite: async (userId, portfolioItemId) => {
        const rows = await tx
          .select({ id: favorites.id })
          .from(favorites)
          .where(
            and(
              eq(favorites.userId, userId),
              eq(favorites.portfolioItemId, portfolioItemId),
            ),
          )
          .limit(1)
        return rows.length > 0
      },
      insertFavorite: async (userId, portfolioItemId) => {
        await tx
          .insert(favorites)
          .values({
            userId,
            portfolioItemId,
          })
          .onConflictDoNothing({
            target: [favorites.userId, favorites.portfolioItemId],
          })
      },
      deleteFavorite: async (userId, portfolioItemId) => {
        await tx
          .delete(favorites)
          .where(
            and(
              eq(favorites.userId, userId),
              eq(favorites.portfolioItemId, portfolioItemId),
            ),
          )
      },
    })
  })
}
