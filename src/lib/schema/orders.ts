import { z } from 'zod'
import {
  orderDeliveryItemSchema,
  orderReviewItemSchema,
} from '@/lib/schema/deliveries'
import {
  ledgerEntryTypeSchema,
  messageTypeSchema,
  offerStatusSchema,
  orderStatusSchema,
  paymentStatusSchema,
  revisionAddonStatusSchema,
  roomCategorySchema,
  userRoleSchema,
} from '@/lib/schema/domain'
import type {
  LedgerEntryType,
  OrderStatus,
} from '@/lib/schema/domain'

export const APPLIED_RESPONSE_WINDOW_MS = 48 * 60 * 60 * 1000
export const OFFER_VALIDITY_WINDOW_MS = 24 * 60 * 60 * 1000
export const PAYMENT_VALIDITY_WINDOW_MS = 24 * 60 * 60 * 1000
export const REVISION_ADDON_VALIDITY_WINDOW_MS = 24 * 60 * 60 * 1000
export const STANDARD_FREE_REVISIONS = 2

export const MAX_OFFER_PRICE_IDR = 2_147_483_647
export const MAX_OFFER_DURATION_DAYS = 365
export const MAX_OFFER_DELIVERABLES = 20
export const MAX_OFFER_REVISIONS = 50

const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'completed',
  'declined',
  'rejected',
  'expired',
  'payment_expired',
  'cancelled',
])

/** Complete 13-status order transition matrix enforced per PRD Section 5. */
export const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  applied: ['offered', 'declined', 'expired', 'cancelled'],
  offered: ['offered', 'awaiting_payment', 'rejected', 'expired', 'cancelled'],
  awaiting_payment: ['consultation', 'payment_expired', 'cancelled'],
  consultation: ['in_progress'],
  in_progress: ['delivered'],
  delivered: ['revision_requested', 'completed'],
  revision_requested: ['delivered'],
  completed: [],
  declined: [],
  rejected: [],
  expired: [],
  payment_expired: [],
  cancelled: [],
}

/** Checks whether moving from `from` to `to` is legal under the order lifecycle state machine. */
export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to)
}

/** Returns `true` when an order has reached a permanent terminal status. */
export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.has(status)
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Computes the 48-hour designer response deadline from application creation time. */
export function getAppliedExpiryAt(createdAt: Date | string): Date {
  const parsed = toValidDate(createdAt)
  if (!parsed) {
    return new Date(0)
  }
  return new Date(parsed.getTime() + APPLIED_RESPONSE_WINDOW_MS)
}

/** Computes the 24-hour payment deadline from offer acceptance time. */
export function getPaymentExpiryAt(acceptedAt: Date | string): Date {
  const parsed = toValidDate(acceptedAt)
  if (!parsed) {
    return new Date(0)
  }
  return new Date(parsed.getTime() + PAYMENT_VALIDITY_WINDOW_MS)
}

/** Derives effective order status accounting for 48h `applied`, 24h `offered`, and 24h `awaiting_payment` deadlines. */
export function resolveEffectiveOrderStatus(params: {
  status: OrderStatus
  createdAt: Date | string
  activeOfferExpiresAt: Date | string | null
  paymentExpiresAt?: Date | string | null
  paymentUpdatedAt?: Date | string | null
  now?: Date
}): OrderStatus {
  const now = params.now ?? new Date()

  if (params.status === 'applied') {
    const appliedExpiry = getAppliedExpiryAt(params.createdAt)
    return now.getTime() > appliedExpiry.getTime() ? 'expired' : 'applied'
  }

  if (params.status === 'offered') {
    const offerExpiry = toValidDate(params.activeOfferExpiresAt)
    if (offerExpiry && now.getTime() > offerExpiry.getTime()) {
      return 'expired'
    }
    return 'offered'
  }

  if (params.status === 'awaiting_payment') {
    const explicitDeadline = toValidDate(params.paymentExpiresAt)
    const fallbackDeadline = toValidDate(params.paymentUpdatedAt)
      ? getPaymentExpiryAt(params.paymentUpdatedAt as Date | string)
      : null
    const deadline = explicitDeadline ?? fallbackDeadline
    if (deadline && now.getTime() > deadline.getTime()) {
      return 'payment_expired'
    }
    return 'awaiting_payment'
  }

  return params.status
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  applied: 'Menunggu Respon',
  offered: 'Penawaran Dikirim',
  declined: 'Ditolak Desainer',
  rejected: 'Penawaran Ditolak',
  awaiting_payment: 'Menunggu Pembayaran',
  consultation: 'Konsultasi',
  in_progress: 'Dalam Pengerjaan',
  delivered: 'Hasil Dikirim',
  revision_requested: 'Perlu Revisi',
  completed: 'Selesai',
  expired: 'Kedaluwarsa',
  payment_expired: 'Waktu Bayar Habis',
  cancelled: 'Dibatalkan',
}

