import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { db } from '@/server/db/index.ts'
import {
  deliveries,
  ledgerEntries,
  messages,
  offers,
  orders,
  payments,
  reviews,
  revisionAddons,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import { OrderError } from '@/server/services/orders.ts'
import { orderChatRoomHub } from '@/server/ws/chat-room-hub.ts'
import type { ChatRoomHub } from '@/server/ws/chat-room-hub.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import { chatMessageItemSchema } from '@/lib/schema/chat.ts'
import {
  approveOrderDesignInputSchema,
  cancelOrDeclineExtraRevisionInputSchema,
  computeOrderDeadline,
  orderReviewItemSchema,
  proposeExtraRevisionInputSchema,
  requestOrderRevisionInputSchema,
  resolveNextVersionMeta,
  startOrderWorkInputSchema,
  submitDeliveryVersionInputSchema,
  submitOrderReviewInputSchema,
  validateOrderScopedDeliveryKey,
} from '@/lib/schema/deliveries.ts'
import type {
  ApproveOrderDesignInput,
  CancelOrDeclineExtraRevisionInput,
  OrderReviewItem,
  ProposeExtraRevisionInput,
  RequestOrderRevisionInput,
  StartOrderWorkInput,
} from '@/lib/schema/deliveries.ts'
import type {
  OfferStatus,
  OrderStatus,
  RevisionAddonStatus,
} from '@/lib/schema/domain.ts'
import {
  REVISION_ADDON_VALIDITY_WINDOW_MS,
  canTransitionOrderStatus,
  orderRevisionAddonItemSchema,
  resolveEffectiveOrderStatus,
} from '@/lib/schema/orders.ts'
import type { OrderRevisionAddonItem } from '@/lib/schema/orders.ts'

export interface LockedOfferSummary {
  id: string
  orderId: string
  designerId: string
  price: number
  durationDays: number
  deliverables: string[]
  maxRevisions: number | null
  status: OfferStatus
  expiresAt: Date
  createdAt: Date
}

export interface LockedOrderForDelivery {
  id: string
  clientId: string
  clientName: string
  designerId: string
  designerName: string
  status: OrderStatus
  activeOfferId: string | null
  activeOffer: LockedOfferSummary | null
  workStartedAt: Date | null
  deadlineAt: Date | null
  paymentExpiresAt: Date | null
  completedAt: Date | null
  revisionsUsed: number
  extraRevisionsGranted?: number
  paidRevisionAddonsTotal?: number
  paymentReceivedAmount: number
  createdAt: Date
  updatedAt: Date
}

export interface StoredRevisionAddonRecord {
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

export interface StoredDeliveryRecord {
  id: string
  orderId: string
  versionNumber: number
  versionLabel: string
  previewUrls: string[]
  finalFileKeys: string[]
  designerNotes: string | null
  isFinalApproved: boolean
  createdAt: Date
}

export interface StoredRevisionMessageRecord {
  id: string
  orderId: string
  senderId: string
  messageType: 'revision_note'
  content: string
  createdAt: Date
}

export interface StoredReviewRecord {
  id: string
  orderId: string
  clientId: string
  designerId: string
  rating: number
  comment: string | null
  createdAt: Date
}

export interface DeliveryTx {
  findLockedOrderById: (
    orderId: string,
  ) => Promise<LockedOrderForDelivery | null>
  listOrderDeliveries: (orderId: string) => Promise<StoredDeliveryRecord[]>
  markOrderInProgress: (
    orderId: string,
    patch: { workStartedAt: Date; deadlineAt: Date; updatedAt: Date },
  ) => Promise<boolean>
  insertDeliveryAndMarkDelivered: (payload: {
    orderId: string
    versionNumber: number
    versionLabel: string
    previewUrls: string[]
    finalFileKeys: string[]
    designerNotes: string | null
    createdAt: Date
  }) => Promise<StoredDeliveryRecord>
  incrementRevisionAndInsertNote: (payload: {
    orderId: string
    senderId: string
    nextRevisionsUsed: number
    revisionNote: string
    createdAt: Date
  }) => Promise<StoredRevisionMessageRecord>
  approveOrderDesignInTx: (payload: {
    orderId: string
    deliveryId: string
    designerId: string
    amount: number
    notes: string
    completedAt: Date
  }) => Promise<void>
  findReviewByOrderId: (orderId: string) => Promise<StoredReviewRecord | null>
  insertOrderReview: (payload: {
    orderId: string
    clientId: string
    designerId: string
    rating: number
    comment: string | null
    createdAt: Date
  }) => Promise<StoredReviewRecord>
  listRevisionAddons?: (orderId: string) => Promise<StoredRevisionAddonRecord[]>
  expireStaleRevisionAddonsAndPayments?: (
    orderId: string,
    now: Date,
  ) => Promise<void>
  insertRevisionAddon?: (payload: {
    orderId: string
    designerId: string
    price: number
    notes: string | null
    expiresAt: Date
    createdAt: Date
  }) => Promise<StoredRevisionAddonRecord>
  updateRevisionAddonStatusAndExpirePayment?: (payload: {
    orderId: string
    addonId: string
    status: 'cancelled' | 'declined'
    updatedAt: Date
  }) => Promise<boolean>
}

export interface DeliveryServiceDeps {
  isDbConfigured?: () => boolean
  now?: () => Date
  roomHub?: ChatRoomHub
  runInTransaction?: <T>(cb: (tx: DeliveryTx) => Promise<T>) => Promise<T>
}

export interface StartOrderWorkResult {
  orderId: string
  status: 'in_progress'
  workStartedAt: string
  deadlineAt: string
}

export interface SubmitDeliveryVersionResult {
  deliveryId: string
  orderId: string
  versionNumber: number
  versionLabel: string
  orderStatus: 'delivered'
  createdAt: string
}

export interface RequestOrderRevisionResult {
  orderId: string
  orderStatus: 'revision_requested'
  revisionsUsed: number
  messageId: string
  createdAt: string
}

export interface ApproveOrderDesignResult {
  orderId: string
  status: 'completed'
  approvedDeliveryId: string
  releasedAmount: number
  completedAt: string
}

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
}

function dedupePreserveOrder(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const clean = raw.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}

/** Runs an atomic Drizzle PostgreSQL transaction for post-escrow delivery, revision, approval, and review mutations. */
export async function runDrizzleDeliveryTransaction<T>(
  cb: (tx: DeliveryTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (drizzleTx) => {
    const tx: DeliveryTx = {
      findLockedOrderById: async (orderId) => {
        const orderRows = await drizzleTx
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .for('update')
          .limit(1)

        const orderRow = orderRows.at(0)
        if (!orderRow) {
          return null
        }

        const [
          clientRows,
          designerRows,
          offerRows,
          paymentLedgerRows,
          paidAddonRows,
        ] = await Promise.all([
          drizzleTx
            .select({ name: user.name })
            .from(user)
            .where(eq(user.id, orderRow.clientId))
            .limit(1),
          drizzleTx
            .select({ name: user.name })
            .from(user)
            .where(eq(user.id, orderRow.designerId))
            .limit(1),
          orderRow.activeOfferId
            ? drizzleTx
                .select()
                .from(offers)
                .where(eq(offers.id, orderRow.activeOfferId))
                .limit(1)
            : Promise.resolve([]),
          drizzleTx
            .select({
              totalAmount: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)::int`,
            })
            .from(ledgerEntries)
            .where(
              and(
                eq(ledgerEntries.orderId, orderRow.id),
                eq(ledgerEntries.entryType, 'payment_received'),
              ),
            ),
          drizzleTx
            .select({
              totalAmount: sql<number>`coalesce(sum(${revisionAddons.price}), 0)::int`,
            })
            .from(revisionAddons)
            .where(
              and(
                eq(revisionAddons.orderId, orderRow.id),
                eq(revisionAddons.status, 'paid'),
              ),
            ),
        ])

        const activeOffer = offerRows.at(0) ?? null

        return {
          id: orderRow.id,
          clientId: orderRow.clientId,
          clientName: clientRows.at(0)?.name ?? 'Klien',
          designerId: orderRow.designerId,
          designerName: designerRows.at(0)?.name ?? 'Desainer',
          status: orderRow.status,
          activeOfferId: orderRow.activeOfferId,
          activeOffer: activeOffer
            ? {
                id: activeOffer.id,
                orderId: activeOffer.orderId,
                designerId: activeOffer.designerId,
                price: activeOffer.price,
                durationDays: activeOffer.durationDays,
                deliverables: activeOffer.deliverables,
                maxRevisions: activeOffer.maxRevisions,
                status: activeOffer.status,
                expiresAt: activeOffer.expiresAt,
                createdAt: activeOffer.createdAt,
              }
            : null,
          workStartedAt: orderRow.workStartedAt,
          deadlineAt: orderRow.deadlineAt,
          paymentExpiresAt: orderRow.paymentExpiresAt,
          completedAt: orderRow.completedAt,
          revisionsUsed: orderRow.revisionsUsed,
          extraRevisionsGranted: orderRow.extraRevisionsGranted,
          paidRevisionAddonsTotal: Number(
            paidAddonRows.at(0)?.totalAmount ?? 0,
          ),
          paymentReceivedAmount: Number(
            paymentLedgerRows.at(0)?.totalAmount ?? 0,
          ),
          createdAt: orderRow.createdAt,
          updatedAt: orderRow.updatedAt,
        }
      },

      listOrderDeliveries: async (orderId) => {
        return drizzleTx
          .select()
          .from(deliveries)
          .where(eq(deliveries.orderId, orderId))
          .orderBy(asc(deliveries.versionNumber))
      },

      markOrderInProgress: async (orderId, patch) => {
        const updated = await drizzleTx
          .update(orders)
          .set({
            status: 'in_progress',
            workStartedAt: patch.workStartedAt,
            deadlineAt: patch.deadlineAt,
            updatedAt: patch.updatedAt,
          })
          .where(
            and(eq(orders.id, orderId), eq(orders.status, 'consultation')),
          )
          .returning({ id: orders.id })
        return updated.length > 0
      },

      insertDeliveryAndMarkDelivered: async (payload) => {
        const inserted = await drizzleTx
          .insert(deliveries)
          .values({
            orderId: payload.orderId,
            versionNumber: payload.versionNumber,
            versionLabel: payload.versionLabel,
            previewUrls: payload.previewUrls,
            finalFileKeys: payload.finalFileKeys,
            designerNotes: payload.designerNotes,
            isFinalApproved: false,
            createdAt: payload.createdAt,
          })
          .returning()

        const created = inserted.at(0)
        if (!created) {
          throw new OrderError(
            'SERVICE_UNAVAILABLE',
            'Gagal menyimpan versi desain.',
            500,
          )
        }

        await drizzleTx
          .update(orders)
          .set({
            status: 'delivered',
            updatedAt: payload.createdAt,
          })
          .where(eq(orders.id, payload.orderId))

        return created
      },

      incrementRevisionAndInsertNote: async (payload) => {
        await drizzleTx
          .update(orders)
          .set({
            status: 'revision_requested',
            revisionsUsed: payload.nextRevisionsUsed,
            updatedAt: payload.createdAt,
          })
          .where(and(eq(orders.id, payload.orderId), eq(orders.status, 'delivered')))

        const insertedMsg = await drizzleTx
          .insert(messages)
          .values({
            orderId: payload.orderId,
            senderId: payload.senderId,
            messageType: 'revision_note',
            content: payload.revisionNote,
            attachmentKey: null,
            attachmentName: null,
            attachmentMime: null,
            attachmentSize: null,
            createdAt: payload.createdAt,
          })
          .returning()

        const msgRow = insertedMsg.at(0)
        if (!msgRow) {
          throw new OrderError(
            'SERVICE_UNAVAILABLE',
            'Gagal menyimpan catatan revisi ke ruang chat.',
            500,
          )
        }

        return {
          id: msgRow.id,
          orderId: msgRow.orderId,
          senderId: msgRow.senderId,
          messageType: 'revision_note',
          content: msgRow.content,
          createdAt: msgRow.createdAt,
        }
      },

      approveOrderDesignInTx: async (payload) => {
        await drizzleTx
          .update(deliveries)
          .set({ isFinalApproved: false })
          .where(
            and(
              eq(deliveries.orderId, payload.orderId),
              eq(deliveries.isFinalApproved, true),
            ),
          )

        await drizzleTx
          .update(deliveries)
          .set({ isFinalApproved: true })
          .where(
            and(
              eq(deliveries.id, payload.deliveryId),
              eq(deliveries.orderId, payload.orderId),
            ),
          )

        await drizzleTx
          .update(orders)
          .set({
            status: 'completed',
            completedAt: payload.completedAt,
            updatedAt: payload.completedAt,
          })
          .where(
            and(eq(orders.id, payload.orderId), eq(orders.status, 'delivered')),
          )

        await drizzleTx
          .update(revisionAddons)
          .set({
            status: 'cancelled',
            updatedAt: payload.completedAt,
          })
          .where(
            and(
              eq(revisionAddons.orderId, payload.orderId),
              eq(revisionAddons.status, 'pending'),
            ),
          )

        await drizzleTx
          .update(payments)
          .set({
            status: 'expired',
            updatedAt: payload.completedAt,
          })
          .where(
            and(
              eq(payments.orderId, payload.orderId),
              eq(payments.status, 'pending'),
              isNotNull(payments.revisionAddonId),
            ),
          )

        await drizzleTx
          .insert(ledgerEntries)
          .values({
            orderId: payload.orderId,
            designerId: payload.designerId,
            entryType: 'escrow_release',
            referenceId: null,
            amount: payload.amount,
            notes: payload.notes,
            createdAt: payload.completedAt,
          })
          .onConflictDoNothing({
            target: [ledgerEntries.orderId, ledgerEntries.entryType],
            where: isNull(ledgerEntries.referenceId),
          })
      },

      findReviewByOrderId: async (orderId) => {
        const rows = await drizzleTx
          .select()
          .from(reviews)
          .where(eq(reviews.orderId, orderId))
          .limit(1)
        return rows.at(0) ?? null
      },

      insertOrderReview: async (payload) => {
        const rows = await drizzleTx
          .insert(reviews)
          .values({
            orderId: payload.orderId,
            clientId: payload.clientId,
            designerId: payload.designerId,
            rating: payload.rating,
            comment: payload.comment,
            createdAt: payload.createdAt,
          })
          .returning()
        const row = rows.at(0)
        if (!row) {
          throw new OrderError(
            'SERVICE_UNAVAILABLE',
            'Gagal menyimpan ulasan pesanan.',
            500,
          )
        }
        return row
      },

      listRevisionAddons: async (orderId) => {
        return drizzleTx
          .select()
          .from(revisionAddons)
          .where(eq(revisionAddons.orderId, orderId))
          .orderBy(asc(revisionAddons.createdAt))
      },

      expireStaleRevisionAddonsAndPayments: async (orderId, now) => {
        const expiredRows = await drizzleTx
          .update(revisionAddons)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(revisionAddons.orderId, orderId),
              eq(revisionAddons.status, 'pending'),
              lt(revisionAddons.expiresAt, now),
            ),
          )
          .returning({ id: revisionAddons.id })

        const expiredIds = expiredRows.map((row) => row.id)
        if (expiredIds.length > 0) {
          await drizzleTx
            .update(payments)
            .set({ status: 'expired', updatedAt: now })
            .where(
              and(
                eq(payments.orderId, orderId),
                eq(payments.status, 'pending'),
                inArray(payments.revisionAddonId, expiredIds),
              ),
            )
        }
      },

      insertRevisionAddon: async (payload) => {
        const rows = await drizzleTx
          .insert(revisionAddons)
          .values({
            orderId: payload.orderId,
            designerId: payload.designerId,
            price: payload.price,
            notes: payload.notes,
            status: 'pending',
            expiresAt: payload.expiresAt,
            createdAt: payload.createdAt,
            updatedAt: payload.createdAt,
          })
          .returning()
        const row = rows.at(0)
        if (!row) {
          throw new OrderError(
            'SERVICE_UNAVAILABLE',
            'Gagal menyimpan penawaran revisi tambahan.',
            500,
          )
        }
        return row
      },

      updateRevisionAddonStatusAndExpirePayment: async (payload) => {
        const updated = await drizzleTx
          .update(revisionAddons)
          .set({ status: payload.status, updatedAt: payload.updatedAt })
          .where(
            and(
              eq(revisionAddons.id, payload.addonId),
              eq(revisionAddons.orderId, payload.orderId),
              eq(revisionAddons.status, 'pending'),
            ),
          )
          .returning({ id: revisionAddons.id })

        if (updated.length === 0) {
          return false
        }

        await drizzleTx
          .update(payments)
          .set({ status: 'expired', updatedAt: payload.updatedAt })
          .where(
            and(
              eq(payments.orderId, payload.orderId),
              eq(payments.revisionAddonId, payload.addonId),
              eq(payments.status, 'pending'),
              isNotNull(payments.revisionAddonId),
            ),
          )

        return true
      },
    }

    return cb(tx)
  })
}

function assertAuthenticatedCaller(caller: SessionUser | null): SessionUser {
  if (!caller) {
    throw new OrderError(
      'UNAUTHORIZED',
      'Silakan masuk untuk mengelola pengiriman pesanan.',
      401,
    )
  }
  return caller
}

function assertDbReady(deps?: DeliveryServiceDeps): void {
  const configured = (deps?.isDbConfigured ?? defaultIsDbConfigured)()
  if (!configured) {
    throw new OrderError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi.',
      503,
    )
  }
}

function deriveEffectiveStatus(
  locked: LockedOrderForDelivery,
  now: Date,
): OrderStatus {
  return resolveEffectiveOrderStatus({
    status: locked.status,
    createdAt: locked.createdAt,
    activeOfferExpiresAt: locked.activeOffer?.expiresAt ?? null,
    paymentExpiresAt: locked.paymentExpiresAt,
    paymentUpdatedAt:
      locked.status === 'awaiting_payment' ? locked.updatedAt : null,
    now,
  })
}

/**
 * Transitions an escrow-funded `consultation` order to `in_progress` and stamps
 * `workStartedAt` + `deadlineAt` (`workStartedAt + durationDays`) per `FR-15`.
 */
export async function startOrderWorkLogic(
  caller: SessionUser | null,
  rawInput: StartOrderWorkInput,
  deps?: DeliveryServiceDeps,
): Promise<StartOrderWorkResult> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = startOrderWorkInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'ID pesanan tidak valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya desainer pesanan yang dapat memulai pengerjaan.',
        403,
      )
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (
      effectiveStatus !== 'consultation' ||
      !canTransitionOrderStatus(effectiveStatus, 'in_progress')
    ) {
      throw new OrderError(
        'CONFLICT',
        'Pengerjaan hanya dapat dimulai saat pesanan berada pada tahap Konsultasi.',
        409,
      )
    }

    if (!locked.activeOffer || locked.activeOffer.status !== 'accepted') {
      throw new OrderError(
        'CONFLICT',
        'Penawaran aktif yang disetujui belum ditemukan.',
        409,
      )
    }

    const workStartedAt = now
    const deadlineAt = computeOrderDeadline(
      workStartedAt,
      locked.activeOffer.durationDays,
    )
    const updated = await tx.markOrderInProgress(locked.id, {
      workStartedAt,
      deadlineAt,
      updatedAt: now,
    })
    if (!updated) {
      throw new OrderError(
        'CONFLICT',
        'Status pesanan sudah berubah sebelum pengerjaan dimulai.',
        409,
      )
    }

    return {
      orderId: locked.id,
      status: 'in_progress',
      workStartedAt: workStartedAt.toISOString(),
      deadlineAt: deadlineAt.toISOString(),
    }
  })
}

/**
 * Validates ownership & R2 keys, persists a new delivery version (`v1`, `v2`, `Final`),
 * and transitions the order from `in_progress` / `revision_requested` to `delivered` (`FR-16`).
 */
export async function submitDeliveryVersionLogic(
  caller: SessionUser | null,
  rawInput: z.input<typeof submitDeliveryVersionInputSchema>,
  deps?: DeliveryServiceDeps,
): Promise<SubmitDeliveryVersionResult> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = submitDeliveryVersionInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Data pengiriman versi belum valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  const cleanPreviewKeys = dedupePreserveOrder(parsed.data.previewKeys)
  const cleanFinalKeys = dedupePreserveOrder(parsed.data.finalFileKeys)

  if (cleanPreviewKeys.length === 0 || cleanFinalKeys.length === 0) {
    throw new OrderError(
      'VALIDATION_ERROR',
      'Minimal 1 gambar preview dan 1 file final wajib disertakan.',
      400,
    )
  }

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya desainer pesanan yang dapat mengunggah versi desain.',
        403,
      )
    }

    for (const key of cleanPreviewKeys) {
      const check = validateOrderScopedDeliveryKey({
        orderId: locked.id,
        designerId: locked.designerId,
        subPurpose: 'delivery_preview',
        objectKey: key,
      })
      if (!check.valid) {
        throw new OrderError(
          check.isSecurityViolation ? 'FORBIDDEN' : 'VALIDATION_ERROR',
          check.reason ?? 'Key preview R2 tidak valid.',
          check.isSecurityViolation ? 403 : 400,
        )
      }
    }

    for (const key of cleanFinalKeys) {
      const check = validateOrderScopedDeliveryKey({
        orderId: locked.id,
        designerId: locked.designerId,
        subPurpose: 'delivery_final',
        objectKey: key,
      })
      if (!check.valid) {
        throw new OrderError(
          check.isSecurityViolation ? 'FORBIDDEN' : 'VALIDATION_ERROR',
          check.reason ?? 'Key file final R2 tidak valid.',
          check.isSecurityViolation ? 403 : 400,
        )
      }
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (
      (effectiveStatus !== 'in_progress' &&
        effectiveStatus !== 'revision_requested') ||
      !canTransitionOrderStatus(effectiveStatus, 'delivered')
    ) {
      throw new OrderError(
        'CONFLICT',
        'Versi desain hanya dapat dikirim saat pesanan Sedang Dikerjakan atau Perlu Revisi.',
        409,
      )
    }

    const existing = await tx.listOrderDeliveries(locked.id)
    const { versionNumber, versionLabel } = resolveNextVersionMeta(
      existing,
      parsed.data.markAsFinal,
    )

    const inserted = await tx.insertDeliveryAndMarkDelivered({
      orderId: locked.id,
      versionNumber,
      versionLabel,
      previewUrls: cleanPreviewKeys,
      finalFileKeys: cleanFinalKeys,
      designerNotes: parsed.data.designerNotes,
      createdAt: now,
    })

    return {
      deliveryId: inserted.id,
      orderId: locked.id,
      versionNumber: inserted.versionNumber,
      versionLabel: inserted.versionLabel,
      orderStatus: 'delivered',
      createdAt: inserted.createdAt.toISOString(),
    }
  })
}

/**
 * Transitions a `delivered` order to `revision_requested`, enforces `maxRevisions` (`FR-17`),
 * atomically writes a `revision_note` message, and broadcasts it over WebSocket post-commit.
 */
export async function requestOrderRevisionLogic(
  caller: SessionUser | null,
  rawInput: RequestOrderRevisionInput,
  deps?: DeliveryServiceDeps,
): Promise<RequestOrderRevisionResult> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = requestOrderRevisionInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Catatan revisi belum valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  const committed = await runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.clientId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya klien pesanan yang dapat mengajukan permintaan revisi.',
        403,
      )
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (
      effectiveStatus !== 'delivered' ||
      !canTransitionOrderStatus(effectiveStatus, 'revision_requested')
    ) {
      throw new OrderError(
        'CONFLICT',
        'Revisi hanya dapat diajukan saat hasil desain berstatus Terkirim.',
        409,
      )
    }

    const maxRevisions = locked.activeOffer?.maxRevisions ?? null
    const extraGranted = locked.extraRevisionsGranted ?? 0
    if (
      maxRevisions !== null &&
      locked.revisionsUsed >= maxRevisions + extraGranted
    ) {
      throw new OrderError(
        'CONFLICT',
        'Kuota revisi pada penawaran ini sudah habis. Desainer dapat mengajukan biaya revisi tambahan, atau setujui desain untuk menyelesaikan pesanan.',
        409,
      )
    }

    const nextRevisionsUsed = locked.revisionsUsed + 1
    const savedMsg = await tx.incrementRevisionAndInsertNote({
      orderId: locked.id,
      senderId: actor.id,
      nextRevisionsUsed,
      revisionNote: parsed.data.revisionNote,
      createdAt: now,
    })

    return {
      orderId: locked.id,
      senderName: locked.clientName,
      revisionsUsed: nextRevisionsUsed,
      savedMsg,
    }
  })

  const message = chatMessageItemSchema.parse({
    id: committed.savedMsg.id,
    orderId: committed.orderId,
    senderId: committed.savedMsg.senderId,
    senderName: committed.senderName,
    messageType: 'revision_note',
    content: committed.savedMsg.content,
    attachmentKey: null,
    attachmentName: null,
    attachmentMime: null,
    attachmentSize: null,
    signedAttachmentUrl: null,
    readAt: null,
    createdAt: committed.savedMsg.createdAt.toISOString(),
    deliveryStatus: 'sent',
  })

  const roomHub = deps?.roomHub ?? orderChatRoomHub
  roomHub.broadcastToOrder(committed.orderId, {
    type: 'message_new',
    message,
  })

  return {
    orderId: committed.orderId,
    orderStatus: 'revision_requested',
    revisionsUsed: committed.revisionsUsed,
    messageId: committed.savedMsg.id,
    createdAt: committed.savedMsg.createdAt.toISOString(),
  }
}

/**
 * Atomically approves a delivered design (`delivered -> completed`), marks the approved
 * delivery version, and inserts an append-only `escrow_release` ledger entry (`FR-17`–`FR-18`).
 */
export async function approveOrderDesignLogic(
  caller: SessionUser | null,
  rawInput: ApproveOrderDesignInput,
  deps?: DeliveryServiceDeps,
): Promise<ApproveOrderDesignResult> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = approveOrderDesignInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Parameter persetujuan tidak valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.clientId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya klien pesanan yang dapat menyetujui hasil desain.',
        403,
      )
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (
      effectiveStatus !== 'delivered' ||
      !canTransitionOrderStatus(effectiveStatus, 'completed')
    ) {
      throw new OrderError(
        'CONFLICT',
        'Desain hanya dapat disetujui saat pesanan berstatus Terkirim.',
        409,
      )
    }

    const expectedEscrowAmount =
      (locked.activeOffer?.price ?? 0) + (locked.paidRevisionAddonsTotal ?? 0)
    if (
      !locked.activeOffer ||
      locked.activeOffer.price <= 0 ||
      locked.paymentReceivedAmount !== expectedEscrowAmount
    ) {
      throw new OrderError(
        'CONFLICT',
        'Dana escrow yang valid untuk pesanan ini belum ditemukan.',
        409,
      )
    }

    const orderDeliveries = await tx.listOrderDeliveries(locked.id)
    if (orderDeliveries.length === 0) {
      throw new OrderError(
        'CONFLICT',
        'Belum ada versi desain yang diunggah oleh desainer.',
        409,
      )
    }

    const targetDelivery = parsed.data.deliveryId
      ? orderDeliveries.find((d) => d.id === parsed.data.deliveryId)
      : orderDeliveries[orderDeliveries.length - 1]

    if (!targetDelivery) {
      throw new OrderError(
        'NOT_FOUND',
        'Versi desain yang dipilih tidak ditemukan pada pesanan ini.',
        404,
      )
    }

    const releaseAmount = expectedEscrowAmount
    const ledgerNotes = `Pelepasan dana escrow untuk pesanan #${locked.id.slice(0, 8)} (${targetDelivery.versionLabel})`

    await tx.approveOrderDesignInTx({
      orderId: locked.id,
      deliveryId: targetDelivery.id,
      designerId: locked.designerId,
      amount: releaseAmount,
      notes: ledgerNotes,
      completedAt: now,
    })

    return {
      orderId: locked.id,
      status: 'completed',
      approvedDeliveryId: targetDelivery.id,
      releasedAmount: releaseAmount,
      completedAt: now.toISOString(),
    }
  })
}

function isDuplicateReviewError(err: unknown): boolean {
  const visited = new Set<object>()
  let current: unknown = err
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current)
    const record = current as {
      code?: unknown
      constraint?: unknown
      message?: unknown
      cause?: unknown
    }
    const code = record.code
    const constraint = String(record.constraint ?? '')
    const message = String(record.message ?? '')
    if (
      code === '23505' ||
      constraint === 'reviews_order_uidx' ||
      message.includes('reviews_order_uidx') ||
      message.toLowerCase().includes('duplicate key')
    ) {
      return true
    }
    current = record.cause
  }
  return false
}

/**
 * Persists a single verified Client 1–5 star rating and optional comment for a
 * `completed` order (`FR-18b`).
 */
export async function submitOrderReviewLogic(
  caller: SessionUser | null,
  rawInput: z.input<typeof submitOrderReviewInputSchema>,
  deps?: DeliveryServiceDeps,
): Promise<OrderReviewItem> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = submitOrderReviewInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Isian ulasan belum valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction
  const cleanComment = parsed.data.comment?.trim() || null

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.clientId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya klien pesanan yang dapat memberikan ulasan.',
        403,
      )
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (effectiveStatus !== 'completed') {
      throw new OrderError(
        'CONFLICT',
        'Ulasan hanya dapat dikirim setelah pesanan selesai disetujui.',
        409,
      )
    }

    const existing = await tx.findReviewByOrderId(locked.id)
    if (existing) {
      throw new OrderError(
        'CONFLICT',
        'Ulasan untuk pesanan ini sudah dikirim sebelumnya.',
        409,
      )
    }

    let inserted: StoredReviewRecord
    try {
      inserted = await tx.insertOrderReview({
        orderId: locked.id,
        clientId: actor.id,
        designerId: locked.designerId,
        rating: parsed.data.rating,
        comment: cleanComment,
        createdAt: now,
      })
    } catch (err) {
      if (isDuplicateReviewError(err)) {
        throw new OrderError(
          'CONFLICT',
          'Ulasan untuk pesanan ini sudah dikirim sebelumnya.',
          409,
        )
      }
      throw err
    }

    return orderReviewItemSchema.parse({
      id: inserted.id,
      orderId: inserted.orderId,
      clientId: inserted.clientId,
      designerId: inserted.designerId,
      rating: inserted.rating,
      comment: inserted.comment,
      createdAt: inserted.createdAt.toISOString(),
    })
  })
}

