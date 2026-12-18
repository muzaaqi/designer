import { z } from 'zod'

/** Supported user account roles across the platform. */
export const USER_ROLES = ['client', 'designer', 'admin'] as const
export const userRoleSchema = z.enum(USER_ROLES)
export type UserRole = z.infer<typeof userRoleSchema>

/** Public roles selectable during `/onboarding` (never includes `admin`). */
export const ONBOARDING_ROLES = ['client', 'designer'] as const
export const onboardingRoleValueSchema = z.enum(ONBOARDING_ROLES)
export type OnboardingRole = z.infer<typeof onboardingRoleValueSchema>

/** Standardized interior room categories matching Brief Builder and Explore filters. */
export const ROOM_CATEGORIES = [
  'bedroom',
  'bathroom',
  'kitchen',
  'living_room',
  'home_office',
  'corridor',
  'balcony',
] as const
export const roomCategorySchema = z.enum(ROOM_CATEGORIES)
export type RoomCategory = z.infer<typeof roomCategorySchema>

/** All 13 order lifecycle states defined in PRD Section 5. */
export const ORDER_STATUSES = [
  'applied',
  'offered',
  'declined',
  'rejected',
  'awaiting_payment',
  'consultation',
  'in_progress',
  'delivered',
  'revision_requested',
  'completed',
  'expired',
  'cancelled',
  'payment_expired',
] as const
export const orderStatusSchema = z.enum(ORDER_STATUSES)
export type OrderStatus = z.infer<typeof orderStatusSchema>

/** Offer lifecycle statuses during negotiation. */
export const OFFER_STATUSES = [
  'pending',
  'accepted',
  'declined',
  'superseded',
  'expired',
] as const
export const offerStatusSchema = z.enum(OFFER_STATUSES)
export type OfferStatus = z.infer<typeof offerStatusSchema>

/** Order-scoped chat message types including WebP image and R2 document attachments. */
export const MESSAGE_TYPES = [
  'text',
  'image',
  'file',
  'revision_note',
  'system',
] as const
export const messageTypeSchema = z.enum(MESSAGE_TYPES)
export type MessageType = z.infer<typeof messageTypeSchema>

/** Payment gateway invoice statuses. */
export const PAYMENT_STATUSES = ['pending', 'paid', 'expired', 'failed'] as const
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES)
export type PaymentStatus = z.infer<typeof paymentStatusSchema>

/** Paid extra revision addon lifecycle statuses. */
export const REVISION_ADDON_STATUSES = [
  'pending',
  'paid',
  'declined',
  'expired',
  'cancelled',
] as const
export const revisionAddonStatusSchema = z.enum(REVISION_ADDON_STATUSES)
export type RevisionAddonStatus = z.infer<typeof revisionAddonStatusSchema>

/** Append-only escrow ledger entry types. */
export const LEDGER_ENTRY_TYPES = ['payment_received', 'escrow_release'] as const
export const ledgerEntryTypeSchema = z.enum(LEDGER_ENTRY_TYPES)
export type LedgerEntryType = z.infer<typeof ledgerEntryTypeSchema>

/** Designer profile update payload validated on both client and server. */
export const designerProfileInputSchema = z.object({
  bio: z.string().trim().max(1000).nullable().optional(),
  city: z.string().trim().min(1).max(120).nullable().optional(),
  startingPrice: z.number().int().nonnegative().nullable().optional(),
  styles: z.array(z.string().trim().min(1)).default([]),
  roomTypes: z.array(roomCategorySchema).default([]),
})
export type DesignerProfileInput = z.infer<typeof designerProfileInputSchema>

/** Portfolio work item schema embedded inside Designer Profile. */
export const portfolioItemInputSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(1000).nullable().optional(),
  imageUrl: z.url({ protocol: /^https?$/ }),
  category: roomCategorySchema,
  completionYear: z
    .number()
    .int()
    .min(1980)
    .max(new Date().getUTCFullYear() + 1)
    .nullable()
    .optional(),
  isCover: z.boolean().optional().default(false),
  sortOrder: z.number().int().min(0).optional().default(0),
})
export type PortfolioItemInput = z.infer<typeof portfolioItemInputSchema>

/** Client saved inspiration bookmark toggle payload. */
export const favoriteToggleSchema = z.object({
  portfolioItemId: z.string().trim().min(1),
})
export type FavoriteToggleInput = z.infer<typeof favoriteToggleSchema>

/** Verified completed-order review submission payload (1-5 integer rating). */
export const reviewInputSchema = z.object({
  orderId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).nullable().optional(),
})
export type ReviewInput = z.infer<typeof reviewInputSchema>

/** Order chat message payload requiring R2 attachment metadata for image and file types. */
export const chatMessageInputSchema = z
  .object({
    orderId: z.string().trim().min(1),
    messageType: messageTypeSchema.default('text'),
    content: z.string().trim().min(1).max(4000),
    attachmentKey: z.string().trim().min(1).nullable().optional(),
    attachmentName: z.string().trim().min(1).max(255).nullable().optional(),
    attachmentMime: z.string().trim().min(1).max(120).nullable().optional(),
    attachmentSize: z.number().int().positive().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const isMedia = data.messageType === 'image' || data.messageType === 'file'
    if (!isMedia) return

    if (!data.attachmentKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentKey'],
        message: 'Key R2 lampiran wajib diisi untuk pesan gambar atau file.',
      })
    }
    if (!data.attachmentName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentName'],
        message: 'Nama file lampiran wajib diisi.',
      })
    }
    if (!data.attachmentMime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentMime'],
        message: 'Tipe MIME lampiran wajib diisi.',
      })
    }
    if (!data.attachmentSize) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentSize'],
        message: 'Ukuran file lampiran harus lebih dari 0 byte.',
      })
    }
  })
export type ChatMessageInput = z.infer<typeof chatMessageInputSchema>
