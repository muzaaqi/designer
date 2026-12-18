import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  briefs,
  designerProfiles,
  ledgerEntries,
  offers,
  orders,
  payments,
  revisionAddons,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import {
  DokuError,
  checkDokuOrderStatus,
  createDokuCheckoutInvoice,
  generateDokuInvoiceNumber,
  verifyDokuWebhook,
} from '@/server/services/doku.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import { roomCategorySchema } from '@/lib/schema/domain.ts'
import type {
  OrderStatus,
  PaymentStatus,
  RevisionAddonStatus,
  RoomCategory,
} from '@/lib/schema/domain.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import {
  getPaymentExpiryAt,
  orderIdParamSchema,
  orderOfferItemSchema,
  resolveEffectiveOrderStatus,
} from '@/lib/schema/orders.ts'
import type { OrderOfferItem } from '@/lib/schema/orders.ts'
import {
  computeDokuDueMinutes,
  createOrderPaymentInputSchema,
  createOrderPaymentResultSchema,
  createRevisionAddonPaymentInputSchema,
  createRevisionAddonPaymentResultSchema,
  orderPaymentSummarySchema,
  reconcileOrderPaymentInputSchema,
  reconcileRevisionAddonPaymentInputSchema,
  resolvePaymentDeadline,
} from '@/lib/schema/payments.ts'
import type {
  CreateOrderPaymentResult,
  CreateRevisionAddonPaymentResult,
  OrderPaymentSummary,
} from '@/lib/schema/payments.ts'

const RECONCILE_COOLDOWN_MS = 5000

export type PaymentErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR'

/** Structured error raised by escrow payment queries, DOKU orchestration, and webhook verification. */
export class PaymentError extends Error {
  readonly code: PaymentErrorCode
  readonly statusCode: number

  constructor(code: PaymentErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'PaymentError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface StoredPaymentRecord {
  id: string
  orderId: string
  offerId: string
  revisionAddonId?: string | null
  invoiceNumber: string
  amount: number
  dokuPaymentUrl: string | null
  dokuSessionId: string | null
  paymentMethod: string | null
  status: PaymentStatus
  expiresAt: Date | null
  paidAt: Date | null
  rawNotification: string | null
  createdAt: Date
  updatedAt: Date
}

export interface StoredRevisionAddonForPayment {
  id: string
  orderId: string
  designerId: string
  price: number
  notes: string | null
  status: RevisionAddonStatus
  expiresAt: Date
  paidAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface LockedPaymentOrderRow {
  id: string
  clientId: string
  clientName: string
  clientEmail: string
  designerId: string
  designerName: string
  designerProfileId: string | null
  roomCategory: RoomCategory
  status: OrderStatus
  activeOfferId: string | null
  paymentExpiresAt: Date | null
  updatedAt: Date
  createdAt: Date
}

export interface PaymentOrderSnapshot {
  order: LockedPaymentOrderRow
  offer: OrderOfferItem | null
  payment: StoredPaymentRecord | null
}

export interface PaymentTx {
  findLockedOrderById: (orderId: string) => Promise<LockedPaymentOrderRow | null>
  findLockedOfferById: (offerId: string) => Promise<OrderOfferItem | null>
  findPendingPaymentByOrder: (orderId: string) => Promise<StoredPaymentRecord | null>
  findOrderIdByInvoiceNumber: (invoiceNumber: string) => Promise<string | null>
  findLockedPaymentByInvoice: (invoiceNumber: string) => Promise<StoredPaymentRecord | null>
  markOrderAndPendingPaymentsExpired: (orderId: string, now: Date) => Promise<void>
  insertPendingPayment: (data: {
    orderId: string
    offerId: string
    revisionAddonId?: string | null
    invoiceNumber: string
    amount: number
    dokuPaymentUrl: string
    dokuSessionId: string | null
    expiresAt: Date
  }) => Promise<StoredPaymentRecord | null>
  markPaymentPaid: (
    paymentId: string,
    patch: {
      paidAt: Date
      paymentMethod: string | null
      rawNotification: string
      updatedAt: Date
    },
  ) => Promise<void>
  markPaymentExpired: (
    paymentId: string,
    patch: { rawNotification: string; updatedAt: Date },
  ) => Promise<void>
  updatePaymentNotificationOnly: (
    paymentId: string,
    patch: { rawNotification: string; updatedAt: Date },
  ) => Promise<void>
  updateOrderToConsultation: (orderId: string, now: Date) => Promise<void>
  insertPaymentReceivedLedger: (data: {
    orderId: string
    designerId: string
    referenceId?: string | null
    amount: number
    notes: string
    createdAt: Date
  }) => Promise<void>
  findLockedRevisionAddonById?: (
    addonId: string,
  ) => Promise<StoredRevisionAddonForPayment | null>
  findPendingPaymentByRevisionAddon?: (
    addonId: string,
  ) => Promise<StoredPaymentRecord | null>
  markRevisionAddonPaid?: (addonId: string, now: Date) => Promise<void>
  markRevisionAddonExpired?: (addonId: string, now: Date) => Promise<void>
  incrementOrderExtraRevisionsGranted?: (
    orderId: string,
    now: Date,
  ) => Promise<void>
}

export interface PaymentServiceDeps {
  isDbConfigured?: () => boolean
  loadOrderPaymentSnapshot?: (orderId: string) => Promise<PaymentOrderSnapshot | null>
  markOrderExpired?: (orderId: string, now: Date) => Promise<void>
  touchPaymentUpdatedAt?: (paymentId: string, now: Date) => Promise<void>
  runInTransaction?: <T>(fn: (tx: PaymentTx) => Promise<T>) => Promise<T>
  createCheckoutInvoice?: typeof createDokuCheckoutInvoice
  checkStatus?: typeof checkDokuOrderStatus
  generateInvoiceNumber?: (now?: Date) => string
  getAppBaseUrl?: () => string
  now?: () => Date
}

export interface PaymentWebhookDeps {
  isDbConfigured?: () => boolean
  verifyWebhook?: typeof verifyDokuWebhook
  runInTransaction?: <T>(fn: (tx: PaymentTx) => Promise<T>) => Promise<T>
  now?: () => Date
}

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
}

function parseRoomCategory(raw: string): RoomCategory {
  const parsed = roomCategorySchema.safeParse(raw)
  return parsed.success ? parsed.data : 'bedroom'
}

function assertClientCaller(callerUser: SessionUser | null): SessionUser {
  if (!callerUser) {
    throw new PaymentError(
      'UNAUTHORIZED',
      'Masuk terlebih dahulu untuk mengakses pembayaran pesanan.',
      401,
    )
  }
  if (callerUser.role !== 'client') {
    throw new PaymentError(
      'FORBIDDEN',
      'Halaman pembayaran hanya tersedia untuk akun Client pemilik pesanan.',
      403,
    )
  }
  return callerUser
}

function toIsoRequired(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString()
}

function toIsoNullable(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Returns true when a Postgres or Drizzle-wrapped error represents SQLSTATE 23505 unique_violation. */
export function isPgUniqueViolation(error: unknown): boolean {
  let cur: unknown = error
  for (let depth = 0; depth < 6 && cur && typeof cur === 'object'; depth += 1) {
    if ((cur as { code?: unknown }).code === '23505') {
      return true
    }
    cur = (cur as { cause?: unknown }).cause
  }
  return false
}

function isReusablePendingPayment(
  payment: StoredPaymentRecord | null | undefined,
  offerId: string,
  amount: number,
  now: Date,
): payment is StoredPaymentRecord & { dokuPaymentUrl: string } {
  return Boolean(
    payment &&
      payment.dokuPaymentUrl &&
      payment.offerId === offerId &&
      payment.amount === amount &&
      (!payment.expiresAt || payment.expiresAt.getTime() > now.getTime()),
  )
}

function toOrderPaymentResult(params: {
  orderId: string
  invoiceNumber: string
  paymentUrl: string
  amount: number
  expiresAt: Date
  reused: boolean
}) {
  return createOrderPaymentResultSchema.parse({
    orderId: params.orderId,
    invoiceNumber: params.invoiceNumber,
    paymentUrl: params.paymentUrl,
    amount: params.amount,
    expiresAt: params.expiresAt.toISOString(),
    reused: params.reused,
  })
}

const POST_PAYMENT_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'consultation',
  'in_progress',
  'delivered',
  'revision_requested',
  'completed',
])

