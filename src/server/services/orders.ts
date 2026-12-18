import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  briefs,
  deliveries,
  designerProfiles,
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
import {
  generateR2PresignedGetUrl,
  isR2Configured,
} from '@/server/services/r2.ts'
import { calculateFloorAreaM2 } from '@/lib/schema/brief.ts'
import {
  orderDeliveryItemSchema,
  orderReviewItemSchema,
} from '@/lib/schema/deliveries.ts'
import type {
  OrderDeliveryItem,
  OrderReviewItem,
} from '@/lib/schema/deliveries.ts'
import { roomCategorySchema } from '@/lib/schema/domain.ts'
import { isSafeObjectKey } from '@/lib/schema/media.ts'
import {
  OFFER_VALIDITY_WINDOW_MS,
  canTransitionOrderStatus,
  clientOfferDecisionSchema,
  computeDesignerLedgerSummary,
  declineOrderInputSchema,
  getAppliedExpiryAt,
  getPaymentExpiryAt,
  orderDetailDataSchema,
  orderIdParamSchema,
  orderOfferItemSchema,
  orderRevisionAddonItemSchema,
  ordersHubDataSchema,
  resolveEffectiveOrderStatus,
  sendOfferInputSchema,
} from '@/lib/schema/orders.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import type {
  LedgerEntryType,
  MessageType,
  OfferStatus,
  OrderStatus,
  PaymentStatus,
  RevisionAddonStatus,
  RoomCategory,
} from '@/lib/schema/domain.ts'
import type {
  ClientOfferDecisionInput,
  DeclineOrderInput,
  OrderDetailData,
  OrderHubItem,
  OrderRevisionAddonItem,
  OrderOfferItem,
  OrdersHubData,
  SendOfferInput,
} from '@/lib/schema/orders.ts'

export type OrderErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'SERVICE_UNAVAILABLE'

/** Domain error raised by orders queries, expiry enforcement, and state transitions. */
export class OrderError extends Error {
  readonly code: OrderErrorCode
  readonly statusCode: number

