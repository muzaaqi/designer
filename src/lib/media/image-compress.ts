import { MEDIA_ALLOWED_IMAGE_MIMES } from '@/lib/schema/media'

export interface CompressedWebpResult {
  file: File
  blob: Blob
  width: number
  height: number
  mimeType: 'image/webp'
}

/** Calculates target pixel dimensions capping the longest edge without upscaling small images. */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension = 1600,
): { width: number; height: number } {
  if (width <= 0 || height <= 0 || maxDimension <= 0) {
    throw new Error('Dimensi gambar harus lebih besar dari nol.')
  }

  const longestEdge = Math.max(width, height)
  if (longestEdge <= maxDimension) {
    return {
      width: Math.round(width),
      height: Math.round(height),
    }
  }

  const ratio = maxDimension / longestEdge
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

/** Replaces any existing file extension with `.webp`. */
export function replaceFileExtensionWithWebp(fileName: string): string {
  const trimmed = fileName.trim() || 'image'
  const stripped = trimmed.replace(/\.[^/.]+$/, '')
  return `${stripped || 'image'}.webp`
}

async function decodeImageDimensions(file: File): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, targetW: number, targetH: number) => void
  cleanup: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, targetW, targetH) => {
        ctx.drawImage(bitmap, 0, 0, targetW, targetH)
      },
      cleanup: () => {
        bitmap.close()
      },
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () =>
        reject(new Error('File gambar tidak dapat dibaca oleh browser.'))
      element.src = objectUrl
    })

    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, targetW, targetH) => {
        ctx.drawImage(img, 0, 0, targetW, targetH)
      },
      cleanup: () => {
        URL.revokeObjectURL(objectUrl)
      },
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

/** Pre-compresses and converts portfolio/preview images to WebP directly in the browser (`AGENTS.md` Rule 7). */
export async function compressImageToWebp(
  file: File,
  options?: { maxDimension?: number; quality?: number },
): Promise<CompressedWebpResult> {
  const mimeType = file.type.trim().toLowerCase()
  const allowed: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES
  if (!allowed.includes(mimeType)) {
    throw new Error('Format gambar harus JPG, PNG, WebP, atau AVIF.')
  }

  if (typeof document === 'undefined') {
    throw new Error('Kompresi gambar hanya tersedia di browser.')
  }

  const maxDimension = options?.maxDimension ?? 1600
  const quality = options?.quality ?? 0.85

  const decoded = await decodeImageDimensions(file)
  try {
    const target = computeScaledDimensions(
      decoded.width,
      decoded.height,
      maxDimension,
    )

    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Canvas browser gagal menyiapkan kompresi gambar.')
    }

    decoded.draw(ctx, target.width, target.height)

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/webp', quality)
    })

    if (!blob || blob.size <= 0) {
      throw new Error('Gagal mengonversi gambar ke format WebP.')
    }

    const webpFile = new File(
      [blob],
      replaceFileExtensionWithWebp(file.name),
      {
        type: 'image/webp',
      },
    )

    return {
      file: webpFile,
      blob,
      width: target.width,
      height: target.height,
      mimeType: 'image/webp',
    }
  } finally {
    decoded.cleanup()
  }
}

/** Uploads a file blob directly to Cloudflare R2 via an authorized Presigned PUT URL. */
export async function uploadFileToPresignedPutUrl(params: {
  uploadUrl: string
  blob: Blob
  mimeType: string
}): Promise<void> {
  const response = await fetch(params.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': params.mimeType,
    },
    body: params.blob,
  })

  if (!response.ok) {
    throw new Error(
      `Gagal mengunggah file ke penyimpanan R2 (status ${response.status}). Pastikan konfigurasi CORS bucket aktif.`,
    )
  }
}