type SettlementOutcome =
  | 'settled'
  | 'already_processed'
  | 'expired'
  | 'rejected_terminal_order'
  | 'ignored'

/**
 * Shared atomic escrow settlement used identically by `/api/payments/webhook/doku` and
 * Check Status reconciliation fallback (`checkDokuOrderStatus`).
 */
export async function applyVerifiedPaymentSettlementInTx(params: {
  tx: PaymentTx
  payment: StoredPaymentRecord
  order: LockedPaymentOrderRow
  eventStatus: 'paid' | 'expired' | 'refunded' | 'pending' | 'ignored_failed'
  eventAmount: number
  paymentMethod?: string
  rawBody: string
  now: Date
}): Promise<SettlementOutcome> {
  const { tx, payment, order, eventStatus, eventAmount, paymentMethod, rawBody, now } =
    params

  if (payment.status === 'paid') {
    return 'already_processed'
  }

  if (
    (eventStatus === 'paid' || eventStatus === 'expired') &&
    Math.round(eventAmount) !== payment.amount
  ) {
    throw new PaymentError(
      'VALIDATION_ERROR',
      `Nominal notifikasi (${Math.round(eventAmount)}) tidak sesuai dengan tagihan (${payment.amount}).`,
      400,
    )
  }

  const revisionAddonId = payment.revisionAddonId ?? null
  if (revisionAddonId) {
    if (eventStatus === 'paid') {
      if (order.status !== 'delivered' || payment.status !== 'pending') {
        await tx.updatePaymentNotificationOnly(payment.id, {
          rawNotification: rawBody,
          updatedAt: now,
        })
        return 'rejected_terminal_order'
      }

      if (
        !tx.findLockedRevisionAddonById ||
        !tx.markRevisionAddonPaid ||
        !tx.incrementOrderExtraRevisionsGranted
      ) {
        throw new PaymentError(
          'SERVICE_UNAVAILABLE',
          'Transaksi pembayaran revisi tambahan tidak tersedia.',
          503,
        )
      }

      const addon = await tx.findLockedRevisionAddonById(revisionAddonId)
      if (
        !addon ||
        addon.orderId !== order.id ||
        addon.status !== 'pending' ||
        addon.expiresAt.getTime() < now.getTime()
      ) {
        await tx.updatePaymentNotificationOnly(payment.id, {
          rawNotification: rawBody,
          updatedAt: now,
        })
        return 'rejected_terminal_order'
      }

      await tx.markPaymentPaid(payment.id, {
        paidAt: now,
        paymentMethod: paymentMethod ?? payment.paymentMethod ?? null,
        rawNotification: rawBody,
        updatedAt: now,
      })
      await tx.markRevisionAddonPaid(addon.id, now)
      await tx.incrementOrderExtraRevisionsGranted(order.id, now)
      await tx.insertPaymentReceivedLedger({
        orderId: order.id,
        designerId: order.designerId,
        referenceId: addon.id,
        amount: payment.amount,
        notes: `Pembayaran revisi tambahan terverifikasi (${payment.invoiceNumber})`,
        createdAt: now,
      })
      return 'settled'
    }

    if (eventStatus === 'expired') {
      if (payment.status !== 'pending') {
        return 'already_processed'
      }
      await tx.markPaymentExpired(payment.id, {
        rawNotification: rawBody,
        updatedAt: now,
      })
      if (tx.markRevisionAddonExpired) {
        await tx.markRevisionAddonExpired(revisionAddonId, now)
      }
      return 'expired'
    }

    return 'ignored'
  }

  if (eventStatus === 'paid') {
    if (POST_PAYMENT_STATUSES.has(order.status)) {
      return 'already_processed'
    }

    const effectiveStatus = resolveEffectiveOrderStatus({
      status: order.status,
      createdAt: order.createdAt,
      activeOfferExpiresAt: null,
      paymentExpiresAt: order.paymentExpiresAt ?? payment.expiresAt ?? null,
      paymentUpdatedAt: order.status === 'awaiting_payment' ? order.updatedAt : null,
      now,
    })

    if (effectiveStatus === 'payment_expired') {
      await tx.updatePaymentNotificationOnly(payment.id, {
        rawNotification: rawBody,
        updatedAt: now,
      })
      if (order.status === 'awaiting_payment') {
        await tx.markOrderAndPendingPaymentsExpired(order.id, now)
      }
      return 'rejected_terminal_order'
    }

    if (order.status !== 'awaiting_payment' || payment.status !== 'pending') {
      await tx.updatePaymentNotificationOnly(payment.id, {
        rawNotification: rawBody,
        updatedAt: now,
      })
      return 'rejected_terminal_order'
    }

    await tx.markPaymentPaid(payment.id, {
      paidAt: now,
      paymentMethod: paymentMethod ?? payment.paymentMethod ?? null,
      rawNotification: rawBody,
      updatedAt: now,
    })
    await tx.updateOrderToConsultation(order.id, now)
    await tx.insertPaymentReceivedLedger({
      orderId: order.id,
      designerId: order.designerId,
      amount: payment.amount,
      notes: `Pembayaran DOKU Checkout terverifikasi (${payment.invoiceNumber})`,
      createdAt: now,
    })
    return 'settled'
  }

  if (eventStatus === 'expired') {
    if (payment.status !== 'pending') {
      return 'already_processed'
    }
    await tx.markPaymentExpired(payment.id, {
      rawNotification: rawBody,
      updatedAt: now,
    })
    if (order.status === 'awaiting_payment') {
      await tx.markOrderAndPendingPaymentsExpired(order.id, now)
    }
    return 'expired'
  }

  return 'ignored'
}

