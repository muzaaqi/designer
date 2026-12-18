import { z } from 'zod'
import {
  orderStatusSchema,
  paymentStatusSchema,
  roomCategorySchema,
} from '@/lib/schema/domain'
import { getPaymentExpiryAt, orderOfferItemSchema } from '@/lib/schema/orders'

export const DOKU_INVOICE_PREFIX = 'DSN'
export const MAX_DOKU_INVOICE_NUMBER_LENGTH = 30
export const DOKU_MAX_DUE_MINUTES = 1440
export const ORDER_PAYMENT_POLL_INTERVAL_MS = 3000
export const ORDER_PAYMENT_MAX_POLL_MS = 120_000

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null
  }
  const parsed = value instanceof Date ? value : new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** Resolves the authoritative 24-hour payment deadline across order, payment, and updatedAt fallback. */
export function resolvePaymentDeadline(params: {
  paymentExpiresAt?: Date | string | null
  orderPaymentExpiresAt?: Date | string | null
  orderUpdatedAt: Date | string
}): Date {
  return (
    toValidDate(params.orderPaymentExpiresAt) ??
    toValidDate(params.paymentExpiresAt) ??
    getPaymentExpiryAt(params.orderUpdatedAt)
  )
}

/** Computes DOKU `payment_due_date` (minutes, clamped to `1..1440`, or `0` once expired). */
export function computeDokuDueMinutes(
  expiresAt: Date | string,
  now: Date = new Date(),
): number {
  const deadline = toValidDate(expiresAt)
  if (!deadline) {
    return 0
  }
  const diffMs = deadline.getTime() - now.getTime()
  if (diffMs <= 0) {
    return 0
  }
  const wholeMinutes = Math.floor(diffMs / 60_000)
  return Math.min(DOKU_MAX_DUE_MINUTES, Math.max(1, wholeMinutes))
}

export const createOrderPaymentInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
})
export type CreateOrderPaymentInput = z.infer<
  typeof createOrderPaymentInputSchema
>

export const createRevisionAddonPaymentInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  addonId: z.string().trim().min(1, 'ID revisi tambahan wajib diisi.'),
})
export type CreateRevisionAddonPaymentInput = z.infer<
  typeof createRevisionAddonPaymentInputSchema
>

export const reconcileRevisionAddonPaymentInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  addonId: z.string().trim().min(1, 'ID revisi tambahan wajib diisi.'),
})
export type ReconcileRevisionAddonPaymentInput = z.infer<
  typeof reconcileRevisionAddonPaymentInputSchema
>

export const createRevisionAddonPaymentResultSchema = z.object({
  orderId: z.string().min(1),
  addonId: z.string().min(1),
  invoiceNumber: z.string().min(1).max(MAX_DOKU_INVOICE_NUMBER_LENGTH),
  paymentUrl: z.url({ protocol: /^https?$/ }),
  amount: z.number().int().positive(),
  expiresAt: z.string().min(1),
  reused: z.boolean(),
})
export type CreateRevisionAddonPaymentResult = z.infer<
  typeof createRevisionAddonPaymentResultSchema
>

export const reconcileOrderPaymentInputSchema = z.object({
  orderId: z.string().trim().min(1, 'ID pesanan wajib diisi.'),
  reconcile: z.boolean().optional().default(false),
})
export type ReconcileOrderPaymentInput = z.infer<
  typeof reconcileOrderPaymentInputSchema
>

export const createOrderPaymentResultSchema = z.object({
  orderId: z.string().min(1),
  invoiceNumber: z.string().min(1).max(MAX_DOKU_INVOICE_NUMBER_LENGTH),
  paymentUrl: z.url({ protocol: /^https?$/ }),
  amount: z.number().int().positive(),
  expiresAt: z.string().min(1),
  reused: z.boolean(),
})
export type CreateOrderPaymentResult = z.infer<
  typeof createOrderPaymentResultSchema
>

export const paymentRecordSummarySchema = z.object({
  id: z.string().min(1),
  invoiceNumber: z.string().min(1),
  amount: z.number().int().positive(),
  status: paymentStatusSchema,
  dokuPaymentUrl: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  expiresAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})
export type PaymentRecordSummary = z.infer<typeof paymentRecordSummarySchema>

export const orderPaymentSummarySchema = z.object({
  orderId: z.string().min(1),
  orderStatus: orderStatusSchema,
  effectiveStatus: orderStatusSchema,
  designerName: z.string().min(1),
  designerProfileId: z.string().nullable(),
  roomCategory: roomCategorySchema,
  offer: orderOfferItemSchema,
  paymentExpiresAt: z.string().min(1),
  payment: paymentRecordSummarySchema.nullable(),
  canPay: z.boolean(),
  isPaid: z.boolean(),
  isExpired: z.boolean(),
})
export type OrderPaymentSummary = z.infer<typeof orderPaymentSummarySchema>
