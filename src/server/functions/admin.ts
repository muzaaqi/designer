import { createServerFn } from '@tanstack/react-start'
import {
  adminDeletePortfolioItemInputSchema,
  adminDeleteReviewInputSchema,
  adminUpdateUserRoleInputSchema,
} from '@/lib/schema/admin'

async function rethrowAdminDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { AdminError } = await import('@/server/services/admin.ts')
  if (err instanceof AuthError || err instanceof AdminError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Operasi panel admin belum berhasil diproses. Coba ulangi sebentar lagi.',
  )
}

export const getAdminDashboardDataFn = createServerFn({
  method: 'GET',
}).handler(async () => {
  const { getRequestHeaders } = await import('@tanstack/react-start/server')
  const { getAdminDashboardData } = await import('@/server/services/admin.ts')
  try {
    return await getAdminDashboardData(getRequestHeaders())
  } catch (err) {
    return rethrowAdminDomainError(err)
  }
})

export const updateUserRoleByAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => adminUpdateUserRoleInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { updateUserRoleByAdmin } = await import('@/server/services/admin.ts')
    try {
      return await updateUserRoleByAdmin(getRequestHeaders(), data)
    } catch (err) {
      return rethrowAdminDomainError(err)
    }
  })

export const deleteReviewByAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => adminDeleteReviewInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { deleteReviewByAdmin } = await import('@/server/services/admin.ts')
    try {
      return await deleteReviewByAdmin(getRequestHeaders(), data)
    } catch (err) {
      return rethrowAdminDomainError(err)
    }
  })

export const deletePortfolioItemByAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => adminDeletePortfolioItemInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { deletePortfolioItemByAdmin } = await import(
      '@/server/services/admin.ts'
    )
    try {
      return await deletePortfolioItemByAdmin(getRequestHeaders(), data)
    } catch (err) {
      return rethrowAdminDomainError(err)
    }
  })