async function runDrizzlePaymentTransaction<T>(
  fn: (tx: PaymentTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (drizzleTx) => {
    const findOrderMeta = async (
      orderId: string,
    ): Promise<LockedPaymentOrderRow | null> => {
      const orderRows = await drizzleTx
        .select({
          id: orders.id,
          briefId: orders.briefId,
          clientId: orders.clientId,
          designerId: orders.designerId,
          status: orders.status,
          activeOfferId: orders.activeOfferId,
          paymentExpiresAt: orders.paymentExpiresAt,
          updatedAt: orders.updatedAt,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1)

      const orderRow = orderRows.at(0)
      if (!orderRow) {
        return null
      }

      const [briefRows, clientRows, designerUserRows, profileRows] =
        await Promise.all([
          drizzleTx
            .select({ roomCategory: briefs.roomCategory })
            .from(briefs)
            .where(eq(briefs.id, orderRow.briefId))
            .limit(1),
          drizzleTx
            .select({
              id: user.id,
              name: user.name,
              email: user.email,
            })
            .from(user)
            .where(eq(user.id, orderRow.clientId))
            .limit(1),
          drizzleTx
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(eq(user.id, orderRow.designerId))
            .limit(1),
          drizzleTx
            .select({ id: designerProfiles.id })
            .from(designerProfiles)
            .where(eq(designerProfiles.userId, orderRow.designerId))
            .limit(1),
        ])

      const briefRow = briefRows.at(0)
      const clientRow = clientRows.at(0)
      const designerUserRow = designerUserRows.at(0)
      const profileRow = profileRows.at(0)

      return {
        id: orderRow.id,
        clientId: orderRow.clientId,
        clientName: clientRow?.name ?? 'Client',
        clientEmail: clientRow?.email ?? 'client@ruangdesain.id',
        designerId: orderRow.designerId,
        designerName: designerUserRow?.name ?? 'Desainer',
        designerProfileId: profileRow?.id ?? null,
        roomCategory: parseRoomCategory(briefRow?.roomCategory ?? 'bedroom'),
        status: orderRow.status,
        activeOfferId: orderRow.activeOfferId,
        paymentExpiresAt: orderRow.paymentExpiresAt,
        updatedAt: orderRow.updatedAt,
        createdAt: orderRow.createdAt,
      }
    }

    const adapter: PaymentTx = {
      findLockedOrderById: findOrderMeta,
      findLockedOfferById: async (offerId) => {
        const rows = await drizzleTx
          .select()
          .from(offers)
          .where(eq(offers.id, offerId))
          .for('update')
          .limit(1)
        const offerRow = rows.at(0)
        if (!offerRow) {
          return null
        }
        return orderOfferItemSchema.parse({
          id: offerRow.id,
          orderId: offerRow.orderId,
          designerId: offerRow.designerId,
          price: offerRow.price,
          durationDays: offerRow.durationDays,
          deliverables: offerRow.deliverables,
          maxRevisions: offerRow.maxRevisions,
          status: offerRow.status,
          expiresAt: offerRow.expiresAt.toISOString(),
          createdAt: offerRow.createdAt.toISOString(),
        })
      },
      findPendingPaymentByOrder: async (orderId) => {
        const rows = await drizzleTx
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.orderId, orderId),
              isNull(payments.revisionAddonId),
              eq(payments.status, 'pending'),
            ),
          )
          .orderBy(desc(payments.createdAt))
          .limit(1)
        return rows.at(0) ?? null
      },
      findOrderIdByInvoiceNumber: async (invoiceNumber) => {
        const rows = await drizzleTx
          .select({ orderId: payments.orderId })
          .from(payments)
          .where(eq(payments.invoiceNumber, invoiceNumber))
          .limit(1)
        return rows.at(0)?.orderId ?? null
      },
      findLockedPaymentByInvoice: async (invoiceNumber) => {
        const rows = await drizzleTx
          .select()
          .from(payments)
          .where(eq(payments.invoiceNumber, invoiceNumber))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      markOrderAndPendingPaymentsExpired: async (orderId, now) => {
        await drizzleTx
          .update(orders)
          .set({ status: 'payment_expired', updatedAt: now })
          .where(
            and(eq(orders.id, orderId), eq(orders.status, 'awaiting_payment')),
          )
        await drizzleTx
          .update(payments)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(payments.orderId, orderId),
              isNull(payments.revisionAddonId),
              eq(payments.status, 'pending'),
            ),
          )
      },
      insertPendingPayment: async (data) => {
        const inserted = await drizzleTx
          .insert(payments)
          .values({
            orderId: data.orderId,
            offerId: data.offerId,
            revisionAddonId: data.revisionAddonId ?? null,
            invoiceNumber: data.invoiceNumber,
            amount: data.amount,
            dokuPaymentUrl: data.dokuPaymentUrl,
            dokuSessionId: data.dokuSessionId,
            status: 'pending',
            expiresAt: data.expiresAt,
          })
          .onConflictDoNothing({
            target: payments.orderId,
            where: sql`${payments.status} = 'pending'`,
          })
          .returning()
        return inserted.at(0) ?? null
      },
      markPaymentPaid: async (paymentId, patch) => {
        await drizzleTx
          .update(payments)
          .set({
            status: 'paid',
            paidAt: patch.paidAt,
            paymentMethod: patch.paymentMethod,
            rawNotification: patch.rawNotification,
            updatedAt: patch.updatedAt,
          })
          .where(eq(payments.id, paymentId))
      },
      markPaymentExpired: async (paymentId, patch) => {
        await drizzleTx
          .update(payments)
          .set({
            status: 'expired',
            rawNotification: patch.rawNotification,
            updatedAt: patch.updatedAt,
          })
          .where(eq(payments.id, paymentId))
      },
      updatePaymentNotificationOnly: async (paymentId, patch) => {
        await drizzleTx
          .update(payments)
          .set({
            rawNotification: patch.rawNotification,
            updatedAt: patch.updatedAt,
          })
          .where(eq(payments.id, paymentId))
      },
      updateOrderToConsultation: async (orderId, now) => {
        await drizzleTx
          .update(orders)
          .set({ status: 'consultation', updatedAt: now })
          .where(
            and(eq(orders.id, orderId), eq(orders.status, 'awaiting_payment')),
          )
      },
      insertPaymentReceivedLedger: async (data) => {
        const referenceId = data.referenceId ?? null
        const baseInsert = drizzleTx.insert(ledgerEntries).values({
          orderId: data.orderId,
          designerId: data.designerId,
          entryType: 'payment_received',
          referenceId,
          amount: data.amount,
          notes: data.notes,
          createdAt: data.createdAt,
        })
        if (referenceId) {
          await baseInsert.onConflictDoNothing({
            target: [ledgerEntries.referenceId, ledgerEntries.entryType],
            where: isNotNull(ledgerEntries.referenceId),
          })
        } else {
          await baseInsert.onConflictDoNothing({
            target: [ledgerEntries.orderId, ledgerEntries.entryType],
            where: isNull(ledgerEntries.referenceId),
          })
        }
      },
      findLockedRevisionAddonById: async (addonId) => {
        const rows = await drizzleTx
          .select()
          .from(revisionAddons)
          .where(eq(revisionAddons.id, addonId))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      findPendingPaymentByRevisionAddon: async (addonId) => {
        const rows = await drizzleTx
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.revisionAddonId, addonId),
              eq(payments.status, 'pending'),
            ),
          )
          .orderBy(desc(payments.createdAt))
          .limit(1)
        return rows.at(0) ?? null
      },
      markRevisionAddonPaid: async (addonId, now) => {
        await drizzleTx
          .update(revisionAddons)
          .set({ status: 'paid', paidAt: now, updatedAt: now })
          .where(
            and(
              eq(revisionAddons.id, addonId),
              eq(revisionAddons.status, 'pending'),
            ),
          )
      },
      markRevisionAddonExpired: async (addonId, now) => {
        await drizzleTx
          .update(revisionAddons)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(revisionAddons.id, addonId),
              eq(revisionAddons.status, 'pending'),
            ),
          )
      },
      incrementOrderExtraRevisionsGranted: async (orderId, now) => {
        await drizzleTx
          .update(orders)
          .set({
            extraRevisionsGranted: sql`${orders.extraRevisionsGranted} + 1`,
            updatedAt: now,
          })
          .where(eq(orders.id, orderId))
      },
    }

    return fn(adapter)
  })
}