export async function startOrderWork(
  headers: Headers,
  input: StartOrderWorkInput,
): Promise<StartOrderWorkResult> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return startOrderWorkLogic(viewer, input)
}

export async function submitDeliveryVersion(
  headers: Headers,
  input: z.input<typeof submitDeliveryVersionInputSchema>,
): Promise<SubmitDeliveryVersionResult> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return submitDeliveryVersionLogic(viewer, input)
}

export async function requestOrderRevision(
  headers: Headers,
  input: RequestOrderRevisionInput,
): Promise<RequestOrderRevisionResult> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return requestOrderRevisionLogic(viewer, input)
}

export async function approveOrderDesign(
  headers: Headers,
  input: ApproveOrderDesignInput,
): Promise<ApproveOrderDesignResult> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return approveOrderDesignLogic(viewer, input)
}

export async function submitOrderReview(
  headers: Headers,
  input: z.input<typeof submitOrderReviewInputSchema>,
): Promise<OrderReviewItem> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return submitOrderReviewLogic(viewer, input)
}

function serializeRevisionAddonRecord(
  row: StoredRevisionAddonRecord,
): OrderRevisionAddonItem {
  return orderRevisionAddonItemSchema.parse({
    id: row.id,
    orderId: row.orderId,
    designerId: row.designerId,
    price: row.price,
    notes: row.notes,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    pendingPaymentInvoiceNumber: null,
    pendingPaymentUrl: null,
    pendingPaymentExpiresAt: null,
    pendingPaymentStatus: null,
  })
}

