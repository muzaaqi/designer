import {
  compressImageToWebp,
  uploadFileToPresignedPutUrl,
} from '@/lib/media/image-compress'
import type { CompressedWebpResult } from '@/lib/media/image-compress'
import {
  MAX_DOC_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  MEDIA_ALLOWED_DOC_MIMES,
  MEDIA_ALLOWED_IMAGE_MIMES,
  normalizeUploadedDocumentMime,
} from '@/lib/schema/media'
import type { UploadUrlResult } from '@/lib/schema/media'
import { requestUploadUrlFn } from '@/server/functions/media'

export interface StagedDeliveryPreview {
  objectKey: string
  fileName: string
  mimeType: string
  sizeBytes: number
  localPreviewUrl: string | null
}

export interface StagedDeliveryFinalFile {
  objectKey: string
  fileName: string
  mimeType: string
  sizeBytes: number
}

export interface DeliveryUploadDeps {
  compressToWebp?: (file: File) => Promise<CompressedWebpResult>
  requestUploadUrl?: (input: {
    purpose: 'delivery_preview' | 'delivery_final'
    orderId: string
    fileName: string
    mimeType: string
    sizeBytes: number
  }) => Promise<UploadUrlResult>
  putBlobToR2?: (params: {
    uploadUrl: string
    blob: Blob
    mimeType: string
  }) => Promise<void>
}

/** Revokes an object URL created for staged preview thumbnails to prevent memory leaks. */
export function revokeStagedPreviewUrl(url: string | null | undefined): void {
  if (!url) return
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url)
  }
}

/**
 * Compresses a design preview render to WebP in browser and uploads it to R2
 * under `delivery_preview` via Presigned PUT URL (`AGENTS.md` Rule 7, `FR-16`).
 */
export async function uploadDeliveryPreviewImage(params: {
  orderId: string
  file: File
  deps?: DeliveryUploadDeps
}): Promise<StagedDeliveryPreview> {
  const cleanOrderId = params.orderId.trim()
  if (!cleanOrderId) {
    throw new Error('ID pesanan tidak valid untuk mengunggah preview desain.')
  }

  const normalizedMime = params.file.type.trim().toLowerCase()
  const allowedImages: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES
  if (!allowedImages.includes(normalizedMime)) {
    throw new Error('Preview desain harus berformat WebP, JPG, PNG, atau AVIF.')
  }

  const compress =
    params.deps?.compressToWebp ??
    ((target: File) =>
      compressImageToWebp(target, { maxDimension: 1920, quality: 0.85 }))
  const compressed = await compress(params.file)
  if (
    compressed.blob.size <= 0 ||
    compressed.blob.size > MAX_IMAGE_UPLOAD_BYTES
  ) {
    throw new Error('Ukuran gambar preview setelah kompresi maksimal 10 MB.')
  }

  let localPreviewUrl: string | null = null
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    localPreviewUrl = URL.createObjectURL(compressed.blob)
  }

  const signPut =
    params.deps?.requestUploadUrl ??
    ((input) =>
      requestUploadUrlFn({
        data: input,
      }))

  let signed: UploadUrlResult
  try {
    signed = await signPut({
      purpose: 'delivery_preview',
      orderId: cleanOrderId,
      fileName: compressed.file.name,
      mimeType: compressed.mimeType,
      sizeBytes: compressed.blob.size,
    })
  } catch (err) {
    revokeStagedPreviewUrl(localPreviewUrl)
    throw err
  }

  const putBlob = params.deps?.putBlobToR2 ?? uploadFileToPresignedPutUrl
  try {
    await putBlob({
      uploadUrl: signed.uploadUrl,
      blob: compressed.blob,
      mimeType: compressed.mimeType,
    })
  } catch (err) {
    revokeStagedPreviewUrl(localPreviewUrl)
    throw err
  }

  return {
    objectKey: signed.objectKey,
    fileName: compressed.file.name,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.blob.size,
    localPreviewUrl,
  }
}

/**
 * Uploads an original full-resolution / PDF / ZIP deliverable untouched directly to R2
 * under `delivery_final` via Presigned PUT URL (`AGENTS.md` Rule 7, `FR-16`).
 */
export async function uploadDeliveryFinalFile(params: {
  orderId: string
  file: File
  deps?: DeliveryUploadDeps
}): Promise<StagedDeliveryFinalFile> {
  const cleanOrderId = params.orderId.trim()
  if (!cleanOrderId) {
    throw new Error('ID pesanan tidak valid untuk mengunggah file final.')
  }

  const normalizedMime = normalizeUploadedDocumentMime(
    params.file.name,
    params.file.type,
  )
  const allowedDocs: readonly string[] = MEDIA_ALLOWED_DOC_MIMES
  if (!allowedDocs.includes(normalizedMime)) {
    throw new Error(
      'Format file final harus PDF, ZIP, atau gambar beresolusi penuh (PNG/JPG/WebP/AVIF).',
    )
  }

  if (params.file.size <= 0 || params.file.size > MAX_DOC_UPLOAD_BYTES) {
    throw new Error('Ukuran file final maksimal 25 MB per file.')
  }

  const signPut =
    params.deps?.requestUploadUrl ??
    ((input) =>
      requestUploadUrlFn({
        data: input,
      }))

  const signed = await signPut({
    purpose: 'delivery_final',
    orderId: cleanOrderId,
    fileName: params.file.name,
    mimeType: normalizedMime,
    sizeBytes: params.file.size,
  })

  const putBlob = params.deps?.putBlobToR2 ?? uploadFileToPresignedPutUrl
  await putBlob({
    uploadUrl: signed.uploadUrl,
    blob: params.file,
    mimeType: normalizedMime,
  })

  return {
    objectKey: signed.objectKey,
    fileName: params.file.name,
    mimeType: normalizedMime,
    sizeBytes: params.file.size,
  }
}