async function loadOrderPaymentSnapshotFromDb(
  orderId: string,
): Promise<PaymentOrderSnapshot | null> {
  const rows = await db
    .select({
      orderId: orders.id,
      briefId: orders.briefId,
      clientId: orders.clientId,
      designerId: orders.designerId,
      status: orders.status,
      activeOfferId: orders.activeOfferId,
      paymentExpiresAt: orders.paymentExpiresAt,
      updatedAt: orders.updatedAt,
      createdAt: orders.createdAt,
      roomCategory: briefs.roomCategory,
    })
    .from(orders)
    .innerJoin(briefs, eq(orders.briefId, briefs.id))
    .where(eq(orders.id, orderId))
    .limit(1)

  const record = rows.at(0)
  if (!record) {
    return null
  }

  const [clientRows, designerRows, profileRows, offerRows, paymentRows] =
    await Promise.all([
      db
        .select({ name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, record.clientId))
        .limit(1),
      db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, record.designerId))
        .limit(1),
      db
        .select({ id: designerProfiles.id })
        .from(designerProfiles)
        .where(eq(designerProfiles.userId, record.designerId))
        .limit(1),
      record.activeOfferId
        ? db
            .select()
            .from(offers)
            .where(eq(offers.id, record.activeOfferId))
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.orderId, record.orderId),
            isNull(payments.revisionAddonId),
          ),
        )
        .orderBy(desc(payments.createdAt))
        .limit(1),
    ])

  const activeOfferRow = offerRows.at(0)
  const serializedOffer = activeOfferRow
    ? orderOfferItemSchema.parse({
        id: activeOfferRow.id,
        orderId: activeOfferRow.orderId,
        designerId: activeOfferRow.designerId,
        price: activeOfferRow.price,
        durationDays: activeOfferRow.durationDays,
        deliverables: activeOfferRow.deliverables,
        maxRevisions: activeOfferRow.maxRevisions,
        status: activeOfferRow.status,
        expiresAt: activeOfferRow.expiresAt.toISOString(),
        createdAt: activeOfferRow.createdAt.toISOString(),
      })
    : null

  return {
    order: {
      id: record.orderId,
      clientId: record.clientId,
      clientName: clientRows.at(0)?.name ?? 'Client',
      clientEmail: clientRows.at(0)?.email ?? 'client@ruangdesain.id',
      designerId: record.designerId,
      designerName: designerRows.at(0)?.name ?? 'Desainer',
      designerProfileId: profileRows.at(0)?.id ?? null,
      roomCategory: parseRoomCategory(record.roomCategory),
      status: record.status,
      activeOfferId: record.activeOfferId,
      paymentExpiresAt: record.paymentExpiresAt,
      updatedAt: record.updatedAt,
      createdAt: record.createdAt,
    },
    offer: serializedOffer,
    payment: paymentRows.at(0) ?? null,
  }
}

async function markOrderExpiredInDb(orderId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({ status: 'payment_expired', updatedAt: now })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'awaiting_payment')))
    await tx
      .update(payments)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'pending')))
  })
}

async function touchPaymentUpdatedAtInDb(
  paymentId: string,
  now: Date,
): Promise<void> {
  await db
    .update(payments)
    .set({ updatedAt: now })
    .where(and(eq(payments.id, paymentId), eq(payments.status, 'pending')))
}

function serializePaymentSummary(
  snapshot: PaymentOrderSnapshot,
  effectiveStatus: OrderStatus,
): OrderPaymentSummary | null {
  if (!snapshot.offer) {
    return null
  }

  const deadline = resolvePaymentDeadline({
    paymentExpiresAt: snapshot.payment?.expiresAt ?? null,
    orderPaymentExpiresAt: snapshot.order.paymentExpiresAt,
    orderUpdatedAt: snapshot.order.updatedAt,
  })

  const isPaid =
    POST_PAYMENT_STATUSES.has(effectiveStatus) ||
    snapshot.payment?.status === 'paid'
  const isExpired = effectiveStatus === 'payment_expired'
  const canPay =
    effectiveStatus === 'awaiting_payment' &&
    snapshot.offer.status === 'accepted' &&
    !isPaid &&
    !isExpired

  return orderPaymentSummarySchema.parse({
    orderId: snapshot.order.id,
    orderStatus: snapshot.order.status,
    effectiveStatus,
    designerName: snapshot.order.designerName,
    designerProfileId: snapshot.order.designerProfileId,
    roomCategory: snapshot.order.roomCategory,
    offer: snapshot.offer,
    paymentExpiresAt: deadline.toISOString(),
    payment: snapshot.payment
      ? {
          id: snapshot.payment.id,
          invoiceNumber: snapshot.payment.invoiceNumber,
          amount: snapshot.payment.amount,
          status:
            isExpired && snapshot.payment.status === 'pending'
              ? 'expired'
              : snapshot.payment.status,
          dokuPaymentUrl: snapshot.payment.dokuPaymentUrl,
          paymentMethod: snapshot.payment.paymentMethod,
          expiresAt: toIsoNullable(snapshot.payment.expiresAt),
          paidAt: toIsoNullable(snapshot.payment.paidAt),
          createdAt: toIsoRequired(snapshot.payment.createdAt),
          updatedAt: toIsoRequired(snapshot.payment.updatedAt),
        }
      : null,
    canPay,
    isPaid,
    isExpired,
  })
}

/** Reads `/orders/$orderId/payment` state for the owning Client with optional throttled DOKU Check Status fallback. */
export async function getOrderPaymentSummaryLogic(
  callerUser: SessionUser | null,
  rawOrderId: string,
  options?: { reconcile?: boolean; forceReconcile?: boolean },
  deps?: PaymentServiceDeps,
): Promise<OrderPaymentSummary | null> {
  const client = assertClientCaller(callerUser)
  const parsed = reconcileOrderPaymentInputSchema.safeParse({
    orderId: rawOrderId,
    reconcile: options?.reconcile,
  })
  if (!parsed.success) {
    throw new PaymentError('VALIDATION_ERROR', 'ID pesanan tidak valid.', 400)
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return null
  }

  const now = (deps?.now ?? (() => new Date()))()
  const loadSnapshot =
    deps?.loadOrderPaymentSnapshot ?? loadOrderPaymentSnapshotFromDb
  let snapshot = await loadSnapshot(parsed.data.orderId)
  if (!snapshot) {
    return null
  }

  if (snapshot.order.clientId !== client.id) {
    throw new PaymentError(
      'FORBIDDEN',
      'Kamu tidak memiliki akses ke halaman pembayaran pesanan ini.',
      403,
    )
  }

  const markExpired = deps?.markOrderExpired ?? markOrderExpiredInDb
  let effectiveStatus = resolveEffectiveOrderStatus({
    status: snapshot.order.status,
    createdAt: snapshot.order.createdAt,
    activeOfferExpiresAt: snapshot.offer?.expiresAt ?? null,
    paymentExpiresAt:
      snapshot.order.paymentExpiresAt ?? snapshot.payment?.expiresAt ?? null,
    paymentUpdatedAt:
      snapshot.order.status === 'awaiting_payment'
        ? snapshot.order.updatedAt
        : null,
    now,
  })

  if (
    effectiveStatus === 'payment_expired' &&
    snapshot.order.status !== 'payment_expired'
  ) {
    await markExpired(snapshot.order.id, now)
    return serializePaymentSummary(snapshot, effectiveStatus)
  }

  if (
    parsed.data.reconcile &&
    effectiveStatus === 'awaiting_payment' &&
    snapshot.payment &&
    snapshot.payment.status === 'pending'
  ) {
    const lastUpdatedMs = new Date(snapshot.payment.updatedAt).getTime()
    const elapsedMs = now.getTime() - lastUpdatedMs
    if (options?.forceReconcile || elapsedMs >= RECONCILE_COOLDOWN_MS) {
      const checkStatus = deps?.checkStatus ?? checkDokuOrderStatus
      const runInTx = deps?.runInTransaction ?? runDrizzlePaymentTransaction
      const touchPayment =
        deps?.touchPaymentUpdatedAt ?? touchPaymentUpdatedAtInDb

      try {
        const statusResult = await checkStatus(snapshot.payment.invoiceNumber)
        if (
          statusResult &&
          (statusResult.status === 'paid' || statusResult.status === 'expired')
        ) {
          const targetInvoice = snapshot.payment.invoiceNumber
          await runInTx(async (tx) => {
            const orderId = await tx.findOrderIdByInvoiceNumber(targetInvoice)
            if (!orderId) {
              return
            }
            const lockedOrder = await tx.findLockedOrderById(orderId)
            if (!lockedOrder) {
              return
            }
            const lockedPayment =
              await tx.findLockedPaymentByInvoice(targetInvoice)
            if (!lockedPayment) {
              return
            }
            await applyVerifiedPaymentSettlementInTx({
              tx,
              payment: lockedPayment,
              order: lockedOrder,
              eventStatus: statusResult.status,
              eventAmount: statusResult.amount,
              paymentMethod: statusResult.paymentMethod,
              rawBody: statusResult.rawBody,
              now,
            })
          })

          const refreshed = await loadSnapshot(parsed.data.orderId)
          if (refreshed) {
            snapshot = refreshed
            effectiveStatus = resolveEffectiveOrderStatus({
              status: snapshot.order.status,
              createdAt: snapshot.order.createdAt,
              activeOfferExpiresAt: snapshot.offer?.expiresAt ?? null,
              paymentExpiresAt:
                snapshot.order.paymentExpiresAt ??
                snapshot.payment?.expiresAt ??
                null,
              paymentUpdatedAt:
                snapshot.order.status === 'awaiting_payment'
                  ? snapshot.order.updatedAt
                  : null,
              now,
            })
          }
        } else {
          await touchPayment(snapshot.payment.id, now).catch(() => {})
        }
      } catch {
        // Check Status failure is non-fatal during polling
      }
    }
  }

  return serializePaymentSummary(snapshot, effectiveStatus)
}