/**
 * Allows the Designer to propose a paid extra revision fee when a `delivered`
 * order has exhausted its free + paid revision quota.
 */
export async function proposeExtraRevisionLogic(
  caller: SessionUser | null,
  rawInput: z.input<typeof proposeExtraRevisionInputSchema>,
  deps?: DeliveryServiceDeps,
): Promise<OrderRevisionAddonItem> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = proposeExtraRevisionInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Nominal revisi tambahan belum valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }
    if (locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Hanya desainer pesanan yang dapat mengajukan biaya revisi tambahan.',
        403,
      )
    }

    const effectiveStatus = deriveEffectiveStatus(locked, now)
    if (effectiveStatus !== 'delivered') {
      throw new OrderError(
        'CONFLICT',
        'Biaya revisi tambahan hanya dapat diajukan saat pesanan berstatus Terkirim.',
        409,
      )
    }

    const maxRevisions = locked.activeOffer?.maxRevisions ?? null
    const extraGranted = locked.extraRevisionsGranted ?? 0
    if (
      maxRevisions === null ||
      locked.revisionsUsed < maxRevisions + extraGranted
    ) {
      throw new OrderError(
        'CONFLICT',
        'Kuota revisi pada pesanan ini masih tersedia dan belum habis.',
        409,
      )
    }

    if (tx.expireStaleRevisionAddonsAndPayments) {
      await tx.expireStaleRevisionAddonsAndPayments(locked.id, now)
    }

    const existingAddons = tx.listRevisionAddons
      ? await tx.listRevisionAddons(locked.id)
      : []
    const hasPending = existingAddons.some(
      (addon) =>
        addon.status === 'pending' && addon.expiresAt.getTime() >= now.getTime(),
    )
    if (hasPending) {
      throw new OrderError(
        'CONFLICT',
        'Penawaran revisi tambahan yang aktif masih menunggu keputusan klien.',
        409,
      )
    }

    if (!tx.insertRevisionAddon) {
      throw new OrderError(
        'SERVICE_UNAVAILABLE',
        'Operasi revisi tambahan tidak tersedia pada transaksi ini.',
        500,
      )
    }

    const expiresAt = new Date(
      now.getTime() + REVISION_ADDON_VALIDITY_WINDOW_MS,
    )
    const created = await tx.insertRevisionAddon({
      orderId: locked.id,
      designerId: actor.id,
      price: parsed.data.price,
      notes: parsed.data.notes,
      expiresAt,
      createdAt: now,
    })

    return serializeRevisionAddonRecord(created)
  })
}

