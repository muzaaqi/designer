import { createServerFn } from '@tanstack/react-start'
import {
  exploreFiltersSchema,
  exploreSearchSchema,
} from '@/lib/schema/explore'

async function rethrowExploreDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { ExploreError } = await import('@/server/services/explore.ts')
  if (err instanceof AuthError || err instanceof ExploreError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Data pencarian belum bisa dimuat. Coba muat ulang sebentar lagi.',
  )
}

export const getExploreDesignersFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => exploreFiltersSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { getExploreDesigners } = await import(
      '@/server/services/explore.ts'
    )
    try {
      return await getExploreDesigners(data)
    } catch (err) {
      return rethrowExploreDomainError(err)
    }
  })

export const getExploreInspirationsFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => exploreFiltersSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getExploreInspirations } = await import(
      '@/server/services/explore.ts'
    )
    try {
      return await getExploreInspirations(getRequestHeaders(), data)
    } catch (err) {
      return rethrowExploreDomainError(err)
    }
  })

export const getClientFavoritesFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => exploreFiltersSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getClientFavorites } = await import(
      '@/server/services/explore.ts'
    )
    try {
      return await getClientFavorites(getRequestHeaders(), data)
    } catch (err) {
      return rethrowExploreDomainError(err)
    }
  })

export const getExplorePageDataFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => exploreSearchSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getExplorePageData } = await import(
      '@/server/services/explore.ts'
    )
    try {
      return await getExplorePageData(getRequestHeaders(), data)
    } catch (err) {
      return rethrowExploreDomainError(err)
    }
  })