  constructor(code: OrderErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'OrderError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface HubSnapshotOrderRow {
  id: string
  briefId: string
  status: OrderStatus
  roomCategory: RoomCategory
  counterpartyUserId: string
  counterpartyName: string
  counterpartyAvatarUrl: string | null
  designerProfileId: string | null
  offeredPrice: number | null
  offeredDurationDays: number | null
  unreadCount: number
  activeOfferId: string | null
  activeOfferStatus: OfferStatus | null
  activeOfferExpiresAt: Date | string | null
  deadlineAt: Date | string | null
  paymentExpiresAt?: Date | string | null
  createdAt: Date | string
  updatedAt: Date | string
}

export interface HubSnapshot {
  orders: readonly HubSnapshotOrderRow[]
  ledgerEntries: readonly { entryType: LedgerEntryType; amount: number }[]
}

export interface ExpiredOrderTarget {
  orderId: string
  offerId: string | null
  targetStatus?: 'expired' | 'payment_expired'
}

export interface OrdersHubDeps {
  isDbConfigured?: () => boolean
  loadHubSnapshot?: (viewer: SessionUser) => Promise<HubSnapshot>
  markOrdersExpired?: (targets: readonly ExpiredOrderTarget[], now: Date) => Promise<void>
  now?: () => Date
}

export interface DetailSnapshot {
  order: {
    id: string
    briefId: string
    clientId: string
    clientName: string
    clientAvatarUrl: string | null
    designerId: string
    designerProfileId: string | null
    designerName: string
    designerAvatarUrl: string | null
    designerLastSeenAt: Date | string | null
    status: OrderStatus
    declineReason: string | null
    activeOfferId: string | null
    workStartedAt: Date | string | null
    deadlineAt: Date | string | null
    paymentExpiresAt?: Date | string | null
    completedAt: Date | string | null
    revisionsUsed: number
    extraRevisionsGranted?: number
    createdAt: Date | string
    updatedAt: Date | string
  }
  brief: {
    id: string
    roomCategory: RoomCategory
    lengthM: number
    widthM: number
    ceilingHeightM: number
    floorAreaM2: number
    roomPhotoKeys: readonly string[]
    sketchKey: string | null
    stylePreference: string
    budgetMin: number | null
    budgetMax: number | null
    constraintsNotes: string | null
    inspirationUrls: readonly string[]
    createdAt: Date | string
  }
  offers: readonly StoredOfferState[]
  messagesPreview: readonly {
    id: string
    senderId: string
    senderName: string
    messageType: MessageType
    content: string
    attachmentKey?: string | null
    attachmentName?: string | null
    attachmentMime?: string | null
    attachmentSize?: number | null
    createdAt: Date | string
    readAt: Date | string | null
  }[]
  unreadCount: number
  deliveries?: readonly {
    id: string
    orderId: string
    versionNumber: number
    versionLabel: string
    previewUrls: readonly string[]
    finalFileKeys: readonly string[]
    designerNotes: string | null
    isFinalApproved: boolean
    createdAt: Date | string
  }[]
  review?: {
    id: string
    orderId: string
    clientId: string
    designerId: string
    rating: number
    comment: string | null
    createdAt: Date | string
  } | null
  revisionAddons?: readonly {
    id: string
    orderId: string
    designerId: string
    price: number
    notes: string | null
    status: RevisionAddonStatus
    expiresAt: Date | string
    paidAt: Date | string | null
    createdAt: Date | string
    updatedAt: Date | string
    pendingPaymentInvoiceNumber?: string | null
    pendingPaymentUrl?: string | null
    pendingPaymentExpiresAt?: Date | string | null
    pendingPaymentStatus?: PaymentStatus | null
  }[]
}

export interface OrderDetailDeps {
  isDbConfigured?: () => boolean
  loadDetailSnapshot?: (orderId: string) => Promise<DetailSnapshot | null>
  markOrdersExpired?: (targets: readonly ExpiredOrderTarget[], now: Date) => Promise<void>
  isR2Configured?: () => boolean
  signGetUrl?: (objectKey: string) => Promise<string>
  now?: () => Date
}

export interface StoredOrderState {
  id: string
  briefId: string
  clientId: string
  designerId: string
  status: OrderStatus
  declineReason: string | null
  activeOfferId: string | null
  workStartedAt: Date | string | null
  deadlineAt: Date | string | null
  paymentExpiresAt?: Date | string | null
  completedAt: Date | string | null
  revisionsUsed: number
  createdAt: Date | string
  updatedAt: Date | string
}

export interface StoredOfferState {
  id: string
  orderId: string
  designerId: string
  price: number
  durationDays: number
  deliverables: string[]
  maxRevisions: number | null
  status: OfferStatus
  expiresAt: Date | string
  createdAt: Date | string
}

export interface OrderMutationTx {
  findLockedOrder: (orderId: string) => Promise<StoredOrderState | null>
  findOfferById: (offerId: string) => Promise<StoredOfferState | null>
  markExpired: (
    orderId: string,
    offerId: string | null,
    now: Date,
  ) => Promise<void>
  markPaymentExpired?: (orderId: string, now: Date) => Promise<void>
  cancelPendingPayments?: (orderId: string, now: Date) => Promise<void>
  supersedePendingOffers: (orderId: string) => Promise<void>
  insertOffer: (data: {
    orderId: string
    designerId: string
    price: number
    durationDays: number
    deliverables: string[]
    maxRevisions: number | null
    expiresAt: Date
  }) => Promise<StoredOfferState>
  updateOfferStatus: (offerId: string, status: OfferStatus) => Promise<void>
  updateOrderState: (
    orderId: string,
    patch: {
      status: OrderStatus
      activeOfferId?: string | null
      declineReason?: string | null
      paymentExpiresAt?: Date | null
      updatedAt: Date
    },
  ) => Promise<void>
}

export interface OrderMutationDeps {
  isDbConfigured?: () => boolean
  runInTransaction?: <T>(fn: (tx: OrderMutationTx) => Promise<T>) => Promise<T>
  now?: () => Date
}

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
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

function parseRoomCategory(raw: string): RoomCategory {
  const parsed = roomCategorySchema.safeParse(raw)
  return parsed.success ? parsed.data : 'bedroom'
}

function assertRoleViewer(
  viewerUser: SessionUser | null,
): SessionUser & { role: 'client' | 'designer' } {
  if (!viewerUser) {
    throw new OrderError(
      'UNAUTHORIZED',
      'Masuk terlebih dahulu untuk melihat dan mengelola pesanan.',
      401,
    )
  }
  if (viewerUser.role !== 'client' && viewerUser.role !== 'designer') {
    throw new OrderError(
      'FORBIDDEN',
      'Selesaikan pemilihan peran Client atau Desainer terlebih dahulu.',
      403,
    )
  }
  return viewerUser as SessionUser & { role: 'client' | 'designer' }
}

function assertSpecificRole(
  callerUser: SessionUser | null,
  role: 'client' | 'designer',
): SessionUser {
  const verified = assertRoleViewer(callerUser)
  if (verified.role !== role) {
    throw new OrderError(
      'FORBIDDEN',
      role === 'designer'
        ? 'Aksi ini hanya tersedia untuk akun Desainer.'
        : 'Aksi ini hanya tersedia untuk akun Client.',
      403,
    )
  }
  return verified
}

function serializeOfferRow(row: StoredOfferState): OrderOfferItem {
  return orderOfferItemSchema.parse({
    id: row.id,
    orderId: row.orderId,
    designerId: row.designerId,
    price: row.price,
    durationDays: row.durationDays,
    deliverables: row.deliverables,
    maxRevisions: row.maxRevisions,
    status: row.status,
    expiresAt: toIsoRequired(row.expiresAt),
    createdAt: toIsoRequired(row.createdAt),
  })
}

async function markOrdersExpiredInDb(
  targets: readonly ExpiredOrderTarget[],
  now: Date,
): Promise<void> {
  if (targets.length === 0) {
    return
  }

  await db.transaction(async (tx) => {
    for (const target of targets) {
      if (target.targetStatus === 'payment_expired') {
        await tx
          .update(orders)
          .set({ status: 'payment_expired', updatedAt: now })
          .where(
            and(
              eq(orders.id, target.orderId),
              eq(orders.status, 'awaiting_payment'),
            ),
          )
        await tx
          .update(payments)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(payments.orderId, target.orderId),
              eq(payments.status, 'pending'),
            ),
          )
      } else if (target.offerId) {
        await tx
          .update(orders)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(orders.id, target.orderId),
              eq(orders.status, 'offered'),
              eq(orders.activeOfferId, target.offerId),
            ),
          )
        await tx
          .update(offers)
          .set({ status: 'expired' })
          .where(and(eq(offers.id, target.offerId), eq(offers.status, 'pending')))
      } else {
        await tx
          .update(orders)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(orders.id, target.orderId),
              eq(orders.status, 'applied'),
            ),
          )
      }
    }
  })
}