/**
 * Allows the Designer to cancel or the Client to decline a pending paid
 * extra revision proposal, expiring any linked pending DOKU invoice.
 */
export async function cancelOrDeclineExtraRevisionLogic(
  caller: SessionUser | null,
  rawInput: CancelOrDeclineExtraRevisionInput,
  deps?: DeliveryServiceDeps,
): Promise<{ addonId: string; status: 'cancelled' | 'declined' }> {
  const actor = assertAuthenticatedCaller(caller)
  const parsed = cancelOrDeclineExtraRevisionInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Parameter revisi tambahan tidak valid.',
      400,
    )
  }

  assertDbReady(deps)
  const now = (deps?.now ?? (() => new Date()))()
  const runTx = deps?.runInTransaction ?? runDrizzleDeliveryTransaction

  return runTx(async (tx) => {
    const locked = await tx.findLockedOrderById(parsed.data.orderId)
    if (!locked) {
      throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
    }
    if (locked.clientId !== actor.id && locked.designerId !== actor.id) {
      throw new OrderError(
        'FORBIDDEN',
        'Kamu tidak memiliki akses ke pesanan ini.',
        403,
      )
    }

    const targetStatus: 'cancelled' | 'declined' =
      locked.designerId === actor.id ? 'cancelled' : 'declined'

    if (tx.expireStaleRevisionAddonsAndPayments) {
      await tx.expireStaleRevisionAddonsAndPayments(locked.id, now)
    }

    const existingAddons = tx.listRevisionAddons
      ? await tx.listRevisionAddons(locked.id)
      : []
    const targetAddon = existingAddons.find(
      (addon) => addon.id === parsed.data.addonId,
    )
    if (!targetAddon) {
      throw new OrderError(
        'NOT_FOUND',
        'Penawaran revisi tambahan tidak ditemukan.',
        404,
      )
    }
    if (targetAddon.status !== 'pending') {
      throw new OrderError(
        'CONFLICT',
        'Penawaran revisi tambahan ini sudah diproses atau tidak lagi aktif.',
        409,
      )
    }

    if (!tx.updateRevisionAddonStatusAndExpirePayment) {
      throw new OrderError(
        'SERVICE_UNAVAILABLE',
        'Operasi revisi tambahan tidak tersedia pada transaksi ini.',
        500,
      )
    }

    const updated = await tx.updateRevisionAddonStatusAndExpirePayment({
      orderId: locked.id,
      addonId: targetAddon.id,
      status: targetStatus,
      updatedAt: now,
    })
    if (!updated) {
      throw new OrderError(
        'CONFLICT',
        'Penawaran revisi tambahan sudah berubah status sebelum diproses.',
        409,
      )
    }

    return { addonId: targetAddon.id, status: targetStatus }
  })
}

export async function proposeExtraRevision(
  headers: Headers,
  input: ProposeExtraRevisionInput,
): Promise<OrderRevisionAddonItem> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return proposeExtraRevisionLogic(viewer, input)
}

export async function cancelOrDeclineExtraRevision(
  headers: Headers,
  input: CancelOrDeclineExtraRevisionInput,
): Promise<{ addonId: string; status: 'cancelled' | 'declined' }> {
  const viewer = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return cancelOrDeclineExtraRevisionLogic(viewer, input)
}