/** Returns human-centered Indonesian badge label for any order status. */
export function formatOrderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_LABELS[status]
}

/** Maps each order status to semantic shadcn Badge variants consistently. */
export function getOrderStatusBadgeVariant(
  status: OrderStatus,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'completed':
    case 'in_progress':
    case 'offered':
      return 'default'
    case 'consultation':
    case 'delivered':
    case 'awaiting_payment':
    case 'applied':
      return 'secondary'
    case 'declined':
    case 'rejected':
    case 'revision_requested':
    case 'cancelled':
      return 'destructive'
    case 'expired':
    case 'payment_expired':
      return 'outline'
  }
}

/** Formats remaining duration/expiry countdown cleanly in Indonesian, or `null` when unset. */
export function formatCountdownLabel(
  targetDate: Date | string | null,
  now: Date = new Date(),
): string | null {
  const target = toValidDate(targetDate)
  if (!target) {
    return null
  }
  const diffMs = target.getTime() - now.getTime()
  if (diffMs <= 0) {
    return 'Batas waktu berakhir'
  }

  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60_000))
  const totalHours = Math.floor(diffMs / 3_600_000)
  const days = Math.floor(totalHours / 24)
  const remHours = totalHours % 24

  if (days >= 1) {
    return remHours > 0
      ? `Sisa ${days} hari ${remHours} jam`
      : `Sisa ${days} hari`
  }

  if (totalHours >= 1) {
    const remMinutes = Math.floor((diffMs % 3_600_000) / 60_000)
    return remMinutes > 0
      ? `Sisa ${totalHours} jam ${remMinutes} menit`
      : `Sisa ${totalHours} jam`
  }

  return `Sisa ${totalMinutes} menit`
}

export const designerLedgerSummarySchema = z.object({
  inEscrowBalance: z.number().int().nonnegative(),
  availableBalance: z.number().int().nonnegative(),
})
export type DesignerLedgerSummary = z.infer<typeof designerLedgerSummarySchema>

/** Computes append-only escrow & available designer balances strictly by ledger sum (`AGENTS.md` Rule 5). */
export function computeDesignerLedgerSummary(
  entries: readonly { entryType: LedgerEntryType; amount: number }[],
): DesignerLedgerSummary {
  let received = 0
  let released = 0

  for (const entry of entries) {
    const safeAmount = Math.max(0, Math.trunc(entry.amount))
    if (entry.entryType === 'payment_received') {
      received += safeAmount
    } else {
      released += safeAmount
    }
  }

  return {
    inEscrowBalance: Math.max(0, received - released),
    availableBalance: released,
  }
}

export const ORDERS_FILTER_TABS = [
  'all',
  'incoming',
  'negotiation',
  'active',
  'completed',
] as const
export const ordersFilterTabSchema = z.enum(ORDERS_FILTER_TABS)
export type OrdersFilterTab = z.infer<typeof ordersFilterTabSchema>

export const orderIdParamSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan tidak valid.'),
})

function normalizeDeliverables(raw: readonly string[]): string[] {
  const seen = new Set<string>()
  const cleanList: string[] = []
  for (const item of raw) {
    const trimmed = item.trim()
    if (!trimmed) continue
    const lower = trimmed.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    cleanList.push(trimmed)
  }
  return cleanList
}

