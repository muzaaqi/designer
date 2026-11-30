import { createServerFn } from '@tanstack/react-start'
import {
  privateAssetUrlInputSchema,
  requestUploadUrlInputSchema,
} from '@/lib/schema/media'

/** Client-safe server function issuing a scoped R2 Presigned PUT URL for direct browser uploads. */
export const requestUploadUrlFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => requestUploadUrlInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { AuthError } = await import('@/server/services/auth-guard.ts')
    const { MediaServiceError, requestUploadUrl } = await import(
      '@/server/services/media.ts'
    )

    try {
      return await requestUploadUrl(getRequestHeaders(), data)
    } catch (err) {
      if (err instanceof AuthError || err instanceof MediaServiceError) {
        throw new Error(err.message)
      }
      throw new Error('Gagal menyiapkan tautan unggahan R2.')
    }
  })

/** Client-safe server function issuing an authorized Presigned GET URL for private assets. */
export const getPrivateAssetUrlFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => privateAssetUrlInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { AuthError } = await import('@/server/services/auth-guard.ts')
    const { MediaServiceError, getPrivateAssetUrl } = await import(
      '@/server/services/media.ts'
    )

    try {
      return await getPrivateAssetUrl(getRequestHeaders(), data)
    } catch (err) {
      if (err instanceof AuthError || err instanceof MediaServiceError) {
        throw new Error(err.message)
      }
      throw new Error('Gagal membuat tautan akses file privat.')
    }
  })
