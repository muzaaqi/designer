import { createServerFn } from '@tanstack/react-start'
import { onboardingRequestSchema } from '@/lib/schema/auth'

/** Client-safe server function reading the authenticated user session. */
export const getSessionUserFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getSessionUser } = await import('@/server/services/auth-guard.ts')
    return getSessionUser(getRequestHeaders())
  },
)

/** Client-safe server function finalizing one-time onboarding role selection. */
export const completeOnboardingFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => onboardingRequestSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { AuthError, completeOnboarding } = await import(
      '@/server/services/auth-guard.ts'
    )

    try {
      return await completeOnboarding(getRequestHeaders(), data)
    } catch (err) {
      if (err instanceof AuthError) {
        throw new Error(err.message)
      }
      throw new Error(
        'Gagal menyimpan peran akun. Periksa koneksi lalu coba lagi.',
      )
    }
  })