/** Validated Designer custom quote payload (`FR-11`). */
export const sendOfferInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  price: z
    .number('Harga penawaran harus berupa angka.')
    .int('Harga penawaran harus berupa rupiah bulat.')
    .min(1, 'Harga penawaran harus lebih besar dari Rp 0.')
    .max(
      MAX_OFFER_PRICE_IDR,
      'Harga penawaran maksimal Rp 2.147.483.647.',
    ),
  durationDays: z
    .number('Estimasi durasi harus berupa angka.')
    .int('Estimasi durasi harus bilangan bulat hari.')
    .min(1, 'Estimasi durasi minimal 1 hari.')
    .max(
      MAX_OFFER_DURATION_DAYS,
      `Estimasi durasi maksimal ${MAX_OFFER_DURATION_DAYS} hari.`,
    ),
  deliverables: z
    .array(
      z
        .string()
        .trim()
        .max(120, 'Setiap item deliverable maksimal 120 karakter.'),
    )
    .transform(normalizeDeliverables)
    .pipe(
      z
        .array(z.string().min(1))
        .min(1, 'Cantumkan minimal 1 deliverable pekerjaan.')
        .max(
          MAX_OFFER_DELIVERABLES,
          `Maksimal ${MAX_OFFER_DELIVERABLES} item deliverable.`,
        ),
    ),
  maxRevisions: z
    .number('Batas revisi harus berupa bilangan bulat.')
    .int('Batas revisi harus berupa bilangan bulat.')
    .min(0, 'Batas revisi minimal 0.')
    .max(
      MAX_OFFER_REVISIONS,
      `Batas revisi maksimal ${MAX_OFFER_REVISIONS} kali.`,
    )
    .nullable()
    .optional()
    .default(STANDARD_FREE_REVISIONS),
})
export type SendOfferInput = z.infer<typeof sendOfferInputSchema>

/** Validated Designer decline payload with optional reason (`FR-10`). */
export const declineOrderInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  declineReason: z
    .string()
    .trim()
    .max(500, 'Alasan penolakan maksimal 500 karakter.')
    .nullable()
    .optional()
    .default(null)
    .transform((value) => (value && value.length > 0 ? value : null)),
})
export type DeclineOrderInput = z.infer<typeof declineOrderInputSchema>

/** Validated Client decision targeting a specific pending offer. */
export const clientOfferDecisionSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  offerId: z.string().trim().min(1, 'ID penawaran wajib diisi.'),
})
export type ClientOfferDecisionInput = z.infer<
  typeof clientOfferDecisionSchema
>

export const orderHubItemSchema = z.object({
  id: z.string().min(1),
  briefId: z.string().min(1),
  status: orderStatusSchema,
  roomCategory: roomCategorySchema,
  counterpartyUserId: z.string().min(1),
  counterpartyName: z.string().min(1),
  counterpartyAvatarUrl: z.string().nullable(),
  designerProfileId: z.string().nullable(),
  offeredPrice: z.number().int().positive().nullable(),
  offeredDurationDays: z.number().int().positive().nullable(),
  unreadCount: z.number().int().nonnegative(),
  appliedExpiresAt: z.string().min(1),
  offerExpiresAt: z.string().nullable(),
  paymentExpiresAt: z.string().nullable().optional(),
  deadlineAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})
export type OrderHubItem = z.infer<typeof orderHubItemSchema>

export const ordersHubDataSchema = z.object({
  role: userRoleSchema,
  items: z.array(orderHubItemSchema),
  ledger: designerLedgerSummarySchema.nullable(),
})
export type OrdersHubData = z.infer<typeof ordersHubDataSchema>

