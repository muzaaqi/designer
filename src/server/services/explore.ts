import { asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  designerProfiles,
  favorites,
  portfolioItems,
  reviews,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { getSessionUser } from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import { roomCategorySchema } from '@/lib/schema/domain.ts'
import {
  exploreFiltersSchema,
  explorePageDataSchema,
  exploreSearchSchema,
  matchesExploreDesigner,
  matchesExploreInspiration,
} from '@/lib/schema/explore.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import type { RoomCategory } from '@/lib/schema/domain.ts'
import type {
  ExploreDesignerCard,
  ExploreFilters,
  ExploreInspirationCard,
  ExplorePageData,
  ExploreSearchParams,
} from '@/lib/schema/explore.ts'

export type ExploreErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'

/** Domain error raised by explore catalog and client bookmark queries. */
export class ExploreError extends Error {
  readonly code: ExploreErrorCode
  readonly statusCode: number

  constructor(code: ExploreErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'ExploreError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface ExploreDesignerRow {
  id: string
  userId: string
  name: string
  avatarUrl: string | null
  bio: string | null
  city: string | null
  startingPrice: number | null
  styles: string[]
  roomTypes: readonly string[]
  lastSeenAt: Date | string | null
}

export interface ExplorePortfolioRow {
  id: string
  designerId: string
  title: string
  description: string | null
  imageUrl: string
  category: RoomCategory
  completionYear: number | null
  isCover: boolean
  sortOrder: number
  createdAt: Date | string
}

export interface ExploreReviewStatRow {
  designerUserId: string
  reviewCount: number
  averageRating: number | null
}

export interface ExploreSnapshot {
  designers: readonly ExploreDesignerRow[]
  portfolioItems: readonly ExplorePortfolioRow[]
  reviewStats: readonly ExploreReviewStatRow[]
  favoritePortfolioIds: readonly string[]
}

export interface ExploreDataSourceDeps {
  isDbConfigured?: () => boolean
  loadSnapshot?: (viewerClientId: string | null) => Promise<ExploreSnapshot>
  now?: () => Date
}

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
}

function toIsoOrNull(value: Date | string | null): string | null {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function toTimestampMs(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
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

async function loadExploreSnapshotFromDb(
  viewerClientId: string | null,
): Promise<ExploreSnapshot> {
  const designerRows = await db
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
    .where(eq(user.role, 'designer'))
    .orderBy(
      sql`${designerProfiles.lastSeenAt} DESC NULLS LAST`,
      desc(designerProfiles.updatedAt),
    )

  if (designerRows.length === 0) {
    return {
      designers: [],
      portfolioItems: [],
      reviewStats: [],
      favoritePortfolioIds: [],
    }
  }

  const designerProfileIds = designerRows.map((row) => row.id)
  const designerUserIds = designerRows.map((row) => row.userId)

  const [workRows, reviewAggRows, favoriteRows] = await Promise.all([
    db
      .select({
        id: portfolioItems.id,
        designerId: portfolioItems.designerId,
        title: portfolioItems.title,
        description: portfolioItems.description,
        imageUrl: portfolioItems.imageUrl,
        category: portfolioItems.category,
        completionYear: portfolioItems.completionYear,
        isCover: portfolioItems.isCover,
        sortOrder: portfolioItems.sortOrder,
        createdAt: portfolioItems.createdAt,
      })
      .from(portfolioItems)
      .where(inArray(portfolioItems.designerId, designerProfileIds))
      .orderBy(
        desc(portfolioItems.isCover),
        asc(portfolioItems.sortOrder),
        desc(portfolioItems.createdAt),
      ),
    db
      .select({
        designerUserId: reviews.designerId,
        reviewCount: sql<number>`count(${reviews.id})::int`,
        averageRating: sql<number | null>`avg(${reviews.rating})::float`,
      })
      .from(reviews)
      .where(inArray(reviews.designerId, designerUserIds))
      .groupBy(reviews.designerId),
    viewerClientId
      ? db
          .select({ portfolioItemId: favorites.portfolioItemId })
          .from(favorites)
          .where(eq(favorites.userId, viewerClientId))
          .orderBy(desc(favorites.createdAt))
      : Promise.resolve([]),
  ])

  return {
    designers: designerRows,
    portfolioItems: workRows,
    reviewStats: reviewAggRows,
    favoritePortfolioIds: favoriteRows.map((row) => row.portfolioItemId),
  }
}

interface BuiltExploreCatalog {
  designerCards: ExploreDesignerCard[]
  inspirationCards: ExploreInspirationCard[]
  favoriteCards: ExploreInspirationCard[]
  availableCities: string[]
  availableStyles: string[]
}

function compareWorksForCover(
  a: ExplorePortfolioRow,
  b: ExplorePortfolioRow,
): number {
  if (a.isCover !== b.isCover) {
    return a.isCover ? -1 : 1
  }
  if (a.sortOrder !== b.sortOrder) {
    return a.sortOrder - b.sortOrder
  }
  return toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt)
}

function collectSortedDistinct(values: Iterable<string>): string[] {
  const unique = new Map<string, string>()
  for (const raw of values) {
    const clean = raw.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (!unique.has(key)) {
      unique.set(key, clean)
    }
  }
  return Array.from(unique.values()).sort((a, b) => a.localeCompare(b, 'id'))
}

function buildExploreCatalog(
  snapshot: ExploreSnapshot,
  viewerClientId: string | null,
): BuiltExploreCatalog {
  const reviewMap = new Map<
    string,
    { averageRating: number | null; reviewCount: number }
  >()
  for (const stat of snapshot.reviewStats) {
    const count = Number(stat.reviewCount) || 0
    if (count > 0 && stat.averageRating !== null) {
      reviewMap.set(stat.designerUserId, {
        reviewCount: count,
        averageRating: Number(Number(stat.averageRating).toFixed(1)),
      })
    }
  }

  const worksByDesignerId = new Map<string, ExplorePortfolioRow[]>()
  for (const work of snapshot.portfolioItems) {
    const bucket = worksByDesignerId.get(work.designerId)
    if (bucket) {
      bucket.push(work)
    } else {
      worksByDesignerId.set(work.designerId, [work])
    }
  }

  const designerCardMap = new Map<string, ExploreDesignerCard>()
  const designerCards: ExploreDesignerCard[] = []
  const rawCities: string[] = []
  const rawStyles: string[] = []

  for (const row of snapshot.designers) {
    const works = worksByDesignerId.get(row.id) ?? []
    const sortedWorks = [...works].sort(compareWorksForCover)
    const ratingInfo = reviewMap.get(row.userId) ?? {
      averageRating: null,
      reviewCount: 0,
    }
    const card: ExploreDesignerCard = {
      id: row.id,
      userId: row.userId,
      name: row.name,
      avatarUrl: row.avatarUrl,
      coverUrl: sortedWorks[0]?.imageUrl ?? null,
      bio: row.bio,
      city: row.city,
      startingPrice: row.startingPrice,
      styles: [...row.styles],
      roomTypes: parseRoomTypes(row.roomTypes),
      lastSeenAt: toIsoOrNull(row.lastSeenAt),
      averageRating: ratingInfo.averageRating,
      reviewCount: ratingInfo.reviewCount,
    }
    designerCards.push(card)
    designerCardMap.set(card.id, card)
    if (row.city) {
      rawCities.push(row.city)
    }
    for (const style of row.styles) {
      rawStyles.push(style)
    }
  }

  // Only expose favorited state to verified authenticated Clients.
  const clientFavoriteSet = new Set(
    viewerClientId ? snapshot.favoritePortfolioIds : [],
  )

  const inspirationCards: ExploreInspirationCard[] = []
  const inspirationById = new Map<string, ExploreInspirationCard>()

  for (const work of snapshot.portfolioItems) {
    const designer = designerCardMap.get(work.designerId)
    if (!designer) {
      continue
    }
    const itemCard: ExploreInspirationCard = {
      id: work.id,
      designerId: designer.id,
      designerUserId: designer.userId,
      designerName: designer.name,
      designerAvatarUrl: designer.avatarUrl,
      designerCity: designer.city,
      designerLastSeenAt: designer.lastSeenAt,
      designerStartingPrice: designer.startingPrice,
      designerAverageRating: designer.averageRating,
      designerReviewCount: designer.reviewCount,
      designerStyles: designer.styles,
      title: work.title,
      description: work.description,
      imageUrl: work.imageUrl,
      category: work.category,
      completionYear: work.completionYear,
      isFavorited: clientFavoriteSet.has(work.id),
    }
    inspirationCards.push(itemCard)
    inspirationById.set(itemCard.id, itemCard)
  }

  const favoriteCards: ExploreInspirationCard[] = []
  if (viewerClientId) {
    const seenFavoriteIds = new Set<string>()
    for (const portfolioItemId of snapshot.favoritePortfolioIds) {
      if (seenFavoriteIds.has(portfolioItemId)) {
        continue
      }
      seenFavoriteIds.add(portfolioItemId)
      const card = inspirationById.get(portfolioItemId)
      if (card) {
        favoriteCards.push(card)
      }
    }
  }

  return {
    designerCards,
    inspirationCards,
    favoriteCards,
    availableCities: collectSortedDistinct(rawCities),
    availableStyles: collectSortedDistinct(rawStyles),
  }
}

function getViewerClientId(viewerUser: SessionUser | null): string | null {
  return viewerUser?.role === 'client' ? viewerUser.id : null
}

/** Pure explore designer search/filter query returning verified cards cleanly. */
export async function getExploreDesignersLogic(
  rawFilters: ExploreFilters,
  deps?: ExploreDataSourceDeps,
): Promise<ExploreDesignerCard[]> {
  const filters = exploreFiltersSchema.parse(rawFilters)
  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return []
  }

  const loadSnapshot = deps?.loadSnapshot ?? loadExploreSnapshotFromDb
  const now = (deps?.now ?? (() => new Date()))()
  const snapshot = await loadSnapshot(null)
  const catalog = buildExploreCatalog(snapshot, null)

  return catalog.designerCards.filter((card) =>
    matchesExploreDesigner(card, filters, now),
  )
}

/** Pure explore inspiration works query annotating `isFavorited` strictly for Clients. */
export async function getExploreInspirationsLogic(
  rawFilters: ExploreFilters,
  viewerUser: SessionUser | null,
  deps?: ExploreDataSourceDeps,
): Promise<ExploreInspirationCard[]> {
  const filters = exploreFiltersSchema.parse(rawFilters)
  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return []
  }

  const viewerClientId = getViewerClientId(viewerUser)
  const loadSnapshot = deps?.loadSnapshot ?? loadExploreSnapshotFromDb
  const now = (deps?.now ?? (() => new Date()))()
  const snapshot = await loadSnapshot(viewerClientId)
  const catalog = buildExploreCatalog(snapshot, viewerClientId)

  return catalog.inspirationCards.filter((card) =>
    matchesExploreInspiration(card, filters, now),
  )
}

