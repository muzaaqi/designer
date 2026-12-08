import { z } from 'zod'
import { sessionUserSchema } from '@/lib/schema/auth'
import {
  designerProfileInputSchema,
  portfolioItemInputSchema,
  roomCategorySchema,
} from '@/lib/schema/domain'
import type {
  DesignerProfileInput,
  RoomCategory,
} from '@/lib/schema/domain'

/** Human-centered Indonesian display labels for all 7 standardized interior room categories. */
export const ROOM_CATEGORY_LABELS: Record<RoomCategory, string> = {
  bedroom: 'Kamar Tidur',
  bathroom: 'Kamar Mandi',
  kitchen: 'Dapur',
  living_room: 'Ruang Keluarga',
  home_office: 'Ruang Kerja',
  corridor: 'Koridor',
  balcony: 'Balkon',
}

/** Returns localized Indonesian room label cleanly. */
export function getRoomCategoryLabel(category: RoomCategory): string {
  return ROOM_CATEGORY_LABELS[category]
}

/** Curated editorial interior style tags matching seeded profiles and Explore filters. */
export const DESIGN_STYLE_PRESETS: readonly string[] = [
  'Japandi',
  'Warm Minimalist',
  'Modern',
  'Scandinavian',
  'Minimalist',
  'Tropical Modern',
  'Industrial',
  'Contemporary',
]

export const MAX_DESIGNER_STYLES = 8
export const ONLINE_THRESHOLD_MS = 5 * 60 * 1000

function toValidDate(value: Date | string | null): Date | null {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Returns `true` when the designer has a `lastSeenAt` heartbeat within the last 5 minutes. */
export function isDesignerOnline(
  lastSeenAt: Date | string | null,
  now: Date = new Date(),
): boolean {
  const seen = toValidDate(lastSeenAt)
  if (!seen) {
    return false
  }
  const diffMs = now.getTime() - seen.getTime()
  return diffMs <= ONLINE_THRESHOLD_MS
}

/** Formats designer presence status as `'Online'`, relative offline duration, or `'Offline'`. */
export function formatLastSeenLabel(
  lastSeenAt: Date | string | null,
  now: Date = new Date(),
): string {
  const seen = toValidDate(lastSeenAt)
  if (!seen) {
    return 'Offline'
  }

  const diffMs = Math.max(0, now.getTime() - seen.getTime())
  if (diffMs <= ONLINE_THRESHOLD_MS) {
    return 'Online'
  }

  const diffMinutes = Math.floor(diffMs / 60_000)
  if (diffMinutes < 60) {
    return `Aktif ${diffMinutes} menit lalu`
  }

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `Aktif ${diffHours} jam lalu`
  }

  const diffDays = Math.floor(diffHours / 24)
  return `Aktif ${diffDays} hari lalu`
}

export interface DesignerProfileRawInput {
  bio?: string | null
  city?: string | null
  startingPrice?: number | string | null
  styles: readonly string[]
  roomTypes: readonly RoomCategory[]
}

/** Trims blanks to `null`, treats `0`/empty starting price as optional, deduplicates tags, and validates. */
export function normalizeDesignerProfileInput(
  raw: DesignerProfileRawInput,
): DesignerProfileInput {
  const trimmedBio = raw.bio?.trim() ?? ''
  const trimmedCity = raw.city?.trim() ?? ''

  let parsedPrice: number | null = null
  if (
    raw.startingPrice !== null &&
    raw.startingPrice !== undefined &&
    raw.startingPrice !== ''
  ) {
    const rawStr =
      typeof raw.startingPrice === 'string'
        ? raw.startingPrice.trim()
        : raw.startingPrice
    if (rawStr !== '') {
      const numericPrice = Number(rawStr)
      if (!Number.isFinite(numericPrice) || !Number.isInteger(numericPrice)) {
        throw new Error('Harga mulai harus berupa bilangan bulat rupiah.')
      }
      if (numericPrice < 0) {
        throw new Error('Harga mulai tidak boleh bernilai negatif.')
      }
      parsedPrice = numericPrice === 0 ? null : numericPrice
    }
  }

  const seenStyles = new Set<string>()
  const uniqueStyles: string[] = []
  for (const style of raw.styles) {
    const clean = style.trim()
    if (!clean) continue
    const lower = clean.toLowerCase()
    if (seenStyles.has(lower)) continue
    seenStyles.add(lower)
    uniqueStyles.push(clean)
    if (uniqueStyles.length >= MAX_DESIGNER_STYLES) {
      break
    }
  }

  const uniqueRooms = Array.from(new Set(raw.roomTypes))

  const validated = designerProfileInputSchema.safeParse({
    bio: trimmedBio || null,
    city: trimmedCity || null,
    startingPrice: parsedPrice,
    styles: uniqueStyles,
    roomTypes: uniqueRooms,
  })

  if (!validated.success) {
    throw new Error(
      validated.error.issues[0]?.message ||
        'Data pengaturan profil studio tidak valid.',
    )
  }

  return validated.data
}

