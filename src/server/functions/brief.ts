import { createServerFn } from '@tanstack/react-start'
import { briefSubmissionSchema } from '@/lib/schema/brief'
import { publicDesignerIdSchema } from '@/lib/schema/profile'

async function rethrowBriefDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { BriefError } = await import('@/server/services/brief.ts')
  if (err instanceof AuthError || err instanceof BriefError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Pengiriman brief belum berhasil diproses. Coba ulangi sebentar lagi.',
  )
}

export const getBriefBuilderInitFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => publicDesignerIdSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getBriefBuilderInit } = await import('@/server/services/brief.ts')
    try {
      return await getBriefBuilderInit(getRequestHeaders(), data)
    } catch (err) {
      return rethrowBriefDomainError(err)
    }
  })

export const submitBriefApplicationFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => briefSubmissionSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { submitBriefApplication } = await import(
      '@/server/services/brief.ts'
    )
    try {
      return await submitBriefApplication(getRequestHeaders(), data)
    } catch (err) {
      return rethrowBriefDomainError(err)
    }
  })
