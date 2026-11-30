import { createServerFn } from '@tanstack/react-start'
import {
  clientOfferDecisionSchema,
  declineOrderInputSchema,
  orderIdParamSchema,
  sendOfferInputSchema,
} from '@/lib/schema/orders'

async function rethrowOrderDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { OrderError } = await import('@/server/services/orders.ts')
  if (err instanceof AuthError || err instanceof OrderError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Operasi pesanan belum berhasil diproses. Coba ulangi sebentar lagi.',
  )
}

export const getOrdersHubFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getOrdersHub } = await import('@/server/services/orders.ts')
    try {
      return await getOrdersHub(getRequestHeaders())
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  },
)

export const getOrderDetailFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => orderIdParamSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getOrderDetail } = await import('@/server/services/orders.ts')
    try {
      return await getOrderDetail(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })

export const sendOfferFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => sendOfferInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { sendOffer } = await import('@/server/services/orders.ts')
    try {
      return await sendOffer(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })

export const declineOrderFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => declineOrderInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { declineOrder } = await import('@/server/services/orders.ts')
    try {
      return await declineOrder(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })

export const acceptOfferFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => clientOfferDecisionSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { acceptOffer } = await import('@/server/services/orders.ts')
    try {
      return await acceptOffer(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })

export const rejectOfferFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => clientOfferDecisionSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { rejectOffer } = await import('@/server/services/orders.ts')
    try {
      return await rejectOffer(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })

export const cancelOrderFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => orderIdParamSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { cancelOrder } = await import('@/server/services/orders.ts')
    try {
      return await cancelOrder(getRequestHeaders(), data)
    } catch (err) {
      return rethrowOrderDomainError(err)
    }
  })
