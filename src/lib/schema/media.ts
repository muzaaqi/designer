import { z } from 'zod'

/** Supported Cloudflare R2 upload buckets/prefixes across the marketplace workflow. */
export const MEDIA_UPLOAD_PURPOSES = [
  'portfolio',
  'avatar',
  'brief_photo',
  'brief_sketch',
  'chat_image',
  'chat_file',
  'delivery_preview',
  'delivery_final',
] as const
export const mediaUploadPurposeSchema = z.enum(MEDIA_UPLOAD_PURPOSES)
export type MediaUploadPurpose = z.infer<typeof mediaUploadPurposeSchema>

export const MEDIA_ALLOWED_IMAGE_MIMES = [
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/avif',
] as const

export const MEDIA_ALLOWED_DOC_MIMES = [
  ...MEDIA_ALLOWED_IMAGE_MIMES,
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
] as const

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_DOC_UPLOAD_BYTES = 25 * 1024 * 1024

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
}

const ORDER_SCOPED_PURPOSES = new Set<MediaUploadPurpose>([
  'chat_image',
  'chat_file',
  'delivery_preview',
  'delivery_final',
])

const DOCUMENT_ALLOWED_PURPOSES = new Set<MediaUploadPurpose>([
  'brief_sketch',
  'chat_file',
  'delivery_final',
])

/** Validated client request payload to obtain a scoped R2 Presigned PUT URL. */
export const requestUploadUrlInputSchema = z
  .object({
    purpose: mediaUploadPurposeSchema,
    fileName: z.string().trim().min(1).max(255),
    mimeType: z
      .string()
      .trim()
      .min(1)
      .transform((val) => val.toLowerCase()),
    sizeBytes: z.number().int().positive(),
    orderId: z.string().trim().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    const allowsDocs = DOCUMENT_ALLOWED_PURPOSES.has(data.purpose)
    const allowedMimes: readonly string[] = allowsDocs
      ? MEDIA_ALLOWED_DOC_MIMES
      : MEDIA_ALLOWED_IMAGE_MIMES
    const maxBytes = allowsDocs ? MAX_DOC_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES

    if (!allowedMimes.includes(data.mimeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mimeType'],
        message: allowsDocs
          ? 'Tipe file harus gambar (WebP/JPG/PNG/AVIF), PDF, atau ZIP.'
          : 'Tipe gambar harus WebP, JPG, PNG, atau AVIF.',
      })
    }

    if (data.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizeBytes'],
        message: allowsDocs
          ? 'Ukuran file maksimal 25 MB.'
          : 'Ukuran gambar maksimal 10 MB.',
      })
    }

    if (ORDER_SCOPED_PURPOSES.has(data.purpose) && !data.orderId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['orderId'],
        message: 'ID pesanan wajib disertakan untuk unggahan dalam pesanan.',
      })
    }
  })

export type RequestUploadUrlInput = z.infer<typeof requestUploadUrlInputSchema>

/** Presigned PUT response returned to the browser. */
export const uploadUrlResultSchema = z.object({
  uploadUrl: z.url({ protocol: /^https?$/ }),
  objectKey: z.string().min(1),
  publicUrl: z.url({ protocol: /^https?$/ }).optional(),
})
export type UploadUrlResult = z.infer<typeof uploadUrlResultSchema>

/** Input payload to obtain an authorized Presigned GET URL for a private R2 object. */
export const privateAssetUrlInputSchema = z.object({
  objectKey: z.string().trim().min(1),
  orderId: z.string().trim().min(1).optional(),
})
export type PrivateAssetUrlInput = z.infer<typeof privateAssetUrlInputSchema>

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) {
      return true
    }
  }
  return false
}

/** Rejects path traversal, backslashes, double slashes, leading slashes, or control characters in R2 keys. */
export function isSafeObjectKey(key: string): boolean {
  if (
    !key ||
    key.startsWith('/') ||
    key.endsWith('/') ||
    key.includes('//') ||
    key.includes('\\') ||
    key.includes('..') ||
    key.toLowerCase().includes('%2e') ||
    hasControlChars(key)
  ) {
    return false
  }
  return true
}

function sanitizeUploadSlug(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? ''
  const withoutExt = leaf.replace(/\.[^/.]+$/, '')
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'file'
}

function sanitizeIdSegment(segment: string, label: string): string {
  if (!segment || /[\\/\s]/.test(segment) || segment.includes('..')) {
    throw new Error(`${label} tidak valid untuk penamaan key R2.`)
  }
  return segment
}

const ZIP_AMBIGUOUS_BROWSER_MIMES = new Set([
  '',
  'application/octet-stream',
  'application/x-zip',
])

/**
 * Normalizes browser-reported MIME types for document uploads, mapping `.zip` archives
 * reported as empty or `application/octet-stream` to `'application/zip'`.
 */
export function normalizeUploadedDocumentMime(
  fileName: string,
  rawMimeType: string,
): string {
  const normalizedMime = rawMimeType.trim().toLowerCase()
  const normalizedName = fileName.trim().toLowerCase()
  if (
    normalizedName.endsWith('.zip') &&
    ZIP_AMBIGUOUS_BROWSER_MIMES.has(normalizedMime)
  ) {
    return 'application/zip'
  }
  return normalizedMime
}

/** Constructs an authoritative, server-scoped R2 object key from validated upload metadata. */
export function buildScopedR2ObjectKey(params: {
  purpose: MediaUploadPurpose
  userId: string
  fileName: string
  mimeType: string
  orderId?: string
  uuid: string
}): string {
  const safeUserId = sanitizeIdSegment(params.userId, 'ID pengguna')
  const normalizedMime = params.mimeType.trim().toLowerCase()
  const ext = MIME_TO_EXTENSION[normalizedMime]
  if (!ext) {
    throw new Error('Tipe MIME unggahan tidak didukung.')
  }

  const slug = sanitizeUploadSlug(params.fileName)
  const leaf = `${params.uuid}-${slug}.${ext}`

  if (params.purpose === 'portfolio') {
    return `portfolio/${safeUserId}/${leaf}`
  }

  if (params.purpose === 'avatar') {
    return `avatars/${safeUserId}/${leaf}`
  }

  if (params.purpose === 'brief_photo' || params.purpose === 'brief_sketch') {
    return `briefs/${safeUserId}/${leaf}`
  }

  const safeOrderId = sanitizeIdSegment(params.orderId ?? '', 'ID pesanan')
  return `orders/${safeOrderId}/${params.purpose}/${safeUserId}/${leaf}`
}