function validateDynamicCompletionYear(
  completionYear: number | null | undefined,
  ctx: z.RefinementCtx,
) {
  if (completionYear === null || completionYear === undefined) {
    return
  }
  const maxYear = new Date().getUTCFullYear() + 1
  if (completionYear > maxYear) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['completionYear'],
      message: `Tahun pengerjaan maksimal ${maxYear}.`,
    })
  }
}

/** Create schema for designer portfolio work with dynamic upper-year bound check. */
export const portfolioWorkCreateSchema = portfolioItemInputSchema
  .extend({
    completionYear: z
      .number()
      .int('Tahun pengerjaan harus berupa angka bulat.')
      .min(1980, 'Tahun pengerjaan minimal 1980.')
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    validateDynamicCompletionYear(data.completionYear, ctx)
  })
export type PortfolioWorkCreateInput = z.infer<typeof portfolioWorkCreateSchema>

/** Update schema targeting a specific `portfolioItemId` owned by the authenticated designer. */
export const portfolioWorkUpdateSchema = portfolioItemInputSchema
  .extend({
    portfolioItemId: z.string().trim().min(1),
    completionYear: z
      .number()
      .int('Tahun pengerjaan harus berupa angka bulat.')
      .min(1980, 'Tahun pengerjaan minimal 1980.')
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    validateDynamicCompletionYear(data.completionYear, ctx)
  })
export type PortfolioWorkUpdateInput = z.infer<typeof portfolioWorkUpdateSchema>

export const portfolioItemIdSchema = z.object({
  portfolioItemId: z.string().trim().min(1),
})

export const publicDesignerIdSchema = z.object({
  designerId: z.string().trim().min(1),
})

/** Serializable portfolio item DTO shared between `/profile` and `/designers/$designerId`. */
export const portfolioWorkItemSchema = z.object({
  id: z.string().min(1),
  designerId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable(),
  imageUrl: z.url({ protocol: /^https?$/ }),
  category: roomCategorySchema,
  completionYear: z.number().int().nullable(),
  isCover: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: z.string().min(1),
  isFavorited: z.boolean().optional(),
})
export type PortfolioWorkItem = z.infer<typeof portfolioWorkItemSchema>

/** Serializable verified review DTO aggregated strictly from completed-order database `reviews`. */
export const verifiedReviewItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  clientName: z.string().min(1),
  clientAvatarUrl: z.string().nullable(),
  roomCategory: roomCategorySchema.nullable(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  createdAt: z.string().min(1),
})
export type VerifiedReviewItem = z.infer<typeof verifiedReviewItemSchema>

export const designerProfileSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  startingPrice: z.number().int().nonnegative().nullable(),
  styles: z.array(z.string()),
  roomTypes: z.array(roomCategorySchema),
  lastSeenAt: z.string().nullable(),
})
export type DesignerProfileSummary = z.infer<typeof designerProfileSummarySchema>

export const publicDesignerProfileDataSchema = z.object({
  profile: designerProfileSummarySchema,
  portfolioItems: z.array(portfolioWorkItemSchema),
  reviews: z.array(verifiedReviewItemSchema),
  averageRating: z.number().min(1).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
})
export type PublicDesignerProfileData = z.infer<
  typeof publicDesignerProfileDataSchema
>

export const myDesignerProfileDataSchema = z.object({
  role: z.literal('designer'),
  user: sessionUserSchema,
  profile: designerProfileSummarySchema,
  portfolioItems: z.array(portfolioWorkItemSchema),
  reviews: z.array(verifiedReviewItemSchema),
  averageRating: z.number().min(1).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
})
export type MyDesignerProfileData = z.infer<typeof myDesignerProfileDataSchema>

export const myClientProfileDataSchema = z.object({
  role: z.literal('client'),
  user: sessionUserSchema,
  favoritesCount: z.number().int().nonnegative(),
})
export type MyClientProfileData = z.infer<typeof myClientProfileDataSchema>

export type MyProfileData = MyDesignerProfileData | MyClientProfileData

/** Validated payload for updating the authenticated Client's display name and avatar URL. */
export const clientProfileUpdateInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(80, 'Nama lengkap maksimal 80 karakter.'),
  image: z
    .url({
      protocol: /^https?$/,
      message: 'Tautan foto profil harus berupa URL HTTP atau HTTPS yang valid.',
    })
    .max(500, 'Tautan foto profil terlalu panjang.')
    .nullable(),
})
export type ClientProfileUpdateInput = z.infer<
  typeof clientProfileUpdateInputSchema
>

export interface ClientProfileUpdateRawInput {
  name: string
  image?: string | null
}

/** Trims name, maps empty image strings to `null`, and validates Client profile edit input. */
export function normalizeClientProfileInput(
  raw: ClientProfileUpdateRawInput,
): ClientProfileUpdateInput {
  const trimmedImage = raw.image?.trim() ?? ''
  const validated = clientProfileUpdateInputSchema.safeParse({
    name: raw.name,
    image: trimmedImage || null,
  })
  if (!validated.success) {
    throw new Error(
      validated.error.issues[0]?.message ||
        'Data pembaruan profil client tidak valid.',
    )
  }
  return validated.data
}
