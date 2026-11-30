import { z } from 'zod'
import { roomCategorySchema } from '@/lib/schema/domain'
import { isDesignerOnline } from '@/lib/schema/profile'

export const EXPLORE_TABS = ['designers', 'inspirations', 'favorites'] as const
export const exploreTabSchema = z.enum(EXPLORE_TABS)
export type ExploreTab = z.infer<typeof exploreTabSchema>

export interface ExplorePriceRangeOption {
  key: 'all' | 'under_2m' | '2m_5m' | 'over_5m'
  label: string
  minPrice?: number
  maxPrice?: number
}

export const EXPLORE_PRICE_RANGES: readonly ExplorePriceRangeOption[] = [
  { key: 'all', label: 'Semua Rentang Harga' },
  { key: 'under_2m', label: 'Di bawah Rp 2 jt', maxPrice: 2_000_000 },
  {
    key: '2m_5m',
    label: 'Rp 2 jt – Rp 5 jt',
    minPrice: 2_000_000,
    maxPrice: 5_000_000,
  },
  { key: 'over_5m', label: 'Di atas Rp 5 jt', minPrice: 5_000_000 },
]

export const EXPLORE_RATING_OPTIONS = [4.5, 4, 3] as const

function sanitizeOptionalText(value: unknown, maxLen: number): string | undefined {
  let text: string
  if (typeof value === 'string') {
    text = value
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    text = String(value)
  } else if (typeof value === 'boolean') {
    text = String(value)
  } else {
    return undefined
  }
  const trimmed = text.trim()
  if (!trimmed) {
    return undefined
  }
  return trimmed.slice(0, maxLen)
}

function parseOptionalQueryNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || typeof value === 'boolean') {
    return undefined
  }
  const normalized = typeof value === 'string' ? value.trim() : value
  if (normalized === '') {
    return undefined
  }
  const num = typeof normalized === 'number' ? normalized : Number(normalized)
  return Number.isFinite(num) ? num : undefined
}

function coerceOptionalNonNegInt(value: unknown): number | undefined {
  const num = parseOptionalQueryNumber(value)
  if (num === undefined || !Number.isInteger(num) || num < 0) {
    return undefined
  }
  return num
}

function coerceOptionalMinRating(value: unknown): number | undefined {
  const num = parseOptionalQueryNumber(value)
  if (num === undefined || num < 1 || num > 5) {
    return undefined
  }
  return num
}

function coerceOptionalOnlineOnly(value: unknown): boolean | undefined {
  if (value === true || value === 'true') {
    return true
  }
  return undefined
}

const optionalQueryString = (maxLen: number) =>
  z
    .union([z.string(), z.number(), z.boolean()])
    .transform((value) => sanitizeOptionalText(value, maxLen))
    .optional()
    .catch(undefined)

const optionalPriceQuery = z
  .union([z.number(), z.string()])
  .transform(coerceOptionalNonNegInt)
  .optional()
  .catch(undefined)

const optionalRatingQuery = z
  .union([z.number(), z.string()])
  .transform(coerceOptionalMinRating)
  .optional()
  .catch(undefined)

const optionalOnlineQuery = z
  .union([z.boolean(), z.string()])
  .transform(coerceOptionalOnlineOnly)
  .optional()
  .catch(undefined)

/** Strict normalized filters consumed by pure matchers and explore services. */
export const exploreFiltersSchema = z.object({
  q: optionalQueryString(100),
  room: roomCategorySchema.optional().catch(undefined),
  style: optionalQueryString(60),
  city: optionalQueryString(80),
  minPrice: optionalPriceQuery,
  maxPrice: optionalPriceQuery,
  minRating: optionalRatingQuery,
  onlineOnly: optionalOnlineQuery,
})
export type ExploreFilters = z.infer<typeof exploreFiltersSchema>

/** Resilient `/explore` route URL search schema with automatic fallback defaults. */
export const exploreSearchSchema = exploreFiltersSchema.extend({
  tab: exploreTabSchema.catch('designers'),
})
export type ExploreSearchParams = z.infer<typeof exploreSearchSchema>

export const exploreDesignerCardSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  avatarUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  startingPrice: z.number().int().nonnegative().nullable(),
  styles: z.array(z.string()),
  roomTypes: z.array(roomCategorySchema),
  lastSeenAt: z.string().nullable(),
  averageRating: z.number().min(1).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
})
export type ExploreDesignerCard = z.infer<typeof exploreDesignerCardSchema>

export const exploreInspirationCardSchema = z.object({
  id: z.string().min(1),
  designerId: z.string().min(1),
  designerUserId: z.string().min(1),
  designerName: z.string().min(1),
  designerAvatarUrl: z.string().nullable(),
  designerCity: z.string().nullable(),
  designerLastSeenAt: z.string().nullable(),
  designerStartingPrice: z.number().int().nonnegative().nullable(),
  designerAverageRating: z.number().min(1).max(5).nullable(),
  designerReviewCount: z.number().int().nonnegative(),
  designerStyles: z.array(z.string()),
  title: z.string().min(1),
  description: z.string().nullable(),
  imageUrl: z.string().min(1),
  category: roomCategorySchema,
  completionYear: z.number().int().nullable(),
  isFavorited: z.boolean(),
})
export type ExploreInspirationCard = z.infer<typeof exploreInspirationCardSchema>

