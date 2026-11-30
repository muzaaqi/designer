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

export interface StagedChatAttachment {
  kind: 'image' | 'file'
  attachmentKey: string
  attachmentName: string
  attachmentMime: string
  attachmentSize: number
  localPreviewUrl?: string | null
}

export interface ChatUploadDeps {
  compressToWebp?: (file: File) => Promise<CompressedWebpResult>
  requestUploadUrl?: (input: {
    purpose: 'chat_image' | 'chat_file'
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

/**
 * Uploads a chat attachment directly to Cloudflare R2 via Presigned PUT URL (`AGENTS.md` Rule 7).
 * Images (`kind: 'image'`) are browser-compressed to WebP; files (`kind: 'file'`) are uploaded untouched.
 */
export async function uploadChatAttachment(params: {
  orderId: string
  file: File
  kind: 'image' | 'file'
  deps?: ChatUploadDeps
}): Promise<StagedChatAttachment> {
  const { orderId, file, kind, deps } = params
  const cleanOrderId = orderId.trim()
  if (!cleanOrderId) {
    throw new Error('ID pesanan tidak valid untuk mengunggah lampiran.')
  }

  const normalizedMime =
    kind === 'image'
      ? file.type.trim().toLowerCase()
      : normalizeUploadedDocumentMime(file.name, file.type)
  const allowedImages: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES
  const allowedDocs: readonly string[] = MEDIA_ALLOWED_DOC_MIMES

  if (kind === 'image') {
    if (!allowedImages.includes(normalizedMime)) {
      throw new Error(
        'Format gambar chat harus WebP, JPG, PNG, atau AVIF.',
      )
    }
  } else {
    if (!allowedDocs.includes(normalizedMime)) {
      throw new Error(
        'Format dokumen chat harus PDF, ZIP, atau gambar yang didukung.',
      )
    }
    if (file.size <= 0 || file.size > MAX_DOC_UPLOAD_BYTES) {
      throw new Error('Ukuran dokumen atau arsip chat maksimal 25 MB.')
    }
  }

  const compress =
    deps?.compressToWebp ??
    ((target: File) =>
      compressImageToWebp(target, { maxDimension: 1600, quality: 0.85 }))

  let uploadBlob: Blob
  let uploadName: string
  let uploadMime: string
  let localPreviewUrl: string | null = null

  if (kind === 'image') {
    const compressed = await compress(file)
    if (compressed.blob.size <= 0 || compressed.blob.size > MAX_IMAGE_UPLOAD_BYTES) {
      throw new Error('Ukuran gambar setelah kompresi WebP melebihi 10 MB.')
    }
    uploadBlob = compressed.blob
    uploadName = compressed.file.name
    uploadMime = compressed.mimeType
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      localPreviewUrl = URL.createObjectURL(compressed.blob)
    }
  } else {
    uploadBlob = file
    uploadName = file.name
    uploadMime = normalizedMime
  }

  const purpose = kind === 'image' ? 'chat_image' : 'chat_file'
  const signPut =
    deps?.requestUploadUrl ??
    ((input) =>
      requestUploadUrlFn({
        data: input,
      }))

  const signed = await signPut({
    purpose,
    orderId: cleanOrderId,
    fileName: uploadName,
    mimeType: uploadMime,
    sizeBytes: uploadBlob.size,
  })

  const putBlob = deps?.putBlobToR2 ?? uploadFileToPresignedPutUrl
  try {
    await putBlob({
      uploadUrl: signed.uploadUrl,
      blob: uploadBlob,
      mimeType: uploadMime,
    })
  } catch (err) {
    if (localPreviewUrl && typeof URL !== 'undefined') {
      URL.revokeObjectURL(localPreviewUrl)
    }
    throw err
  }

  return {
    kind,
    attachmentKey: signed.objectKey,
    attachmentName: uploadName,
    attachmentMime: uploadMime,
    attachmentSize: uploadBlob.size,
    localPreviewUrl,
  }
}
