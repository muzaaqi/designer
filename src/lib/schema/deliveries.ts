import { z } from 'zod'
import { reviewInputSchema } from '@/lib/schema/domain'
import { isSafeObjectKey } from '@/lib/schema/media'

export const MAX_DELIVERY_PREVIEW_IMAGES = 10
export const MAX_DELIVERY_FINAL_FILES = 10
export const MIN_REVISION_NOTE_LENGTH = 5
export const MAX_REVISION_NOTE_LENGTH = 2000
export const MAX_DELIVERY_NOTES_LENGTH = 2000
export const MAX_REVISION_ADDON_NOTES_LENGTH = 500
export const MAX_REVISION_ADDON_PRICE_IDR = 2_147_483_647

const DAY_MS = 86_400_000

const ALLOWED_DELIVERY_FINAL_EXTENSIONS = new Set([
  '.webp',
  '.jpg',
  '.jpeg',
  '.png',
  '.avif',
  '.pdf',
  '.zip',
])

export const startOrderWorkInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
})
export type StartOrderWorkInput = z.infer<typeof startOrderWorkInputSchema>

export const submitDeliveryVersionInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  previewKeys: z
    .array(z.string().trim().min(1, 'Key preview desain tidak boleh kosong.'))
    .min(1, 'Unggah minimal 1 gambar preview desain (WebP).')
    .max(
      MAX_DELIVERY_PREVIEW_IMAGES,
      `Maksimal ${MAX_DELIVERY_PREVIEW_IMAGES} gambar preview per versi.`,
    ),
  finalFileKeys: z
    .array(z.string().trim().min(1, 'Key file final tidak boleh kosong.'))
    .min(1, 'Unggah minimal 1 file final resolusi penuh / PDF / ZIP.')
    .max(
      MAX_DELIVERY_FINAL_FILES,
      `Maksimal ${MAX_DELIVERY_FINAL_FILES} file final per versi.`,
    ),
  designerNotes: z
    .string()
    .trim()
    .max(
      MAX_DELIVERY_NOTES_LENGTH,
      `Catatan desainer maksimal ${MAX_DELIVERY_NOTES_LENGTH} karakter.`,
    )
    .nullable()
    .optional()
    .default(null)
    .transform((value) => (value && value.length > 0 ? value : null)),
  markAsFinal: z.boolean().optional().default(false),
})
export type SubmitDeliveryVersionInput = z.infer<
  typeof submitDeliveryVersionInputSchema
>

export const requestOrderRevisionInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  revisionNote: z
    .string()
    .trim()
    .min(
      MIN_REVISION_NOTE_LENGTH,
      `Catatan revisi minimal ${MIN_REVISION_NOTE_LENGTH} karakter.`,
    )
    .max(
      MAX_REVISION_NOTE_LENGTH,
      `Catatan revisi maksimal ${MAX_REVISION_NOTE_LENGTH} karakter.`,
    ),
})
export type RequestOrderRevisionInput = z.infer<
  typeof requestOrderRevisionInputSchema
>

export const approveOrderDesignInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  deliveryId: z.string().trim().min(1).optional(),
})
export type ApproveOrderDesignInput = z.infer<
  typeof approveOrderDesignInputSchema
>

export const submitOrderReviewInputSchema = reviewInputSchema
export type SubmitOrderReviewInput = z.infer<
  typeof submitOrderReviewInputSchema
>

export const proposeExtraRevisionInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  price: z
    .number('Biaya revisi tambahan harus berupa angka.')
    .int('Biaya revisi tambahan harus berupa rupiah bulat.')
    .min(1, 'Biaya revisi tambahan harus lebih besar dari Rp 0.')
    .max(
      MAX_REVISION_ADDON_PRICE_IDR,
      'Biaya revisi tambahan maksimal Rp 2.147.483.647.',
    ),
  notes: z
    .string()
    .trim()
    .max(
      MAX_REVISION_ADDON_NOTES_LENGTH,
      `Catatan revisi tambahan maksimal ${MAX_REVISION_ADDON_NOTES_LENGTH} karakter.`,
    )
    .nullable()
    .optional()
    .default(null)
    .transform((value) => (value && value.length > 0 ? value : null)),
})
export type ProposeExtraRevisionInput = z.infer<
  typeof proposeExtraRevisionInputSchema
>

export const cancelOrDeclineExtraRevisionInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  addonId: z.string().trim().min(1, 'ID revisi tambahan wajib diisi.'),
})
export type CancelOrDeclineExtraRevisionInput = z.infer<
  typeof cancelOrDeclineExtraRevisionInputSchema
>

export const orderDeliveryItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  versionLabel: z.string().min(1),
  previewKeys: z.array(z.string().min(1)),
  signedPreviewUrls: z.array(z.string()),
  finalFileKeys: z.array(z.string().min(1)),
  signedFinalUrls: z.array(z.string()),
  designerNotes: z.string().nullable(),
  isFinalApproved: z.boolean(),
  createdAt: z.string().min(1),
})
export type OrderDeliveryItem = z.infer<typeof orderDeliveryItemSchema>

export const orderReviewItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  clientId: z.string().min(1),
  designerId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  createdAt: z.string().min(1),
})
export type OrderReviewItem = z.infer<typeof orderReviewItemSchema>

