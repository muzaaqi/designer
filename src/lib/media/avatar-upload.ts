import {
  compressImageToWebp,
  uploadFileToPresignedPutUrl,
} from '@/lib/media/image-compress'
import type { CompressedWebpResult } from '@/lib/media/image-compress'
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MEDIA_ALLOWED_IMAGE_MIMES,
} from '@/lib/schema/media'
import type { UploadUrlResult } from '@/lib/schema/media'
import { requestUploadUrlFn } from '@/server/functions/media'

export interface UploadedAvatarResult {
  publicUrl: string
  objectKey: string
  mimeType: string
  sizeBytes: number
}

export interface AvatarUploadDeps {
  compressToWebp?: (file: File) => Promise<CompressedWebpResult>
  requestUploadUrl?: (input: {
    purpose: 'avatar'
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
 * Compresses a selected profile image to WebP in the browser and uploads it directly
 * to Cloudflare R2 via an authorized Presigned PUT URL (`AGENTS.md` Rule 7).
 */
export async function uploadProfileAvatar(params: {
  file: File
  deps?: AvatarUploadDeps
}): Promise<UploadedAvatarResult> {
  const { file, deps } = params
  const normalizedMime = file.type.trim().toLowerCase()
  const allowedMimes: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES

  if (!allowedMimes.includes(normalizedMime)) {
    throw new Error('Format foto profil harus WebP, JPG, PNG, atau AVIF.')
  }

  const compress =
    deps?.compressToWebp ??
    ((target: File) =>
      compressImageToWebp(target, { maxDimension: 512, quality: 0.85 }))
  const compressed = await compress(file)

  if (
    compressed.blob.size <= 0 ||
    compressed.blob.size > MAX_IMAGE_UPLOAD_BYTES
  ) {
    throw new Error('Ukuran foto profil setelah kompresi WebP melebihi 10 MB.')
  }

  const signPut =
    deps?.requestUploadUrl ??
    ((input) =>
      requestUploadUrlFn({
        data: input,
      }))
  const signed = await signPut({
    purpose: 'avatar',
    fileName: compressed.file.name,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.blob.size,
  })

  const putBlob = deps?.putBlobToR2 ?? uploadFileToPresignedPutUrl
  await putBlob({
    uploadUrl: signed.uploadUrl,
    blob: compressed.blob,
    mimeType: compressed.mimeType,
  })

  if (!signed.publicUrl) {
    throw new Error(
      'R2_PUBLIC_URL belum aktif di server sehingga tautan foto profil publik belum dapat dibuat.',
    )
  }

  return {
    publicUrl: signed.publicUrl,
    objectKey: signed.objectKey,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.blob.size,
  }
}