/**
 * Reuses an active pending DOKU invoice for the order or generates one inside DOKU Checkout
 * for the accepted server-side offer price without holding a DB lock during external HTTP calls.
 */
export async function createOrReuseOrderPaymentLogic(
  callerUser: SessionUser | null,
  rawOrderId: string,
  deps?: PaymentServiceDeps,
): Promise<CreateOrderPaymentResult> {
  const client = assertClientCaller(callerUser)
  const parsed = createOrderPaymentInputSchema.safeParse({ orderId: rawOrderId })
  if (!parsed.success) {
    throw new PaymentError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'ID pesanan tidak valid.',
      400,
    )
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    throw new PaymentError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi di server.',
      503,
    )
  }

  const runInTx = deps?.runInTransaction ?? runDrizzlePaymentTransaction
  const now = (deps?.now ?? (() => new Date()))()

  const preflight = await runInTx(async (tx) => {
    const order = await tx.findLockedOrderById(parsed.data.orderId)
    if (!order) {
      return { kind: 'not_found' as const }
    }
    if (order.clientId !== client.id) {
      return { kind: 'forbidden' as const }
    }

    const activeOffer = order.activeOfferId
      ? await tx.findLockedOfferById(order.activeOfferId)
      : null
    const existingPending = await tx.findPendingPaymentByOrder(order.id)

    const effectiveStatus = resolveEffectiveOrderStatus({
      status: order.status,
      createdAt: order.createdAt,
      activeOfferExpiresAt: activeOffer?.expiresAt ?? null,
      paymentExpiresAt:
        order.paymentExpiresAt ?? existingPending?.expiresAt ?? null,
      paymentUpdatedAt:
        order.status === 'awaiting_payment' ? order.updatedAt : null,
      now,
    })

    if (effectiveStatus === 'payment_expired') {
      if (order.status === 'awaiting_payment') {
        await tx.markOrderAndPendingPaymentsExpired(order.id, now)
      }
      return { kind: 'expired' as const }
    }

    if (
      order.status !== 'awaiting_payment' ||
      !activeOffer ||
      activeOffer.status !== 'accepted'
    ) {
      return { kind: 'conflict' as const }
    }

    const deadline = resolvePaymentDeadline({
      paymentExpiresAt: existingPending?.expiresAt ?? null,
      orderPaymentExpiresAt: order.paymentExpiresAt,
      orderUpdatedAt: order.updatedAt,
    })
    const dueMinutes = computeDokuDueMinutes(deadline, now)
    if (dueMinutes <= 0) {
      await tx.markOrderAndPendingPaymentsExpired(order.id, now)
      return { kind: 'expired' as const }
    }

    if (
      isReusablePendingPayment(
        existingPending,
        activeOffer.id,
        activeOffer.price,
        now,
      )
    ) {
      return {
        kind: 'reuse' as const,
        result: toOrderPaymentResult({
          orderId: order.id,
          invoiceNumber: existingPending.invoiceNumber,
          paymentUrl: existingPending.dokuPaymentUrl,
          amount: existingPending.amount,
          expiresAt: existingPending.expiresAt ?? deadline,
          reused: true,
        }),
      }
    }

    if (existingPending) {
      await tx.markPaymentExpired(existingPending.id, {
        rawNotification: existingPending.rawNotification ?? '',
        updatedAt: now,
      })
    }

    return {
      kind: 'create' as const,
      order,
      offer: activeOffer,
      deadline,
      dueMinutes,
    }
  })

  if (preflight.kind === 'not_found') {
    throw new PaymentError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
  }
  if (preflight.kind === 'forbidden') {
    throw new PaymentError(
      'FORBIDDEN',
      'Hanya Client pemilik pesanan yang dapat memproses pembayaran.',
      403,
    )
  }
  if (preflight.kind === 'expired') {
    throw new PaymentError(
      'CONFLICT',
      'Batas waktu pembayaran 24 jam telah berakhir.',
      409,
    )
  }
  if (preflight.kind === 'conflict') {
    throw new PaymentError(
      'CONFLICT',
      'Pesanan ini tidak berada pada status menunggu pembayaran.',
      409,
    )
  }
  if (preflight.kind === 'reuse') {
    return preflight.result
  }

  const baseAppUrl = (
    deps?.getAppBaseUrl?.() ?? getServerEnv().BETTER_AUTH_URL
  ).replace(/\/+$/, '')
  const callbackUrl = `${baseAppUrl}/orders/${preflight.order.id}/payment?from=doku`
  const invoiceNumber = (deps?.generateInvoiceNumber ?? generateDokuInvoiceNumber)(
    now,
  )
  const createInvoice = deps?.createCheckoutInvoice ?? createDokuCheckoutInvoice

  let dokuInvoice: Awaited<ReturnType<typeof createDokuCheckoutInvoice>>
  try {
    dokuInvoice = await createInvoice({
      orderId: preflight.order.id,
      amount: preflight.offer.price,
      invoiceNumber,
      clientName: preflight.order.clientName,
      clientEmail: preflight.order.clientEmail,
      description: `Desain Interior (${preflight.offer.durationDays} hari)`,
      callbackUrl,
      callbackUrlResult: callbackUrl,
      paymentDueMinutes: preflight.dueMinutes,
    })
  } catch (error) {
    if (error instanceof DokuError && error.code === 'CONFIG_ERROR') {
      throw new PaymentError('SERVICE_UNAVAILABLE', error.message, 503)
    }
    throw new PaymentError(
      'SERVICE_UNAVAILABLE',
      error instanceof Error
        ? error.message
        : 'Gagal terhubung ke layanan pembayaran DOKU.',
      502,
    )
  }

  const effectiveExpiresAt =
    dokuInvoice.expiresAt.getTime() < preflight.deadline.getTime()
      ? dokuInvoice.expiresAt
      : preflight.deadline

  const persisted = await runInTx(async (tx) => {
    const lockedOrder = await tx.findLockedOrderById(preflight.order.id)
    if (!lockedOrder || lockedOrder.status !== 'awaiting_payment') {
      throw new PaymentError(
        'CONFLICT',
        'Status pesanan telah berubah sebelum tagihan disimpan.',
        409,
      )
    }

    const raceWinner = await tx.findPendingPaymentByOrder(lockedOrder.id)
    if (
      isReusablePendingPayment(
        raceWinner,
        preflight.offer.id,
        preflight.offer.price,
        now,
      )
    ) {
      return toOrderPaymentResult({
        orderId: lockedOrder.id,
        invoiceNumber: raceWinner.invoiceNumber,
        paymentUrl: raceWinner.dokuPaymentUrl,
        amount: raceWinner.amount,
        expiresAt: raceWinner.expiresAt ?? preflight.deadline,
        reused: true,
      })
    }

    if (raceWinner) {
      await tx.markPaymentExpired(raceWinner.id, {
        rawNotification: raceWinner.rawNotification ?? '',
        updatedAt: now,
      })
    }

    const resolveConflictFallback = async () => {
      const concurrent = await tx.findPendingPaymentByOrder(lockedOrder.id)
      if (
        isReusablePendingPayment(
          concurrent,
          preflight.offer.id,
          preflight.offer.price,
          now,
        )
      ) {
        return toOrderPaymentResult({
          orderId: lockedOrder.id,
          invoiceNumber: concurrent.invoiceNumber,
          paymentUrl: concurrent.dokuPaymentUrl,
          amount: concurrent.amount,
          expiresAt: concurrent.expiresAt ?? effectiveExpiresAt,
          reused: true,
        })
      }
      return null
    }

    try {
      const inserted = await tx.insertPendingPayment({
        orderId: lockedOrder.id,
        offerId: preflight.offer.id,
        invoiceNumber: dokuInvoice.invoiceNumber,
        amount: preflight.offer.price,
        dokuPaymentUrl: dokuInvoice.paymentUrl,
        dokuSessionId: dokuInvoice.sessionId ?? null,
        expiresAt: effectiveExpiresAt,
      })

      if (!inserted) {
        const fallback = await resolveConflictFallback()
        if (fallback) {
          return fallback
        }
        throw new PaymentError(
          'CONFLICT',
          'Tagihan pembayaran aktif sudah ada untuk pesanan ini.',
          409,
        )
      }

      return toOrderPaymentResult({
        orderId: lockedOrder.id,
        invoiceNumber: inserted.invoiceNumber,
        paymentUrl: dokuInvoice.paymentUrl,
        amount: inserted.amount,
        expiresAt: effectiveExpiresAt,
        reused: false,
      })
    } catch (insertError) {
      if (isPgUniqueViolation(insertError)) {
        const fallback = await resolveConflictFallback()
        if (fallback) {
          return fallback
        }
      }
      throw insertError
    }
  })

  return persisted
}