export interface DeliveryKeyValidationResult {
  valid: boolean
  reason?: string
  isSecurityViolation?: boolean
}

/** Validates that a delivery R2 object key belongs strictly to `(orderId, subPurpose, designerId)` with a permitted file extension. */
export function validateOrderScopedDeliveryKey(params: {
  orderId: string
  designerId: string
  subPurpose: 'delivery_preview' | 'delivery_final'
  objectKey: string
}): DeliveryKeyValidationResult {
  const cleanKey = params.objectKey.trim()
  const expectedPrefix = `orders/${params.orderId}/${params.subPurpose}/${params.designerId}/`

  if (!cleanKey || !isSafeObjectKey(cleanKey) || !cleanKey.startsWith(expectedPrefix)) {
    return {
      valid: false,
      reason: 'Key aset pengiriman R2 tidak sesuai dengan pesanan ini.',
      isSecurityViolation: true,
    }
  }

  const fileSegment = cleanKey.slice(expectedPrefix.length)
  if (!fileSegment || fileSegment.includes('/')) {
    return {
      valid: false,
      reason: 'Path file pengiriman R2 tidak valid.',
      isSecurityViolation: true,
    }
  }

  const dotIdx = fileSegment.lastIndexOf('.')
  const ext = dotIdx >= 0 ? fileSegment.slice(dotIdx).toLowerCase() : ''

  if (params.subPurpose === 'delivery_preview') {
    if (ext !== '.webp') {
      return {
        valid: false,
        reason: 'Preview desain harus berformat WebP.',
        isSecurityViolation: false,
      }
    }
    return { valid: true }
  }

  if (!ALLOWED_DELIVERY_FINAL_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      reason: 'Format file final harus PDF, ZIP, WebP, JPG, PNG, atau AVIF.',
      isSecurityViolation: false,
    }
  }

  return { valid: true }
}

/** Extracts a readable display filename from a scoped R2 object key, stripping generated UUID prefixes. */
export function extractDeliveryFileName(objectKey: string): string {
  const clean = objectKey.trim()
  const lastSlash = clean.lastIndexOf('/')
  const rawName = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean
  if (!rawName) return 'file-desain'

  const fullUuidMatch = rawName.match(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(.+)$/i,
  )
  if (fullUuidMatch?.[1]) {
    return fullUuidMatch[1]
  }

  const shortHexMatch = rawName.match(/^[0-9a-f]{8,}-(.+)$/i)
  if (shortHexMatch?.[1]) {
    return shortHexMatch[1]
  }

  return rawName
}

/** Computes deadline timestamp (`workStartedAt + durationDays * 24h`) per `FR-15`. */
export function computeOrderDeadline(
  startedAt: Date,
  durationDays: number,
): Date {
  return new Date(startedAt.getTime() + durationDays * DAY_MS)
}

export interface RevisionQuotaState {
  revisionsUsed: number
  freeRevisions: number | null
  paidRevisionsGranted: number
  maxRevisions: number | null
  remaining: number | null
  isExhausted: boolean
  summaryLabel: string
}

/** Summarizes current revision usage against offer free revision cap plus paid extra revisions. */
export function resolveRevisionQuotaState(params: {
  revisionsUsed: number
  maxRevisions: number | null
  paidRevisionsGranted?: number
}): RevisionQuotaState {
  const used = Math.max(0, params.revisionsUsed)
  const paid = Math.max(0, Math.trunc(params.paidRevisionsGranted ?? 0))

  if (params.maxRevisions === null) {
    return {
      revisionsUsed: used,
      freeRevisions: null,
      paidRevisionsGranted: paid,
      maxRevisions: null,
      remaining: null,
      isExhausted: false,
      summaryLabel:
        used > 0
          ? `Revisi terpakai: ${used} (fleksibel sesuai diskusi)`
          : 'Revisi fleksibel sesuai diskusi',
    }
  }

  const free = Math.max(0, params.maxRevisions)
  const totalMax = free + paid
  const remaining = Math.max(0, totalMax - used)
  const isExhausted = used >= totalMax
  const breakdownSuffix =
    paid > 0 ? ` (${free} gratis + ${paid} berbayar)` : ''

  return {
    revisionsUsed: used,
    freeRevisions: free,
    paidRevisionsGranted: paid,
    maxRevisions: totalMax,
    remaining,
    isExhausted,
    summaryLabel: isExhausted
      ? `Kuota revisi habis (${used} dari ${totalMax} terpakai${breakdownSuffix ? `, ${free} gratis + ${paid} berbayar` : ''})`
      : `Revisi terpakai: ${used} dari ${totalMax}${breakdownSuffix}`,
  }
}

/** Computes the next sequential delivery `versionNumber` and human-readable `versionLabel` (`v1`, `v2`, `Final`). */
export function resolveNextVersionMeta(
  existingVersions: readonly { versionNumber: number }[],
  markAsFinal = false,
): { versionNumber: number; versionLabel: string } {
  let maxVersion = 0
  for (const item of existingVersions) {
    if (item.versionNumber > maxVersion) {
      maxVersion = item.versionNumber
    }
  }
  const versionNumber = maxVersion + 1
  return {
    versionNumber,
    versionLabel: markAsFinal ? 'Final' : `v${versionNumber}`,
  }
}