export const orderBriefCardSchema = z.object({
  id: z.string().min(1),
  roomCategory: roomCategorySchema,
  lengthM: z.number().positive(),
  widthM: z.number().positive(),
  ceilingHeightM: z.number().positive(),
  floorAreaM2: z.number().positive(),
  roomPhotoKeys: z.array(z.string()),
  signedPhotoUrls: z.array(z.string()),
  sketchKey: z.string().nullable(),
  signedSketchUrl: z.string().nullable(),
  stylePreference: z.string().min(1),
  budgetMin: z.number().int().nonnegative().nullable(),
  budgetMax: z.number().int().nonnegative().nullable(),
  constraintsNotes: z.string().nullable(),
  inspirationUrls: z.array(z.string()),
  createdAt: z.string().min(1),
})
export type OrderBriefCard = z.infer<typeof orderBriefCardSchema>

export const orderOfferItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  designerId: z.string().min(1),
  price: z.number().int().positive(),
  durationDays: z.number().int().positive(),
  deliverables: z.array(z.string()),
  maxRevisions: z.number().int().nonnegative().nullable(),
  status: offerStatusSchema,
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
})
export type OrderOfferItem = z.infer<typeof orderOfferItemSchema>

export const orderMessagePreviewSchema = z.object({
  id: z.string().min(1),
  senderId: z.string().min(1),
  senderName: z.string().min(1),
  messageType: messageTypeSchema,
  content: z.string().min(1),
  attachmentKey: z.string().nullable().optional(),
  attachmentName: z.string().nullable().optional(),
  attachmentMime: z.string().nullable().optional(),
  attachmentSize: z.number().int().positive().nullable().optional(),
  signedAttachmentUrl: z.string().nullable().optional(),
  createdAt: z.string().min(1),
  readAt: z.string().nullable(),
})
export type OrderMessagePreview = z.infer<typeof orderMessagePreviewSchema>

export const orderRevisionAddonItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  designerId: z.string().min(1),
  price: z.number().int().positive(),
  notes: z.string().nullable(),
  status: revisionAddonStatusSchema,
  expiresAt: z.string().min(1),
  paidAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  pendingPaymentInvoiceNumber: z.string().nullable().optional().default(null),
  pendingPaymentUrl: z.string().nullable().optional().default(null),
  pendingPaymentExpiresAt: z.string().nullable().optional().default(null),
  pendingPaymentStatus: paymentStatusSchema.nullable().optional().default(null),
})
export type OrderRevisionAddonItem = z.infer<typeof orderRevisionAddonItemSchema>

export const orderDetailDataSchema = z.object({
  role: userRoleSchema,
  effectiveStatus: orderStatusSchema,
  appliedExpiresAt: z.string().min(1),
  unreadCount: z.number().int().nonnegative(),
  order: z.object({
    id: z.string().min(1),
    briefId: z.string().min(1),
    clientId: z.string().min(1),
    clientName: z.string().min(1),
    clientAvatarUrl: z.string().nullable(),
    designerId: z.string().min(1),
    designerProfileId: z.string().nullable(),
    designerName: z.string().min(1),
    designerAvatarUrl: z.string().nullable(),
    designerLastSeenAt: z.string().nullable(),
    status: orderStatusSchema,
    declineReason: z.string().nullable(),
    activeOfferId: z.string().nullable(),
    workStartedAt: z.string().nullable(),
    deadlineAt: z.string().nullable(),
    paymentExpiresAt: z.string().nullable().optional(),
    completedAt: z.string().nullable(),
    revisionsUsed: z.number().int().nonnegative(),
    extraRevisionsGranted: z.number().int().nonnegative().optional().default(0),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  }),
  brief: orderBriefCardSchema,
  offers: z.array(orderOfferItemSchema),
  activeOffer: orderOfferItemSchema.nullable(),
  messagesPreview: z.array(orderMessagePreviewSchema),
  deliveries: z.array(orderDeliveryItemSchema).optional(),
  review: orderReviewItemSchema.nullable().optional(),
  revisionAddons: z.array(orderRevisionAddonItemSchema).optional().default([]),
  activeRevisionAddon: orderRevisionAddonItemSchema.nullable().optional().default(null),
  paidRevisionAddonsTotal: z.number().int().nonnegative().optional().default(0),
})
export type OrderDetailData = z.infer<typeof orderDetailDataSchema>

export const ledgerEntryRecordSchema = z.object({
  entryType: ledgerEntryTypeSchema,
  amount: z.number().int(),
})