/** Verifies DOKU HTTP Notification HMAC-SHA256 signature and settles escrow atomically. */
export async function processDokuWebhookLogic(
  headers: Record<string, string | undefined>,
  rawBody: string,
  deps?: PaymentWebhookDeps,
): Promise<{
  httpStatus: 200 | 400 | 404 | 503
  body: Record<string, unknown>
}> {
  const verify = deps?.verifyWebhook ?? verifyDokuWebhook
  let event: ReturnType<typeof verifyDokuWebhook>
  try {
    event = verify(headers, rawBody)
  } catch (error) {
    if (error instanceof DokuError) {
      return {
        httpStatus: error.statusCode === 503 ? 503 : 400,
        body: { error: error.message, code: error.code },
      }
    }
    return {
      httpStatus: 400,
      body: { error: 'Verifikasi webhook DOKU gagal.' },
    }
  }

  if (event.status === 'ignored_failed') {
    return {
      httpStatus: 200,
      body: {
        status: 'ignored_failed_channel',
        invoiceNumber: event.invoiceNumber,
      },
    }
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return {
      httpStatus: 503,
      body: { error: 'Database belum dikonfigurasi.' },
    }
  }

  const runInTx = deps?.runInTransaction ?? runDrizzlePaymentTransaction
  const now = (deps?.now ?? (() => new Date()))()

  try {
    const result = await runInTx(async (tx) => {
      const orderId = await tx.findOrderIdByInvoiceNumber(event.invoiceNumber)
      if (!orderId) {
        return { kind: 'not_found' as const }
      }
      const order = await tx.findLockedOrderById(orderId)
      if (!order) {
        return { kind: 'not_found' as const }
      }
      const payment = await tx.findLockedPaymentByInvoice(event.invoiceNumber)
      if (!payment) {
        return { kind: 'not_found' as const }
      }

      const outcome = await applyVerifiedPaymentSettlementInTx({
        tx,
        payment,
        order,
        eventStatus: event.status,
        eventAmount: event.amount,
        paymentMethod: event.paymentMethod,
        rawBody: event.rawBody,
        now,
      })

      return { kind: 'ok' as const, outcome }
    })

    if (result.kind === 'not_found') {
      return {
        httpStatus: 404,
        body: { error: 'Invoice pembayaran tidak ditemukan.' },
      }
    }

    return {
      httpStatus: 200,
      body: {
        status: result.outcome,
        invoiceNumber: event.invoiceNumber,
      },
    }
  } catch (error) {
    if (error instanceof PaymentError) {
      return {
        httpStatus: error.statusCode === 503 ? 503 : 400,
        body: { error: error.message, code: error.code },
      }
    }
    throw error
  }
}

export async function getOrderPaymentSummary(
  headers: Headers,
  input: { orderId: string; reconcile?: boolean; forceReconcile?: boolean },
): Promise<OrderPaymentSummary | null> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return getOrderPaymentSummaryLogic(userRecord, input.orderId, {
    reconcile: input.reconcile,
    forceReconcile: input.forceReconcile,
  })
}

export async function createOrReuseOrderPayment(
  headers: Headers,
  input: { orderId: string },
): Promise<CreateOrderPaymentResult> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return createOrReuseOrderPaymentLogic(userRecord, input.orderId)
}

function isReusableRevisionAddonPendingPayment(
  payment: StoredPaymentRecord | null | undefined,
  addonId: string,
  amount: number,
  now: Date,
): payment is StoredPaymentRecord & { dokuPaymentUrl: string } {
  return Boolean(
    payment &&
      payment.dokuPaymentUrl &&
      payment.revisionAddonId === addonId &&
      payment.amount === amount &&
      (!payment.expiresAt || payment.expiresAt.getTime() > now.getTime()),
  )
}

function toRevisionAddonPaymentResult(params: {
  orderId: string
  addonId: string
  invoiceNumber: string
  paymentUrl: string
  amount: number
  expiresAt: Date
  reused: boolean
}): CreateRevisionAddonPaymentResult {
  return createRevisionAddonPaymentResultSchema.parse({
    orderId: params.orderId,
    addonId: params.addonId,
    invoiceNumber: params.invoiceNumber,
    paymentUrl: params.paymentUrl,
    amount: params.amount,
    expiresAt: params.expiresAt.toISOString(),
    reused: params.reused,
  })
}

