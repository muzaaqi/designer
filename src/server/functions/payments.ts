import { createServerFn } from '@tanstack/react-start'
import {
  createOrderPaymentInputSchema,
  createRevisionAddonPaymentInputSchema,
  reconcileOrderPaymentInputSchema,
  reconcileRevisionAddonPaymentInputSchema,
} from '@/lib/schema/payments'

async function rethrowPaymentDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { PaymentError } = await import('@/server/services/payments.ts')
  if (err instanceof AuthError || err instanceof PaymentError) {
    throw new Error(err.message)
  }
  throw new Error(
    'Operasi pembayaran belum berhasil diproses. Coba ulangi sebentar lagi.',
  )
}

export const getOrderPaymentSummaryFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => reconcileOrderPaymentInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getOrderPaymentSummary } = await import(
      '@/server/services/payments.ts'
    )
    try {
      return await getOrderPaymentSummary(getRequestHeaders(), {
        orderId: data.orderId,
        reconcile: data.reconcile,
      })
    } catch (err) {
      return rethrowPaymentDomainError(err)
    }
  })

export const createOrReuseOrderPaymentFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => createOrderPaymentInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { createOrReuseOrderPayment } = await import(
      '@/server/services/payments.ts'
    )
    try {
      return await createOrReuseOrderPayment(getRequestHeaders(), data)
    } catch (err) {
      return rethrowPaymentDomainError(err)
    }
  })

export const reconcileOrderPaymentFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => createOrderPaymentInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getOrderPaymentSummary } = await import(
      '@/server/services/payments.ts'
    )
    try {
      return await getOrderPaymentSummary(getRequestHeaders(), {
        orderId: data.orderId,
        reconcile: true,
        forceReconcile: true,
      })
    } catch (err) {
      return rethrowPaymentDomainError(err)
    }
  })

export const createOrReuseRevisionAddonPaymentFn = createServerFn({
  method: 'POST',
})
  .validator((data: unknown) =>
    createRevisionAddonPaymentInputSchema.parse(data),
  )
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { createOrReuseRevisionAddonPayment } = await import(
      '@/server/services/payments.ts'
    )
    try {
      return await createOrReuseRevisionAddonPayment(getRequestHeaders(), data)
    } catch (err) {
      return rethrowPaymentDomainError(err)
    }
  })

export const reconcileRevisionAddonPaymentFn = createServerFn({
  method: 'POST',
})
  .validator((data: unknown) =>
    reconcileRevisionAddonPaymentInputSchema.parse(data),
  )
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { reconcileRevisionAddonPayment } = await import(
      '@/server/services/payments.ts'
    )
    try {
      return await reconcileRevisionAddonPayment(getRequestHeaders(), data)
    } catch (err) {
      return rethrowPaymentDomainError(err)
    }
  })
