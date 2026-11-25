import { createServerFn } from '@tanstack/react-start'

export const getLandingData = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getLandingDataLogic } = await import(
      '@/server/services/landing.ts'
    )
    return getLandingDataLogic()
  },
)