/**
 * Reuses an active pending DOKU invoice for a paid extra revision addon or generates a new one
 * outside DB locks, returning the checkout redirect URL (`.../orders/${orderId}?revisionPayment=1`).
 */
export async function createOrReuseRevisionAddonPaymentLogic(
  callerUser: SessionUser | null,
  rawInput: { orderId: string; addonId: string },
  deps?: PaymentServiceDeps,
): Promise<CreateRevisionAddonPaymentResult> {
  const client = assertClientCaller(callerUser)
  const parsed = createRevisionAddonPaymentInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new PaymentError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Parameter revisi tambahan tidak valid.',
      400,
    )
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    throw new PaymentError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi di server.',
      503,
    )
  }

  const runInTx = deps?.runInTransaction ?? runDrizzlePaymentTransaction
  const now = (deps?.now ?? (() => new Date()))()

  const preflight = await runInTx(async (tx) => {
    const order = await tx.findLockedOrderById(parsed.data.orderId)
    if (!order) {
      return { kind: 'not_found_order' as const }
    }
    if (order.clientId !== client.id) {
      return { kind: 'forbidden' as const }
    }
    if (order.status !== 'delivered' || !order.activeOfferId) {
      return { kind: 'conflict_status' as const }
    }
    if (!tx.findLockedRevisionAddonById || !tx.findPendingPaymentByRevisionAddon) {
      throw new PaymentError(
        'SERVICE_UNAVAILABLE',
        'Layanan pembayaran revisi tambahan tidak tersedia.',
        503,
      )
    }

    const addon = await tx.findLockedRevisionAddonById(parsed.data.addonId)
    if (!addon || addon.orderId !== order.id) {
      return { kind: 'not_found_addon' as const }
    }

    const existingPending = await tx.findPendingPaymentByRevisionAddon(addon.id)

    if (addon.status !== 'pending') {
      return { kind: 'conflict_addon_status' as const }
    }

    const dueMinutes = computeDokuDueMinutes(addon.expiresAt, now)
    if (addon.expiresAt.getTime() < now.getTime() || dueMinutes <= 0) {
      if (tx.markRevisionAddonExpired) {
        await tx.markRevisionAddonExpired(addon.id, now)
      }
      if (existingPending) {
        await tx.markPaymentExpired(existingPending.id, {
          rawNotification: existingPending.rawNotification ?? '',
          updatedAt: now,
        })
      }
      return { kind: 'expired_addon' as const }
    }

    if (
      isReusableRevisionAddonPendingPayment(
        existingPending,
        addon.id,
        addon.price,
        now,
      )
    ) {
      return {
        kind: 'reuse' as const,
        result: toRevisionAddonPaymentResult({
          orderId: order.id,
          addonId: addon.id,
          invoiceNumber: existingPending.invoiceNumber,
          paymentUrl: existingPending.dokuPaymentUrl,
          amount: existingPending.amount,
          expiresAt: existingPending.expiresAt ?? addon.expiresAt,
          reused: true,
        }),
      }
    }

    if (existingPending) {
      await tx.markPaymentExpired(existingPending.id, {
        rawNotification: existingPending.rawNotification ?? '',
        updatedAt: now,
      })
    }

    return {
      kind: 'create' as const,
      order,
      offerId: order.activeOfferId,
      addon,
      dueMinutes,
    }
  })

  if (preflight.kind === 'not_found_order') {
    throw new PaymentError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
  }
  if (preflight.kind === 'forbidden') {
    throw new PaymentError(
      'FORBIDDEN',
      'Hanya Client pemilik pesanan yang dapat membayar revisi tambahan.',
      403,
    )
  }
  if (preflight.kind === 'conflict_status') {
    throw new PaymentError(
      'CONFLICT',
      'Pembayaran revisi tambahan hanya dapat diproses saat hasil desain berstatus Terkirim.',
      409,
    )
  }
  if (preflight.kind === 'not_found_addon') {
    throw new PaymentError(
      'NOT_FOUND',
      'Penawaran revisi tambahan tidak ditemukan.',
      404,
    )
  }
  if (preflight.kind === 'conflict_addon_status') {
    throw new PaymentError(
      'CONFLICT',
      'Penawaran revisi tambahan ini sudah diproses atau tidak aktif.',
      409,
    )
  }
  if (preflight.kind === 'expired_addon') {
    throw new PaymentError(
      'CONFLICT',
      'Batas waktu penawaran revisi tambahan 24 jam telah berakhir.',
      409,
    )
  }
  if (preflight.kind === 'reuse') {
    return preflight.result
  }

  const baseAppUrl = (
    deps?.getAppBaseUrl?.() ?? getServerEnv().BETTER_AUTH_URL
  ).replace(/\/+$/, '')
  const callbackUrl = `${baseAppUrl}/orders/${preflight.order.id}?revisionPayment=1`
  const invoiceNumber = (deps?.generateInvoiceNumber ?? generateDokuInvoiceNumber)(
    now,
  )
  const createInvoice = deps?.createCheckoutInvoice ?? createDokuCheckoutInvoice

  let dokuInvoice: Awaited<ReturnType<typeof createDokuCheckoutInvoice>>
  try {
    dokuInvoice = await createInvoice({
      orderId: preflight.order.id,
      amount: preflight.addon.price,
      invoiceNumber,
      clientName: preflight.order.clientName,
      clientEmail: preflight.order.clientEmail,
      description: 'Revisi Tambahan Desain (+1 kuota)',
      callbackUrl,
      callbackUrlResult: callbackUrl,
      paymentDueMinutes: preflight.dueMinutes,
    })
  } catch (error) {
    if (error instanceof DokuError && error.code === 'CONFIG_ERROR') {
      throw new PaymentError('SERVICE_UNAVAILABLE', error.message, 503)
    }
    throw new PaymentError(
      'SERVICE_UNAVAILABLE',
      error instanceof Error
        ? error.message
        : 'Gagal terhubung ke layanan pembayaran DOKU.',
      502,
    )
  }

  const effectiveExpiresAt =
    dokuInvoice.expiresAt.getTime() < preflight.addon.expiresAt.getTime()
      ? dokuInvoice.expiresAt
      : preflight.addon.expiresAt

  return runInTx(async (tx) => {
    const lockedOrder = await tx.findLockedOrderById(preflight.order.id)
    if (!lockedOrder || lockedOrder.status !== 'delivered') {
      throw new PaymentError(
        'CONFLICT',
        'Status pesanan telah berubah sebelum tagihan revisi disimpan.',
        409,
      )
    }

    const addon = tx.findLockedRevisionAddonById
      ? await tx.findLockedRevisionAddonById(preflight.addon.id)
      : null
    if (!addon || addon.status !== 'pending') {
      throw new PaymentError(
        'CONFLICT',
        'Status revisi tambahan telah berubah sebelum tagihan disimpan.',
        409,
      )
    }

    const raceWinner = tx.findPendingPaymentByRevisionAddon
      ? await tx.findPendingPaymentByRevisionAddon(addon.id)
      : null
    if (
      isReusableRevisionAddonPendingPayment(
        raceWinner,
        addon.id,
        addon.price,
        now,
      )
    ) {
      return toRevisionAddonPaymentResult({
        orderId: lockedOrder.id,
        addonId: addon.id,
        invoiceNumber: raceWinner.invoiceNumber,
        paymentUrl: raceWinner.dokuPaymentUrl,
        amount: raceWinner.amount,
        expiresAt: raceWinner.expiresAt ?? preflight.addon.expiresAt,
        reused: true,
      })
    }

    if (raceWinner) {
      await tx.markPaymentExpired(raceWinner.id, {
        rawNotification: raceWinner.rawNotification ?? '',
        updatedAt: now,
      })
    }

    const resolveConflictFallback = async () => {
      const concurrent = tx.findPendingPaymentByRevisionAddon
        ? await tx.findPendingPaymentByRevisionAddon(addon.id)
        : null
      if (
        isReusableRevisionAddonPendingPayment(
          concurrent,
          addon.id,
          addon.price,
          now,
        )
      ) {
        return toRevisionAddonPaymentResult({
          orderId: lockedOrder.id,
          addonId: addon.id,
          invoiceNumber: concurrent.invoiceNumber,
          paymentUrl: concurrent.dokuPaymentUrl,
          amount: concurrent.amount,
          expiresAt: concurrent.expiresAt ?? effectiveExpiresAt,
          reused: true,
        })
      }
      return null
    }

    try {
      const inserted = await tx.insertPendingPayment({
        orderId: lockedOrder.id,
        offerId: preflight.offerId,
        revisionAddonId: addon.id,
        invoiceNumber: dokuInvoice.invoiceNumber,
        amount: addon.price,
        dokuPaymentUrl: dokuInvoice.paymentUrl,
        dokuSessionId: dokuInvoice.sessionId ?? null,
        expiresAt: effectiveExpiresAt,
      })

      if (!inserted) {
        const fallback = await resolveConflictFallback()
        if (fallback) {
          return fallback
        }
        throw new PaymentError(
          'CONFLICT',
          'Tagihan pembayaran aktif sudah ada untuk pesanan ini.',
          409,
        )
      }

      return toRevisionAddonPaymentResult({
        orderId: lockedOrder.id,
        addonId: addon.id,
        invoiceNumber: inserted.invoiceNumber,
        paymentUrl: dokuInvoice.paymentUrl,
        amount: inserted.amount,
        expiresAt: effectiveExpiresAt,
        reused: false,
      })
    } catch (insertError) {
      if (isPgUniqueViolation(insertError)) {
        const fallback = await resolveConflictFallback()
        if (fallback) {
          return fallback
        }
      }
      throw insertError
    }
  })
}