/** Pure Client-only saved inspirations query enforcing `UNAUTHORIZED` and `FORBIDDEN`. */
export async function getClientFavoritesLogic(
  viewerUser: SessionUser | null,
  rawFilters: ExploreFilters,
  deps?: ExploreDataSourceDeps,
): Promise<ExploreInspirationCard[]> {
  if (!viewerUser) {
    throw new ExploreError(
      'UNAUTHORIZED',
      'Masuk terlebih dahulu untuk melihat daftar inspirasi favorit.',
      401,
    )
  }
  if (viewerUser.role !== 'client') {
    throw new ExploreError(
      'FORBIDDEN',
      'Daftar inspirasi favorit hanya tersedia untuk akun Client.',
      403,
    )
  }

  const filters = exploreFiltersSchema.parse(rawFilters)
  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return []
  }

  const loadSnapshot = deps?.loadSnapshot ?? loadExploreSnapshotFromDb
  const now = (deps?.now ?? (() => new Date()))()
  const snapshot = await loadSnapshot(viewerUser.id)
  const catalog = buildExploreCatalog(snapshot, viewerUser.id)

  return catalog.favoriteCards.filter((card) =>
    matchesExploreInspiration(card, filters, now),
  )
}

/** Pure orchestrator assembling `/explore` tabs, facet options, and guest favorite prompt state. */
export async function getExplorePageDataLogic(
  rawInput: Partial<ExploreSearchParams>,
  viewerUser: SessionUser | null,
  deps?: ExploreDataSourceDeps,
): Promise<ExplorePageData> {
  const parsed = exploreSearchSchema.parse(rawInput)
  const filters: ExploreFilters = {
    q: parsed.q,
    room: parsed.room,
    style: parsed.style,
    city: parsed.city,
    minPrice: parsed.minPrice,
    maxPrice: parsed.maxPrice,
    minRating: parsed.minRating,
    onlineOnly: parsed.onlineOnly,
  }

  // Designers do not have a Favorit sub-tab in `/explore`.
  const effectiveTab =
    parsed.tab === 'favorites' && viewerUser?.role === 'designer'
      ? 'designers'
      : parsed.tab

  const favoritesRequiresAuth =
    effectiveTab === 'favorites' && viewerUser === null

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return explorePageDataSchema.parse({
      tab: effectiveTab,
      filters,
      designers: [],
      inspirations: [],
      favorites: [],
      availableCities: [],
      availableStyles: [],
      favoritesRequiresAuth,
    })
  }

  const viewerClientId = getViewerClientId(viewerUser)
  const loadSnapshot = deps?.loadSnapshot ?? loadExploreSnapshotFromDb
  const now = (deps?.now ?? (() => new Date()))()
  const snapshot = await loadSnapshot(viewerClientId)
  const catalog = buildExploreCatalog(snapshot, viewerClientId)

  return explorePageDataSchema.parse({
    tab: effectiveTab,
    filters,
    designers: catalog.designerCards.filter((card) =>
      matchesExploreDesigner(card, filters, now),
    ),
    inspirations: catalog.inspirationCards.filter((card) =>
      matchesExploreInspiration(card, filters, now),
    ),
    favorites: catalog.favoriteCards.filter((card) =>
      matchesExploreInspiration(card, filters, now),
    ),
    availableCities: catalog.availableCities,
    availableStyles: catalog.availableStyles,
    favoritesRequiresAuth,
  })
}

export async function getExploreDesigners(
  filters: ExploreFilters,
): Promise<ExploreDesignerCard[]> {
  return getExploreDesignersLogic(filters)
}

export async function getExploreInspirations(
  headers: Headers,
  filters: ExploreFilters,
): Promise<ExploreInspirationCard[]> {
  const viewerUser = await getSessionUser(headers)
  return getExploreInspirationsLogic(filters, viewerUser)
}

export async function getClientFavorites(
  headers: Headers,
  filters: ExploreFilters,
): Promise<ExploreInspirationCard[]> {
  const viewerUser = await getSessionUser(headers)
  return getClientFavoritesLogic(viewerUser, filters)
}

export async function getExplorePageData(
  headers: Headers,
  input: Partial<ExploreSearchParams>,
): Promise<ExplorePageData> {
  const viewerUser = await getSessionUser(headers)
  return getExplorePageDataLogic(input, viewerUser)
}