export const explorePageDataSchema = z.object({
  tab: exploreTabSchema,
  filters: exploreFiltersSchema,
  designers: z.array(exploreDesignerCardSchema),
  inspirations: z.array(exploreInspirationCardSchema),
  favorites: z.array(exploreInspirationCardSchema),
  availableCities: z.array(z.string()),
  availableStyles: z.array(z.string()),
  favoritesRequiresAuth: z.boolean(),
})
export type ExplorePageData = z.infer<typeof explorePageDataSchema>

export function resolvePriceRangeKey(
  minPrice?: number,
  maxPrice?: number,
): ExplorePriceRangeOption['key'] {
  const matched = EXPLORE_PRICE_RANGES.find(
    (range) => range.minPrice === minPrice && range.maxPrice === maxPrice,
  )
  return matched?.key ?? 'all'
}

/** Returns `true` whenever at least one search term or facet filter is active. */
export function hasActiveExploreFilters(filters: ExploreFilters): boolean {
  return Boolean(
    filters.q ||
      filters.room ||
      filters.style ||
      filters.city ||
      filters.minPrice !== undefined ||
      filters.maxPrice !== undefined ||
      filters.minRating !== undefined ||
      filters.onlineOnly === true,
  )
}

interface CommonExploreFacetsInput {
  city: string | null
  styles: readonly string[]
  startingPrice: number | null
  averageRating: number | null
  lastSeenAt: string | null
}

function matchesCommonExploreFacets(
  item: CommonExploreFacetsInput,
  filters: ExploreFilters,
  now: Date,
): boolean {
  if (filters.style) {
    const targetStyle = filters.style.toLowerCase()
    const hasStyle = item.styles.some((s) => s.toLowerCase() === targetStyle)
    if (!hasStyle) return false
  }

  if (filters.city) {
    const targetCity = filters.city.toLowerCase()
    if (!item.city || item.city.toLowerCase() !== targetCity) {
      return false
    }
  }

  const hasMinPrice = filters.minPrice !== undefined
  const hasMaxPrice = filters.maxPrice !== undefined
  if (hasMinPrice || hasMaxPrice) {
    if (
      hasMinPrice &&
      hasMaxPrice &&
      (filters.minPrice as number) > (filters.maxPrice as number)
    ) {
      return false
    }
    if (item.startingPrice === null) {
      return false
    }
    if (hasMinPrice && item.startingPrice < (filters.minPrice as number)) {
      return false
    }
    if (hasMaxPrice && item.startingPrice > (filters.maxPrice as number)) {
      return false
    }
  }

  if (filters.minRating !== undefined) {
    if (item.averageRating === null || item.averageRating < filters.minRating) {
      return false
    }
  }

  if (filters.onlineOnly === true) {
    if (!isDesignerOnline(item.lastSeenAt, now)) {
      return false
    }
  }

  return true
}

function includesSearchQuery(
  query: string | undefined,
  fields: readonly (string | null | undefined)[],
): boolean {
  if (!query) {
    return true
  }
  const needle = query.toLowerCase()
  return fields.some((field) => field?.toLowerCase().includes(needle))
}

/** Matches a designer card cleanly against cross-field search and multi-facet filters. */
export function matchesExploreDesigner(
  card: ExploreDesignerCard,
  filters: ExploreFilters,
  now: Date = new Date(),
): boolean {
  if (filters.room && !card.roomTypes.includes(filters.room)) {
    return false
  }

  if (
    !includesSearchQuery(filters.q, [
      card.name,
      card.city,
      card.bio,
      ...card.styles,
    ])
  ) {
    return false
  }

  return matchesCommonExploreFacets(
    {
      city: card.city,
      styles: card.styles,
      startingPrice: card.startingPrice,
      averageRating: card.averageRating,
      lastSeenAt: card.lastSeenAt,
    },
    filters,
    now,
  )
}

/** Matches an inspiration portfolio work card against work metadata and designer facets. */
export function matchesExploreInspiration(
  card: ExploreInspirationCard,
  filters: ExploreFilters,
  now: Date = new Date(),
): boolean {
  if (filters.room && card.category !== filters.room) {
    return false
  }

  if (
    !includesSearchQuery(filters.q, [
      card.title,
      card.description,
      card.designerName,
      card.designerCity,
      ...card.designerStyles,
    ])
  ) {
    return false
  }

  return matchesCommonExploreFacets(
    {
      city: card.designerCity,
      styles: card.designerStyles,
      startingPrice: card.designerStartingPrice,
      averageRating: card.designerAverageRating,
      lastSeenAt: card.designerLastSeenAt,
    },
    filters,
    now,
  )
}