async function loadHubSnapshotFromDb(viewer: SessionUser): Promise<HubSnapshot> {
  const isClient = viewer.role === 'client'
  const orderRows = await db
    .select({
      id: orders.id,
      briefId: orders.briefId,
      status: orders.status,
      clientId: orders.clientId,
      designerId: orders.designerId,
      activeOfferId: orders.activeOfferId,
      deadlineAt: orders.deadlineAt,
      paymentExpiresAt: orders.paymentExpiresAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
      roomCategory: briefs.roomCategory,
    })
    .from(orders)
    .innerJoin(briefs, eq(orders.briefId, briefs.id))
    .where(isClient ? eq(orders.clientId, viewer.id) : eq(orders.designerId, viewer.id))
    .orderBy(desc(orders.updatedAt))

  const ledgerRows =
    viewer.role === 'designer'
      ? (
          await db
            .select({
              entryType: ledgerEntries.entryType,
              amount: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)::double precision`,
            })
            .from(ledgerEntries)
            .where(eq(ledgerEntries.designerId, viewer.id))
            .groupBy(ledgerEntries.entryType)
        ).map((row) => ({
          entryType: row.entryType,
          amount: Number(row.amount) || 0,
        }))
      : []

  if (orderRows.length === 0) {
    return { orders: [], ledgerEntries: ledgerRows }
  }

  const orderIds = orderRows.map((row) => row.id)
  const counterpartyIds = Array.from(
    new Set(orderRows.map((row) => (isClient ? row.designerId : row.clientId))),
  )
  const designerUserIds = Array.from(
    new Set(orderRows.map((row) => row.designerId)),
  )

  const [userRows, profileRows, offerRows, unreadRows] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(inArray(user.id, counterpartyIds)),
    db
      .select({ id: designerProfiles.id, userId: designerProfiles.userId })
      .from(designerProfiles)
      .where(inArray(designerProfiles.userId, designerUserIds)),
    db
      .select({
        id: offers.id,
        orderId: offers.orderId,
        price: offers.price,
        durationDays: offers.durationDays,
        status: offers.status,
        expiresAt: offers.expiresAt,
      })
      .from(offers)
      .where(inArray(offers.orderId, orderIds))
      .orderBy(desc(offers.createdAt)),
    db
      .select({
        orderId: messages.orderId,
        unreadCount: sql<number>`count(${messages.id})::int`,
      })
      .from(messages)
      .where(
        and(
          inArray(messages.orderId, orderIds),
          ne(messages.senderId, viewer.id),
          isNull(messages.readAt),
        ),
      )
      .groupBy(messages.orderId),
  ])

  const userMap = new Map(userRows.map((u) => [u.id, u]))
  const profileIdByUserId = new Map(profileRows.map((p) => [p.userId, p.id]))
  const offerById = new Map(offerRows.map((o) => [o.id, o]))
  const unreadByOrderId = new Map(
    unreadRows.map((row) => [row.orderId, Number(row.unreadCount) || 0]),
  )

  const mappedOrders: HubSnapshotOrderRow[] = orderRows.map((row) => {
    const counterpartyId = isClient ? row.designerId : row.clientId
    const counterparty = userMap.get(counterpartyId)
    const activeOffer = row.activeOfferId
      ? (offerById.get(row.activeOfferId) ?? null)
      : null

    return {
      id: row.id,
      briefId: row.briefId,
      status: row.status,
      roomCategory: parseRoomCategory(row.roomCategory),
      counterpartyUserId: counterpartyId,
      counterpartyName: counterparty?.name ?? 'Pengguna Ruang Desain',
      counterpartyAvatarUrl: counterparty?.image ?? null,
      designerProfileId: profileIdByUserId.get(row.designerId) ?? null,
      offeredPrice: activeOffer?.price ?? null,
      offeredDurationDays: activeOffer?.durationDays ?? null,
      unreadCount: unreadByOrderId.get(row.id) ?? 0,
      activeOfferId: activeOffer?.id ?? null,
      activeOfferStatus: activeOffer?.status ?? null,
      activeOfferExpiresAt: activeOffer?.expiresAt ?? null,
      deadlineAt: row.deadlineAt,
      paymentExpiresAt: row.paymentExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
  })

  return {
    orders: mappedOrders,
    ledgerEntries: ledgerRows,
  }
}

async function loadDetailSnapshotFromDb(
  orderId: string,
): Promise<DetailSnapshot | null> {
  const rows = await db
    .select({
      orderId: orders.id,
      briefId: orders.briefId,
      clientId: orders.clientId,
      designerId: orders.designerId,
      status: orders.status,
      declineReason: orders.declineReason,
      activeOfferId: orders.activeOfferId,
      workStartedAt: orders.workStartedAt,
      deadlineAt: orders.deadlineAt,
      paymentExpiresAt: orders.paymentExpiresAt,
      completedAt: orders.completedAt,
      revisionsUsed: orders.revisionsUsed,
      extraRevisionsGranted: orders.extraRevisionsGranted,
      orderCreatedAt: orders.createdAt,
      orderUpdatedAt: orders.updatedAt,
      roomCategory: briefs.roomCategory,
      lengthM: briefs.lengthM,
      widthM: briefs.widthM,
      ceilingHeightM: briefs.ceilingHeightM,
      floorAreaM2: briefs.floorAreaM2,
      roomPhotos: briefs.roomPhotos,
      sketchUrl: briefs.sketchUrl,
      stylePreference: briefs.stylePreference,
      budgetMin: briefs.budgetMin,
      budgetMax: briefs.budgetMax,
      constraintsNotes: briefs.constraintsNotes,
      inspirationUrls: briefs.inspirationUrls,
      briefCreatedAt: briefs.createdAt,
    })
    .from(orders)
    .innerJoin(briefs, eq(orders.briefId, briefs.id))
    .where(eq(orders.id, orderId))
    .limit(1)

  const record = rows.at(0)
  if (!record) {
    return null
  }

  const [
    participantRows,
    designerProfRows,
    offerRows,
    messageRows,
    deliveryRows,
    reviewRows,
    revisionAddonRows,
    addonPaymentRows,
  ] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(inArray(user.id, [record.clientId, record.designerId])),
    db
      .select({
        id: designerProfiles.id,
        userId: designerProfiles.userId,
        lastSeenAt: designerProfiles.lastSeenAt,
      })
      .from(designerProfiles)
      .where(eq(designerProfiles.userId, record.designerId))
      .limit(1),
    db
      .select()
      .from(offers)
      .where(eq(offers.orderId, record.orderId))
      .orderBy(desc(offers.createdAt)),
    db
      .select({
        id: messages.id,
        senderId: messages.senderId,
        messageType: messages.messageType,
        content: messages.content,
        attachmentKey: messages.attachmentKey,
        attachmentName: messages.attachmentName,
        attachmentMime: messages.attachmentMime,
        attachmentSize: messages.attachmentSize,
        createdAt: messages.createdAt,
        readAt: messages.readAt,
      })
      .from(messages)
      .where(eq(messages.orderId, record.orderId))
      .orderBy(desc(messages.createdAt))
      .limit(30),
    db
      .select()
      .from(deliveries)
      .where(eq(deliveries.orderId, record.orderId))
      .orderBy(asc(deliveries.versionNumber)),
    db
      .select()
      .from(reviews)
      .where(eq(reviews.orderId, record.orderId))
      .limit(1),
    db
      .select()
      .from(revisionAddons)
      .where(eq(revisionAddons.orderId, record.orderId))
      .orderBy(asc(revisionAddons.createdAt)),
    db
      .select({
        revisionAddonId: payments.revisionAddonId,
        invoiceNumber: payments.invoiceNumber,
        dokuPaymentUrl: payments.dokuPaymentUrl,
        expiresAt: payments.expiresAt,
        status: payments.status,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(
        and(
          eq(payments.orderId, record.orderId),
          isNotNull(payments.revisionAddonId),
          eq(payments.status, 'pending'),
        ),
      )
      .orderBy(desc(payments.createdAt)),
  ])

  const pendingPaymentByAddonId = new Map<
    string,
    (typeof addonPaymentRows)[number]
  >()
  for (const pay of addonPaymentRows) {
    if (pay.revisionAddonId && !pendingPaymentByAddonId.has(pay.revisionAddonId)) {
      pendingPaymentByAddonId.set(pay.revisionAddonId, pay)
    }
  }

  const participantMap = new Map(participantRows.map((u) => [u.id, u]))
  const clientUserRow = participantMap.get(record.clientId)
  const designerUserRow = participantMap.get(record.designerId)
  const designerProf = designerProfRows.at(0)

  const lengthM = Number(record.lengthM)
  const widthM = Number(record.widthM)
  const ceilingHeightM = Number(record.ceilingHeightM)
  const floorAreaM2 =
    Number(record.floorAreaM2) ||
    calculateFloorAreaM2(lengthM, widthM) ||
    lengthM * widthM

  const orderedMessages = [...messageRows].reverse().map((msg) => ({
    id: msg.id,
    senderId: msg.senderId,
    senderName: participantMap.get(msg.senderId)?.name ?? 'Pengguna',
    messageType: msg.messageType,
    content: msg.content,
    attachmentKey: msg.attachmentKey,
    attachmentName: msg.attachmentName,
    attachmentMime: msg.attachmentMime,
    attachmentSize: msg.attachmentSize,
    createdAt: msg.createdAt,
    readAt: msg.readAt,
  }))

  return {
    order: {
      id: record.orderId,
      briefId: record.briefId,
      clientId: record.clientId,
      clientName: clientUserRow?.name ?? 'Client',
      clientAvatarUrl: clientUserRow?.image ?? null,
      designerId: record.designerId,
      designerProfileId: designerProf?.id ?? null,
      designerName: designerUserRow?.name ?? 'Desainer',
      designerAvatarUrl: designerUserRow?.image ?? null,
      designerLastSeenAt: designerProf?.lastSeenAt ?? null,
      status: record.status,
      declineReason: record.declineReason,
      activeOfferId: record.activeOfferId,
      workStartedAt: record.workStartedAt,
      deadlineAt: record.deadlineAt,
      paymentExpiresAt: record.paymentExpiresAt,
      completedAt: record.completedAt,
      revisionsUsed: record.revisionsUsed,
      extraRevisionsGranted: record.extraRevisionsGranted,
      createdAt: record.orderCreatedAt,
      updatedAt: record.orderUpdatedAt,
    },
    brief: {
      id: record.briefId,
      roomCategory: parseRoomCategory(record.roomCategory),
      lengthM,
      widthM,
      ceilingHeightM,
      floorAreaM2,
      roomPhotoKeys: record.roomPhotos,
      sketchKey: record.sketchUrl,
      stylePreference: record.stylePreference,
      budgetMin: record.budgetMin,
      budgetMax: record.budgetMax,
      constraintsNotes: record.constraintsNotes,
      inspirationUrls: record.inspirationUrls,
      createdAt: record.briefCreatedAt,
    },
    offers: offerRows,
    messagesPreview: orderedMessages,
    unreadCount: messageRows.length, // caller narrows unread per viewer in getOrderDetailLogic
    deliveries: deliveryRows,
    review: reviewRows.at(0) ?? null,
    revisionAddons: revisionAddonRows.map((addon) => {
      const pendingPay = pendingPaymentByAddonId.get(addon.id)
      return {
        id: addon.id,
        orderId: addon.orderId,
        designerId: addon.designerId,
        price: addon.price,
        notes: addon.notes,
        status: addon.status,
        expiresAt: addon.expiresAt,
        paidAt: addon.paidAt,
        createdAt: addon.createdAt,
        updatedAt: addon.updatedAt,
        pendingPaymentInvoiceNumber: pendingPay?.invoiceNumber ?? null,
        pendingPaymentUrl: pendingPay?.dokuPaymentUrl ?? null,
        pendingPaymentExpiresAt: pendingPay?.expiresAt ?? null,
        pendingPaymentStatus: pendingPay?.status ?? null,
      }
    }),
  }
}

async function countUnreadForViewerInDb(
  orderId: string,
  viewerUserId: string,
): Promise<number> {
  const rows = await db
    .select({
      unreadCount: sql<number>`count(${messages.id})::int`,
    })
    .from(messages)
    .where(
      and(
        eq(messages.orderId, orderId),
        ne(messages.senderId, viewerUserId),
        isNull(messages.readAt),
      ),
    )
  return Number(rows.at(0)?.unreadCount) || 0
}

/** Pure `/orders` hub loader enforcing auth, lazy 48h/24h expiry, unread counts, and ledger balances. */
export async function getOrdersHubLogic(
  viewerUser: SessionUser | null,
  deps?: OrdersHubDeps,
): Promise<OrdersHubData> {
  const verified = assertRoleViewer(viewerUser)
  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return ordersHubDataSchema.parse({
      role: verified.role,
      items: [],
      ledger:
        verified.role === 'designer'
          ? { inEscrowBalance: 0, availableBalance: 0 }
          : null,
    })
  }

  const now = (deps?.now ?? (() => new Date()))()
  const loadSnapshot = deps?.loadHubSnapshot ?? loadHubSnapshotFromDb
  const markExpired = deps?.markOrdersExpired ?? markOrdersExpiredInDb

  const snapshot = await loadSnapshot(verified)
  const expiredTargets: ExpiredOrderTarget[] = []

  const items: OrderHubItem[] = snapshot.orders.map((row) => {
    const effectiveStatus = resolveEffectiveOrderStatus({
      status: row.status,
      createdAt: row.createdAt,
      activeOfferExpiresAt: row.activeOfferExpiresAt,
      paymentExpiresAt: row.paymentExpiresAt ?? null,
      paymentUpdatedAt:
        row.status === 'awaiting_payment' ? row.updatedAt : null,
      now,
    })

    if (effectiveStatus === 'expired' && row.status !== 'expired') {
      expiredTargets.push({
        orderId: row.id,
        offerId:
          row.activeOfferStatus === 'pending' ? row.activeOfferId : null,
        targetStatus: 'expired',
      })
    } else if (
      effectiveStatus === 'payment_expired' &&
      row.status !== 'payment_expired'
    ) {
      expiredTargets.push({
        orderId: row.id,
        offerId: null,
        targetStatus: 'payment_expired',
      })
    }

    return {
      id: row.id,
      briefId: row.briefId,
      status: effectiveStatus,
      roomCategory: row.roomCategory,
      counterpartyUserId: row.counterpartyUserId,
      counterpartyName: row.counterpartyName,
      counterpartyAvatarUrl: row.counterpartyAvatarUrl,
      designerProfileId: row.designerProfileId,
      offeredPrice: row.offeredPrice,
      offeredDurationDays: row.offeredDurationDays,
      unreadCount: row.unreadCount,
      appliedExpiresAt: getAppliedExpiryAt(row.createdAt).toISOString(),
      offerExpiresAt: toIsoNullable(row.activeOfferExpiresAt),
      paymentExpiresAt:
        row.status === 'awaiting_payment' || effectiveStatus === 'payment_expired'
          ? toIsoNullable(
              row.paymentExpiresAt ?? getPaymentExpiryAt(row.updatedAt),
            )
          : toIsoNullable(row.paymentExpiresAt),
      deadlineAt: toIsoNullable(row.deadlineAt),
      createdAt: toIsoRequired(row.createdAt),
      updatedAt: toIsoRequired(row.updatedAt),
    }
  })

  if (expiredTargets.length > 0) {
    await markExpired(expiredTargets, now)
  }

  return ordersHubDataSchema.parse({
    role: verified.role,
    items,
    ledger:
      verified.role === 'designer'
        ? computeDesignerLedgerSummary(snapshot.ledgerEntries)
        : null,
  })
}

async function signBriefAssetsSafely(params: {
  roomPhotoKeys: readonly string[]
  sketchKey: string | null
  isR2Ready: boolean
  signGetUrl: (objectKey: string) => Promise<string>
}): Promise<{ signedPhotoUrls: string[]; signedSketchUrl: string | null }> {
  if (!params.isR2Ready) {
    return { signedPhotoUrls: [], signedSketchUrl: null }
  }

  const safePhotoKeys = params.roomPhotoKeys.filter((key) =>
    isSafeObjectKey(key),
  )
  const photoResults = await Promise.allSettled(
    safePhotoKeys.map((key) => params.signGetUrl(key)),
  )
  const signedPhotoUrls = photoResults
    .filter(
      (result): result is PromiseFulfilledResult<string> =>
        result.status === 'fulfilled',
    )
    .map((result) => result.value)

  let signedSketchUrl: string | null = null
  if (params.sketchKey && isSafeObjectKey(params.sketchKey)) {
    try {
      signedSketchUrl = await params.signGetUrl(params.sketchKey)
    } catch {
      signedSketchUrl = null
    }
  }

  return { signedPhotoUrls, signedSketchUrl }
}

/** Pure `/orders/$orderId` workspace loader enforcing membership, lazy expiry, and R2 asset signing. */
export async function getOrderDetailLogic(
  viewerUser: SessionUser | null,
  rawOrderId: string,
  deps?: OrderDetailDeps & {
    countUnreadMessages?: (orderId: string, viewerId: string) => Promise<number>
  },
): Promise<OrderDetailData | null> {
  const verified = assertRoleViewer(viewerUser)
  const parsedParam = orderIdParamSchema.safeParse({ orderId: rawOrderId })
  if (!parsedParam.success) {
    throw new OrderError('VALIDATION_ERROR', 'ID pesanan tidak valid.', 400)
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return null
  }

  const now = (deps?.now ?? (() => new Date()))()
  const loadSnapshot = deps?.loadDetailSnapshot ?? loadDetailSnapshotFromDb
  const snapshot = await loadSnapshot(parsedParam.data.orderId)
  if (!snapshot) {
    return null
  }

  if (
    snapshot.order.clientId !== verified.id &&
    snapshot.order.designerId !== verified.id
  ) {
    throw new OrderError(
      'FORBIDDEN',
      'Kamu tidak memiliki akses ke pesanan ini.',
      403,
    )
  }

  const activeOfferRow = snapshot.order.activeOfferId
    ? (snapshot.offers.find(
        (offer) => offer.id === snapshot.order.activeOfferId,
      ) ?? null)
    : null

  const effectiveStatus = resolveEffectiveOrderStatus({
    status: snapshot.order.status,
    createdAt: snapshot.order.createdAt,
    activeOfferExpiresAt: activeOfferRow?.expiresAt ?? null,
    paymentExpiresAt: snapshot.order.paymentExpiresAt ?? null,
    paymentUpdatedAt:
      snapshot.order.status === 'awaiting_payment'
        ? snapshot.order.updatedAt
        : null,
    now,
  })

  if (effectiveStatus === 'expired' && snapshot.order.status !== 'expired') {
    const markExpired = deps?.markOrdersExpired ?? markOrdersExpiredInDb
    await markExpired(
      [
        {
          orderId: snapshot.order.id,
          offerId:
            activeOfferRow?.status === 'pending' ? activeOfferRow.id : null,
          targetStatus: 'expired',
        },
      ],
      now,
    )
  } else if (
    effectiveStatus === 'payment_expired' &&
    snapshot.order.status !== 'payment_expired'
  ) {
    const markExpired = deps?.markOrdersExpired ?? markOrdersExpiredInDb
    await markExpired(
      [
        {
          orderId: snapshot.order.id,
          offerId: null,
          targetStatus: 'payment_expired',
        },
      ],
      now,
    )
  }

  const serializedOffers = snapshot.offers.map((offer) => {
    const normalized = serializeOfferRow(offer)
    if (
      effectiveStatus === 'expired' &&
      offer.id === activeOfferRow?.id &&
      offer.status === 'pending'
    ) {
      return { ...normalized, status: 'expired' as const }
    }
    return normalized
  })

  const serializedActiveOffer = activeOfferRow
    ? (serializedOffers.find((offer) => offer.id === activeOfferRow.id) ??
      null)
    : null

  const r2Ready =
    deps?.isR2Configured?.() ?? isR2Configured(getServerEnv())
  const signGet = deps?.signGetUrl ?? generateR2PresignedGetUrl
  const { signedPhotoUrls, signedSketchUrl } = await signBriefAssetsSafely({
    roomPhotoKeys: snapshot.brief.roomPhotoKeys,
    sketchKey: snapshot.brief.sketchKey,
    isR2Ready: r2Ready,
    signGetUrl: signGet,
  })

  const unreadCount = deps?.countUnreadMessages
    ? await deps.countUnreadMessages(snapshot.order.id, verified.id)
    : snapshot.unreadCount

  const canDownloadFinalFiles =
    snapshot.order.designerId === verified.id || effectiveStatus === 'completed'

  const signOrderKeyList = async (
    keys: readonly string[],
    enabled: boolean,
  ): Promise<string[]> => {
    if (!enabled || !r2Ready || keys.length === 0) {
      return []
    }
    return Promise.all(
      keys.map(async (key) => {
        if (!isSafeObjectKey(key)) return ''
        try {
          return (await signGet(key)) || ''
        } catch {
          return ''
        }
      }),
    )
  }

  const hydratedDeliveries: OrderDeliveryItem[] = await Promise.all(
    [...(snapshot.deliveries ?? [])]
      .sort((a, b) => a.versionNumber - b.versionNumber)
      .map(async (item) => {
        const [signedPreviewUrls, signedFinalUrls] = await Promise.all([
          signOrderKeyList(item.previewUrls, true),
          signOrderKeyList(item.finalFileKeys, canDownloadFinalFiles),
        ])

        return orderDeliveryItemSchema.parse({
          id: item.id,
          orderId: item.orderId,
          versionNumber: item.versionNumber,
          versionLabel: item.versionLabel,
          previewKeys: [...item.previewUrls],
          signedPreviewUrls,
          finalFileKeys: [...item.finalFileKeys],
          signedFinalUrls,
          designerNotes: item.designerNotes,
          isFinalApproved: item.isFinalApproved,
          createdAt: toIsoRequired(item.createdAt),
        })
      }),
  )

  const hydratedReview: OrderReviewItem | null = snapshot.review
    ? orderReviewItemSchema.parse({
        ...snapshot.review,
        createdAt: toIsoRequired(snapshot.review.createdAt),
      })
    : null

  const hydratedRevisionAddons: OrderRevisionAddonItem[] = (
    snapshot.revisionAddons ?? []
  ).map((addon) => {
    const expiryDate = new Date(addon.expiresAt)
    const isExpiredPending =
      addon.status === 'pending' &&
      !Number.isNaN(expiryDate.getTime()) &&
      expiryDate.getTime() < now.getTime()
    const effectiveAddonStatus: RevisionAddonStatus = isExpiredPending
      ? 'expired'
      : addon.status

    return orderRevisionAddonItemSchema.parse({
      id: addon.id,
      orderId: addon.orderId,
      designerId: addon.designerId,
      price: addon.price,
      notes: addon.notes,
      status: effectiveAddonStatus,
      expiresAt: toIsoRequired(addon.expiresAt),
      paidAt: toIsoNullable(addon.paidAt),
      createdAt: toIsoRequired(addon.createdAt),
      updatedAt: toIsoRequired(addon.updatedAt),
      pendingPaymentInvoiceNumber:
        effectiveAddonStatus === 'pending'
          ? (addon.pendingPaymentInvoiceNumber ?? null)
          : null,
      pendingPaymentUrl:
        effectiveAddonStatus === 'pending'
          ? (addon.pendingPaymentUrl ?? null)
          : null,
      pendingPaymentExpiresAt:
        effectiveAddonStatus === 'pending'
          ? toIsoNullable(addon.pendingPaymentExpiresAt)
          : null,
      pendingPaymentStatus:
        effectiveAddonStatus === 'pending'
          ? (addon.pendingPaymentStatus ?? null)
          : null,
    })
  })

  const activeRevisionAddon =
    hydratedRevisionAddons.find((addon) => addon.status === 'pending') ?? null
  const paidRevisionAddonsTotal = hydratedRevisionAddons
    .filter((addon) => addon.status === 'paid')
    .reduce((sum, addon) => sum + addon.price, 0)

  return orderDetailDataSchema.parse({
    role: verified.role,
    effectiveStatus,
    appliedExpiresAt: getAppliedExpiryAt(snapshot.order.createdAt).toISOString(),
    unreadCount,
    order: {
      ...snapshot.order,
      extraRevisionsGranted: snapshot.order.extraRevisionsGranted ?? 0,
      status: effectiveStatus,
      designerLastSeenAt: toIsoNullable(snapshot.order.designerLastSeenAt),
      workStartedAt: toIsoNullable(snapshot.order.workStartedAt),
      deadlineAt: toIsoNullable(snapshot.order.deadlineAt),
      paymentExpiresAt:
        snapshot.order.status === 'awaiting_payment' ||
        effectiveStatus === 'payment_expired'
          ? toIsoNullable(
              snapshot.order.paymentExpiresAt ??
                getPaymentExpiryAt(snapshot.order.updatedAt),
            )
          : toIsoNullable(snapshot.order.paymentExpiresAt),
      completedAt: toIsoNullable(snapshot.order.completedAt),
      createdAt: toIsoRequired(snapshot.order.createdAt),
      updatedAt: toIsoRequired(snapshot.order.updatedAt),
    },
    brief: {
      ...snapshot.brief,
      roomPhotoKeys: [...snapshot.brief.roomPhotoKeys],
      signedPhotoUrls,
      signedSketchUrl,
      inspirationUrls: [...snapshot.brief.inspirationUrls],
      createdAt: toIsoRequired(snapshot.brief.createdAt),
    },
    offers: serializedOffers,
    activeOffer: serializedActiveOffer,
    messagesPreview: await Promise.all(
      snapshot.messagesPreview.map(async (msg) => {
        let signedAttachmentUrl: string | null = null
        if (r2Ready && msg.messageType === 'image' && msg.attachmentKey) {
          try {
            signedAttachmentUrl = await signGet(msg.attachmentKey)
          } catch {
            signedAttachmentUrl = null
          }
        }
        return {
          ...msg,
          attachmentKey: msg.attachmentKey ?? null,
          attachmentName: msg.attachmentName ?? null,
          attachmentMime: msg.attachmentMime ?? null,
          attachmentSize: msg.attachmentSize ?? null,
          signedAttachmentUrl,
          createdAt: toIsoRequired(msg.createdAt),
          readAt: toIsoNullable(msg.readAt),
        }
      }),
    ),
    deliveries: hydratedDeliveries,
    review: hydratedReview,
    revisionAddons: hydratedRevisionAddons,
    activeRevisionAddon,
    paidRevisionAddonsTotal,
  })
}

async function runDrizzleOrderTransaction<T>(
  fn: (tx: OrderMutationTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (drizzleTx) => {
    const adapter: OrderMutationTx = {
      findLockedOrder: async (orderId) => {
        const rows = await drizzleTx
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      findOfferById: async (offerId) => {
        const rows = await drizzleTx
          .select()
          .from(offers)
          .where(eq(offers.id, offerId))
          .for('update')
          .limit(1)
        return rows.at(0) ?? null
      },
      markExpired: async (orderId, offerId, now) => {
        await drizzleTx
          .update(orders)
          .set({ status: 'expired', updatedAt: now })
          .where(eq(orders.id, orderId))
        if (offerId) {
          await drizzleTx
            .update(offers)
            .set({ status: 'expired' })
            .where(and(eq(offers.id, offerId), eq(offers.status, 'pending')))
        }
      },
      markPaymentExpired: async (orderId, now) => {
        await drizzleTx
          .update(orders)
          .set({ status: 'payment_expired', updatedAt: now })
          .where(
            and(
              eq(orders.id, orderId),
              eq(orders.status, 'awaiting_payment'),
            ),
          )
        await drizzleTx
          .update(payments)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(eq(payments.orderId, orderId), eq(payments.status, 'pending')),
          )
      },
      cancelPendingPayments: async (orderId, now) => {
        await drizzleTx
          .update(payments)
          .set({ status: 'failed', updatedAt: now })
          .where(
            and(eq(payments.orderId, orderId), eq(payments.status, 'pending')),
          )
      },
      supersedePendingOffers: async (orderId) => {
        await drizzleTx
          .update(offers)
          .set({ status: 'superseded' })
          .where(
            and(eq(offers.orderId, orderId), eq(offers.status, 'pending')),
          )
      },
      insertOffer: async (data) => {
        const inserted = await drizzleTx
          .insert(offers)
          .values({
            orderId: data.orderId,
            designerId: data.designerId,
            price: data.price,
            durationDays: data.durationDays,
            deliverables: data.deliverables,
            maxRevisions: data.maxRevisions,
            status: 'pending',
            expiresAt: data.expiresAt,
          })
          .returning()
        const row = inserted.at(0)
        if (!row) {
          throw new Error('Gagal menyimpan penawaran desainer.')
        }
        return row
      },
      updateOfferStatus: async (offerId, status) => {
        await drizzleTx
          .update(offers)
          .set({ status })
          .where(eq(offers.id, offerId))
      },
      updateOrderState: async (orderId, patch) => {
        await drizzleTx
          .update(orders)
          .set(patch)
          .where(eq(orders.id, orderId))
      },
    }

    return fn(adapter)
  })
}

async function runLockedOrderMutation<T>(params: {
  callerUser: SessionUser | null
  requiredRole: 'client' | 'designer'
  orderId: string
  deps?: OrderMutationDeps
  action: (ctx: {
    tx: OrderMutationTx
    order: StoredOrderState
    activeOffer: StoredOfferState | null
    effectiveStatus: OrderStatus
    now: Date
    caller: SessionUser
  }) => Promise<T>
}): Promise<T> {
  const caller = assertSpecificRole(params.callerUser, params.requiredRole)
  const checkDb = params.deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    throw new OrderError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi di server.',
      503,
    )
  }

  const runInTx = params.deps?.runInTransaction ?? runDrizzleOrderTransaction
  const now = (params.deps?.now ?? (() => new Date()))()

  const txOutcome = await runInTx(async (tx) => {
    const order = await tx.findLockedOrder(params.orderId)
    if (!order) {
      return { kind: 'not_found' as const }
    }

    const isOwner =
      params.requiredRole === 'designer'
        ? order.designerId === caller.id
        : order.clientId === caller.id
    if (!isOwner) {
      return { kind: 'forbidden' as const }
    }

    const activeOffer = order.activeOfferId
      ? await tx.findOfferById(order.activeOfferId)
      : null

    const effectiveStatus = resolveEffectiveOrderStatus({
      status: order.status,
      createdAt: order.createdAt,
      activeOfferExpiresAt: activeOffer?.expiresAt ?? null,
      paymentExpiresAt: order.paymentExpiresAt ?? null,
      paymentUpdatedAt:
        order.status === 'awaiting_payment' ? order.updatedAt : null,
      now,
    })

    if (effectiveStatus === 'expired' && order.status !== 'expired') {
      await tx.markExpired(
        order.id,
        activeOffer?.status === 'pending' ? activeOffer.id : null,
        now,
      )
      return { kind: 'expired' as const }
    }

    if (
      effectiveStatus === 'payment_expired' &&
      order.status !== 'payment_expired'
    ) {
      await tx.markPaymentExpired?.(order.id, now)
      return { kind: 'expired' as const }
    }

    const value = await params.action({
      tx,
      order,
      activeOffer,
      effectiveStatus,
      now,
      caller,
    })
    return { kind: 'ok' as const, value }
  })

  if (txOutcome.kind === 'not_found') {
    throw new OrderError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
  }
  if (txOutcome.kind === 'forbidden') {
    throw new OrderError(
      'FORBIDDEN',
      'Kamu tidak memiliki izin untuk mengubah pesanan ini.',
      403,
    )
  }
  if (txOutcome.kind === 'expired') {
    throw new OrderError(
      'CONFLICT',
      'Masa berlaku pesanan atau penawaran ini sudah berakhir.',
      409,
    )
  }

  return txOutcome.value
}

/** Sends a new offer or supersedes an existing pending offer while negotiation is open. */
export async function sendOfferLogic(
  designerUser: SessionUser | null,
  rawInput: SendOfferInput,
  deps?: OrderMutationDeps,
): Promise<OrderOfferItem> {
  const parsed = sendOfferInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Data penawaran tidak valid.',
      400,
    )
  }
  const input = parsed.data

  return runLockedOrderMutation({
    callerUser: designerUser,
    requiredRole: 'designer',
    orderId: input.orderId,
    deps,
    action: async ({ tx, order, effectiveStatus, now, caller }) => {
      if (!canTransitionOrderStatus(effectiveStatus, 'offered')) {
        throw new OrderError(
          'CONFLICT',
          'Penawaran baru hanya dapat dikirim saat pesanan menunggu respon atau sedang dinegosiasikan.',
          409,
        )
      }

      if (effectiveStatus === 'offered') {
        await tx.supersedePendingOffers(order.id)
      }

      const expiresAt = new Date(now.getTime() + OFFER_VALIDITY_WINDOW_MS)
      const inserted = await tx.insertOffer({
        orderId: order.id,
        designerId: caller.id,
        price: input.price,
        durationDays: input.durationDays,
        deliverables: input.deliverables,
        maxRevisions: input.maxRevisions ?? null,
        expiresAt,
      })

      await tx.updateOrderState(order.id, {
        status: 'offered',
        activeOfferId: inserted.id,
        updatedAt: now,
      })

      return serializeOfferRow(inserted)
    },
  })
}

/** Declines an incoming `applied` brief with an optional designer reason. */
export async function declineOrderLogic(
  designerUser: SessionUser | null,
  rawInput: DeclineOrderInput,
  deps?: OrderMutationDeps,
): Promise<{ orderId: string; status: OrderStatus }> {
  const parsed = declineOrderInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Alasan penolakan tidak valid.',
      400,
    )
  }
  const input = parsed.data

  return runLockedOrderMutation({
    callerUser: designerUser,
    requiredRole: 'designer',
    orderId: input.orderId,
    deps,
    action: async ({ tx, order, effectiveStatus, now }) => {
      if (!canTransitionOrderStatus(effectiveStatus, 'declined')) {
        throw new OrderError(
          'CONFLICT',
          'Brief hanya dapat ditolak saat status masih menunggu respon.',
          409,
        )
      }

      await tx.updateOrderState(order.id, {
        status: 'declined',
        declineReason: input.declineReason,
        updatedAt: now,
      })

      return { orderId: order.id, status: 'declined' as const }
    },
  })
}

/** Client accepts a specific pending offer, moving order into `awaiting_payment` and locking terms. */
export async function acceptOfferLogic(
  clientUser: SessionUser | null,
  rawInput: ClientOfferDecisionInput,
  deps?: OrderMutationDeps,
): Promise<{ orderId: string; status: OrderStatus }> {
  const parsed = clientOfferDecisionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Permintaan persetujuan tidak valid.',
      400,
    )
  }
  const input = parsed.data

  return runLockedOrderMutation({
    callerUser: clientUser,
    requiredRole: 'client',
    orderId: input.orderId,
    deps,
    action: async ({ tx, order, activeOffer, effectiveStatus, now }) => {
      if (!canTransitionOrderStatus(effectiveStatus, 'awaiting_payment')) {
        throw new OrderError(
          'CONFLICT',
          'Penawaran tidak lagi tersedia untuk disetujui.',
          409,
        )
      }

      if (
        !activeOffer ||
        activeOffer.id !== input.offerId ||
        activeOffer.status !== 'pending'
      ) {
        throw new OrderError(
          'CONFLICT',
          'Penawaran aktif telah diperbarui oleh desainer. Muat ulang halaman untuk melihat penawaran terbaru.',
          409,
        )
      }

      await tx.updateOfferStatus(activeOffer.id, 'accepted')
      await tx.updateOrderState(order.id, {
        status: 'awaiting_payment',
        paymentExpiresAt: getPaymentExpiryAt(now),
        updatedAt: now,
      })

      return { orderId: order.id, status: 'awaiting_payment' as const }
    },
  })
}

/** Client declines the active pending offer, closing the order as `rejected`. */
export async function rejectOfferLogic(
  clientUser: SessionUser | null,
  rawInput: ClientOfferDecisionInput,
  deps?: OrderMutationDeps,
): Promise<{ orderId: string; status: OrderStatus }> {
  const parsed = clientOfferDecisionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Permintaan penolakan tidak valid.',
      400,
    )
  }
  const input = parsed.data

  return runLockedOrderMutation({
    callerUser: clientUser,
    requiredRole: 'client',
    orderId: input.orderId,
    deps,
    action: async ({ tx, order, activeOffer, effectiveStatus, now }) => {
      if (!canTransitionOrderStatus(effectiveStatus, 'rejected')) {
        throw new OrderError(
          'CONFLICT',
          'Penawaran ini tidak dapat ditolak pada status pesanan saat ini.',
          409,
        )
      }

      if (
        !activeOffer ||
        activeOffer.id !== input.offerId ||
        activeOffer.status !== 'pending'
      ) {
        throw new OrderError(
          'CONFLICT',
          'Penawaran aktif telah berubah. Muat ulang halaman sebelum mengambil keputusan.',
          409,
        )
      }

      await tx.updateOfferStatus(activeOffer.id, 'declined')
      await tx.updateOrderState(order.id, {
        status: 'rejected',
        updatedAt: now,
      })

      return { orderId: order.id, status: 'rejected' as const }
    },
  })
}

/** Client cancels an unpaid order (`applied`, `offered`, or `awaiting_payment`) cleanly. */
export async function cancelOrderLogic(
  clientUser: SessionUser | null,
  rawInput: { orderId: string },
  deps?: OrderMutationDeps,
): Promise<{ orderId: string; status: OrderStatus }> {
  const parsed = orderIdParamSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new OrderError('VALIDATION_ERROR', 'ID pesanan tidak valid.', 400)
  }

  return runLockedOrderMutation({
    callerUser: clientUser,
    requiredRole: 'client',
    orderId: parsed.data.orderId,
    deps,
    action: async ({ tx, order, activeOffer, effectiveStatus, now }) => {
      if (!canTransitionOrderStatus(effectiveStatus, 'cancelled')) {
        throw new OrderError(
          'CONFLICT',
          'Pesanan hanya dapat dibatalkan sebelum pembayaran diverifikasi.',
          409,
        )
      }

      if (activeOffer && activeOffer.status === 'pending') {
        await tx.updateOfferStatus(activeOffer.id, 'declined')
      }

      if (effectiveStatus === 'awaiting_payment') {
        await tx.cancelPendingPayments?.(order.id, now)
      }

      await tx.updateOrderState(order.id, {
        status: 'cancelled',
        updatedAt: now,
      })

      return { orderId: order.id, status: 'cancelled' as const }
    },
  })
}

export async function getOrdersHub(headers: Headers): Promise<OrdersHubData> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return getOrdersHubLogic(userRecord)
}

export async function getOrderDetail(
  headers: Headers,
  input: { orderId: string },
): Promise<OrderDetailData | null> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return getOrderDetailLogic(userRecord, input.orderId, {
    countUnreadMessages: countUnreadForViewerInDb,
  })
}

export async function sendOffer(
  headers: Headers,
  input: SendOfferInput,
): Promise<OrderOfferItem> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  return sendOfferLogic(userRecord, input)
}

export async function declineOrder(
  headers: Headers,
  input: DeclineOrderInput,
): Promise<{ orderId: string; status: OrderStatus }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['designer'],
  })
  return declineOrderLogic(userRecord, input)
}

export async function acceptOffer(
  headers: Headers,
  input: ClientOfferDecisionInput,
): Promise<{ orderId: string; status: OrderStatus }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })
  return acceptOfferLogic(userRecord, input)
}

export async function rejectOffer(
  headers: Headers,
  input: ClientOfferDecisionInput,
): Promise<{ orderId: string; status: OrderStatus }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })
  return rejectOfferLogic(userRecord, input)
}

export async function cancelOrder(
  headers: Headers,
  input: { orderId: string },
): Promise<{ orderId: string; status: OrderStatus }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })
  return cancelOrderLogic(userRecord, input)
}
