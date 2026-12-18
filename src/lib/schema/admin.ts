import { z } from 'zod'
import {
  orderStatusSchema,
  paymentStatusSchema,
  roomCategorySchema,
  userRoleSchema,
} from '@/lib/schema/domain'

export const adminUpdateUserRoleInputSchema = z.object({
  userId: z.string().trim().min(1, 'ID pengguna wajib diisi.'),
  role: userRoleSchema,
})
export type AdminUpdateUserRoleInput = z.infer<
  typeof adminUpdateUserRoleInputSchema
>

export const adminDeleteReviewInputSchema = z.object({
  reviewId: z.string().trim().min(1, 'ID ulasan wajib diisi.'),
})
export type AdminDeleteReviewInput = z.infer<
  typeof adminDeleteReviewInputSchema
>

export const adminDeletePortfolioItemInputSchema = z.object({
  portfolioItemId: z.string().trim().min(1, 'ID karya portofolio wajib diisi.'),
})
export type AdminDeletePortfolioItemInput = z.infer<
  typeof adminDeletePortfolioItemInputSchema
>

export const adminOverviewMetricsSchema = z.object({
  totalUsers: z.number().int().nonnegative(),
  clientCount: z.number().int().nonnegative(),
  designerCount: z.number().int().nonnegative(),
  adminCount: z.number().int().nonnegative(),
  unassignedCount: z.number().int().nonnegative(),
  totalOrders: z.number().int().nonnegative(),
  activeOrdersCount: z.number().int().nonnegative(),
  completedOrdersCount: z.number().int().nonnegative(),
  closedOrdersCount: z.number().int().nonnegative(),
  totalEscrowReceived: z.number().int().nonnegative(),
  inEscrowBalance: z.number().int().nonnegative(),
  totalEscrowReleased: z.number().int().nonnegative(),
  paidRevisionAddonsCount: z.number().int().nonnegative(),
  paidRevisionAddonsTotal: z.number().int().nonnegative(),
  totalPortfolioItems: z.number().int().nonnegative(),
  totalReviews: z.number().int().nonnegative(),
  averageRating: z.number().min(0).max(5).nullable(),
})
export type AdminOverviewMetrics = z.infer<typeof adminOverviewMetricsSchema>

export const adminUserRowSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.string().email(),
  image: z.string().nullable(),
  role: userRoleSchema.nullable(),
  createdAt: z.string().min(1),
  designerProfileId: z.string().nullable(),
  designerCity: z.string().nullable(),
  portfolioCount: z.number().int().nonnegative(),
  ordersAsClientCount: z.number().int().nonnegative(),
  ordersAsDesignerCount: z.number().int().nonnegative(),
})
export type AdminUserRow = z.infer<typeof adminUserRowSchema>

export const adminOrderRowSchema = z.object({
  id: z.string().min(1),
  roomCategory: roomCategorySchema,
  status: orderStatusSchema,
  effectiveStatus: orderStatusSchema,
  clientName: z.string(),
  designerName: z.string(),
  offerPrice: z.number().int().nonnegative().nullable(),
  paidRevisionAddonsTotal: z.number().int().nonnegative(),
  revisionsUsed: z.number().int().nonnegative(),
  maxRevisions: z.number().int().nonnegative().nullable(),
  extraRevisionsGranted: z.number().int().nonnegative(),
  latestPaymentStatus: paymentStatusSchema.nullable(),
  latestInvoiceNumber: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})
export type AdminOrderRow = z.infer<typeof adminOrderRowSchema>

export const adminPaymentRowSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  invoiceNumber: z.string().min(1),
  kind: z.enum(['order', 'revision_addon']),
  amount: z.number().int().positive(),
  status: paymentStatusSchema,
  paymentMethod: z.string().nullable(),
  clientName: z.string(),
  designerName: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string().min(1),
})
export type AdminPaymentRow = z.infer<typeof adminPaymentRowSchema>

export const adminReviewRowSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  clientName: z.string(),
  designerName: z.string(),
  roomCategory: roomCategorySchema,
  createdAt: z.string().min(1),
})
export type AdminReviewRow = z.infer<typeof adminReviewRowSchema>

export const adminPortfolioRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: roomCategorySchema,
  imageUrl: z.string().min(1),
  completionYear: z.number().int().nullable(),
  isCover: z.boolean(),
  designerProfileId: z.string().min(1),
  designerName: z.string(),
  createdAt: z.string().min(1),
})
export type AdminPortfolioRow = z.infer<typeof adminPortfolioRowSchema>

export const adminDashboardDataSchema = z.object({
  overview: adminOverviewMetricsSchema,
  users: z.array(adminUserRowSchema),
  orders: z.array(adminOrderRowSchema),
  payments: z.array(adminPaymentRowSchema),
  reviews: z.array(adminReviewRowSchema),
  portfolioItems: z.array(adminPortfolioRowSchema),
})
export type AdminDashboardData = z.infer<typeof adminDashboardDataSchema>