/**
 * Checks DOKU Check Status API for a pending extra revision invoice and atomically settles
 * the addon (+1 revision quota + append-only ledger entry) without waiting for webhooks.
 */
export async function reconcileRevisionAddonPaymentLogic(
  callerUser: SessionUser | null,
  rawInput: { orderId: string; addonId: string },
  deps?: PaymentServiceDeps,
): Promise<{
  addonId: string
  status: RevisionAddonStatus
  paymentStatus: PaymentStatus | null
  settled: boolean
}> {
  const client = assertClientCaller(callerUser)
  const parsed = reconcileRevisionAddonPaymentInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new PaymentError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Parameter rekonsiliasi tidak valid.',
      400,
    )
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    throw new PaymentError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi di server.',
      503,
    )
  }

  const runInTx = deps?.runInTransaction ?? runDrizzlePaymentTransaction
  const now = (deps?.now ?? (() => new Date()))()

  const lookup = await runInTx(async (tx) => {
    const order = await tx.findLockedOrderById(parsed.data.orderId)
    if (!order) {
      return { kind: 'not_found_order' as const }
    }
    if (order.clientId !== client.id) {
      return { kind: 'forbidden' as const }
    }
    if (!tx.findLockedRevisionAddonById || !tx.findPendingPaymentByRevisionAddon) {
      throw new PaymentError(
        'SERVICE_UNAVAILABLE',
        'Layanan rekonsiliasi revisi tambahan tidak tersedia.',
        503,
      )
    }

    const addon = await tx.findLockedRevisionAddonById(parsed.data.addonId)
    if (!addon || addon.orderId !== order.id) {
      return { kind: 'not_found_addon' as const }
    }

    const pendingPayment = await tx.findPendingPaymentByRevisionAddon(addon.id)
    return { kind: 'ready' as const, addon, pendingPayment }
  })

  if (lookup.kind === 'not_found_order') {
    throw new PaymentError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
  }
  if (lookup.kind === 'forbidden') {
    throw new PaymentError(
      'FORBIDDEN',
      'Kamu tidak memiliki akses ke pesanan ini.',
      403,
    )
  }
  if (lookup.kind === 'not_found_addon') {
    throw new PaymentError(
      'NOT_FOUND',
      'Penawaran revisi tambahan tidak ditemukan.',
      404,
    )
  }

  if (lookup.addon.status === 'paid') {
    return {
      addonId: lookup.addon.id,
      status: 'paid',
      paymentStatus: 'paid',
      settled: true,
    }
  }

  if (lookup.addon.status !== 'pending' || !lookup.pendingPayment) {
    return {
      addonId: lookup.addon.id,
      status: lookup.addon.status,
      paymentStatus: lookup.pendingPayment?.status ?? null,
      settled: false,
    }
  }

  const checkStatus = deps?.checkStatus ?? checkDokuOrderStatus
  let settled = false
  let latestAddonStatus: RevisionAddonStatus = lookup.addon.status
  let latestPaymentStatus: PaymentStatus | null = lookup.pendingPayment.status

  try {
    const statusResult = await checkStatus(lookup.pendingPayment.invoiceNumber)
    if (
      statusResult &&
      (statusResult.status === 'paid' || statusResult.status === 'expired')
    ) {
      const targetInvoice = lookup.pendingPayment.invoiceNumber
      const outcome = await runInTx(async (tx) => {
        const orderId = await tx.findOrderIdByInvoiceNumber(targetInvoice)
        if (!orderId) return 'ignored' as const
        const lockedOrder = await tx.findLockedOrderById(orderId)
        if (!lockedOrder) return 'ignored' as const
        const lockedPayment = await tx.findLockedPaymentByInvoice(targetInvoice)
        if (!lockedPayment) return 'ignored' as const

        return applyVerifiedPaymentSettlementInTx({
          tx,
          payment: lockedPayment,
          order: lockedOrder,
          eventStatus: statusResult.status,
          eventAmount: statusResult.amount,
          paymentMethod: statusResult.paymentMethod,
          rawBody: statusResult.rawBody,
          now,
        })
      })

      if (outcome === 'settled' || outcome === 'already_processed') {
        settled = true
        latestAddonStatus = 'paid'
        latestPaymentStatus = 'paid'
      } else if (outcome === 'expired') {
        latestAddonStatus = 'expired'
        latestPaymentStatus = 'expired'
      }
    }
  } catch {
    // Non-fatal during polling
  }

  return {
    addonId: lookup.addon.id,
    status: latestAddonStatus,
    paymentStatus: latestPaymentStatus,
    settled,
  }
}

export async function createOrReuseRevisionAddonPayment(
  headers: Headers,
  input: { orderId: string; addonId: string },
): Promise<CreateRevisionAddonPaymentResult> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return createOrReuseRevisionAddonPaymentLogic(userRecord, input)
}

export async function reconcileRevisionAddonPayment(
  headers: Headers,
  input: { orderId: string; addonId: string },
) {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return reconcileRevisionAddonPaymentLogic(userRecord, input)
}

export async function processDokuWebhookRequest(
  headers: Record<string, string | undefined>,
  rawBody: string,
) {
  return processDokuWebhookLogic(headers, rawBody)
}

export function validateOrderIdForPayment(rawOrderId: string): string {
  return orderIdParamSchema.parse({ orderId: rawOrderId }).orderId
}

export { getPaymentExpiryAt }
