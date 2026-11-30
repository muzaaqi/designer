import { createServerFn } from '@tanstack/react-start'
import {
  approveOrderDesignInputSchema,
  requestOrderRevisionInputSchema,
  startOrderWorkInputSchema,
  submitDeliveryVersionInputSchema,
  submitOrderReviewInputSchema,
} from '@/lib/schema/deliveries'

async function rethrowDeliveryDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { OrderError } = await import('@/server/services/orders.ts')
  if (err instanceof AuthError || err instanceof OrderError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Operasi pengiriman atau ulasan pesanan belum berhasil diproses. Coba ulangi sebentar lagi.',
  )
}

export const startOrderWorkFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => startOrderWorkInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { startOrderWork } = await import('@/server/services/deliveries.ts')
    try {
      return await startOrderWork(getRequestHeaders(), data)
    } catch (err) {
      return rethrowDeliveryDomainError(err)
    }
  })

export const submitDeliveryVersionFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => submitDeliveryVersionInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { submitDeliveryVersion } = await import(
      '@/server/services/deliveries.ts'
    )
    try {
      return await submitDeliveryVersion(getRequestHeaders(), data)
    } catch (err) {
      return rethrowDeliveryDomainError(err)
    }
  })

export const requestOrderRevisionFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => requestOrderRevisionInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { requestOrderRevision } = await import(
      '@/server/services/deliveries.ts'
    )
    try {
      return await requestOrderRevision(getRequestHeaders(), data)
    } catch (err) {
      return rethrowDeliveryDomainError(err)
    }
  })

export const approveOrderDesignFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => approveOrderDesignInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { approveOrderDesign } = await import(
      '@/server/services/deliveries.ts'
    )
    try {
      return await approveOrderDesign(getRequestHeaders(), data)
    } catch (err) {
      return rethrowDeliveryDomainError(err)
    }
  })

export const submitOrderReviewFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => submitOrderReviewInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { submitOrderReview } = await import(
      '@/server/services/deliveries.ts'
    )
    try {
      return await submitOrderReview(getRequestHeaders(), data)
    } catch (err) {
      return rethrowDeliveryDomainError(err)
    }
  })
