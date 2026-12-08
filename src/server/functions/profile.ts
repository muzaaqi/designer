import { createServerFn } from '@tanstack/react-start'
import {
  designerProfileInputSchema,
  favoriteToggleSchema,
} from '@/lib/schema/domain'
import {
  clientProfileUpdateInputSchema,
  portfolioItemIdSchema,
  portfolioWorkCreateSchema,
  portfolioWorkUpdateSchema,
  publicDesignerIdSchema,
} from '@/lib/schema/profile'

async function rethrowProfileDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { ProfileError } = await import('@/server/services/profile.ts')
  if (err instanceof AuthError || err instanceof ProfileError) {
    throw new Error(err.message)
  }
  throw new Error('Operasi profil gagal diproses. Coba lagi sebentar lagi.')
}

export const getMyProfileFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getMyProfile } = await import('@/server/services/profile.ts')
    try {
      return await getMyProfile(getRequestHeaders())
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  },
)

export const updateDesignerProfileFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => designerProfileInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { updateDesignerProfile } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await updateDesignerProfile(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const updateClientProfileFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => clientProfileUpdateInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { updateClientProfile } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await updateClientProfile(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const createPortfolioItemFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => portfolioWorkCreateSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { createPortfolioItem } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await createPortfolioItem(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const updatePortfolioItemFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => portfolioWorkUpdateSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { updatePortfolioItem } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await updatePortfolioItem(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const deletePortfolioItemFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => portfolioItemIdSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { deletePortfolioItem } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await deletePortfolioItem(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const setCoverPortfolioItemFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => portfolioItemIdSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { setCoverPortfolioItem } = await import(
      '@/server/services/profile.ts'
    )
    try {
      return await setCoverPortfolioItem(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })

export const refreshDesignerPresenceFn = createServerFn({
  method: 'POST',
}).handler(async () => {
  const { getRequestHeaders } = await import('@tanstack/react-start/server')
  const { refreshDesignerPresence } = await import(
    '@/server/services/profile.ts'
  )
  try {
    return await refreshDesignerPresence(getRequestHeaders())
  } catch (err) {
    return rethrowProfileDomainError(err)
  }
})

export const getPublicDesignerProfileFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => publicDesignerIdSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getPublicDesignerProfile } = await import(
      '@/server/services/profile.ts'
    )
    return getPublicDesignerProfile(getRequestHeaders(), data)
  })

export const toggleFavoriteFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => favoriteToggleSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { toggleFavorite } = await import('@/server/services/profile.ts')
    try {
      return await toggleFavorite(getRequestHeaders(), data)
    } catch (err) {
      return rethrowProfileDomainError(err)
    }
  })
