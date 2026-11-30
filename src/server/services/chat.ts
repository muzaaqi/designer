import { and, asc, desc, eq, isNull, lte, ne, sql } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  designerProfiles,
  messages,
  offers,
  orders,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import {
  generateR2PresignedGetUrl,
  isR2Configured,
} from '@/server/services/r2.ts'
import { orderChatRoomHub } from '@/server/ws/chat-room-hub.ts'
import type { ChatRoomHub } from '@/server/ws/chat-room-hub.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import {
  CHAT_HISTORY_PAGE_LIMIT,
  chatMessageItemSchema,
  chatSendableMessageTypeSchema,
  getOrderChatMessagesInputSchema,
  markOrderChatReadInputSchema,
  normalizeChatMessageContent,
  orderChatSnapshotSchema,
  sendOrderChatMessageInputSchema,
  validateOrderScopedAttachmentKey,
} from '@/lib/schema/chat.ts'
import type {
  ChatMessageItem,
  ChatSendableMessageType,
  GetOrderChatMessagesInput,
  MarkOrderChatReadInput,
  OrderChatSnapshot,
  SendOrderChatMessageInput,
} from '@/lib/schema/chat.ts'
import type { MessageType, OrderStatus, UserRole } from '@/lib/schema/domain.ts'
import {
  isTerminalOrderStatus,
  resolveEffectiveOrderStatus,
} from '@/lib/schema/orders.ts'

export type ChatErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'CONFLICT'

/** Domain error raised by WebSocket and HTTP order-scoped chat operations. */
export class ChatError extends Error {
  readonly code: ChatErrorCode
  readonly statusCode: number

  constructor(code: ChatErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'ChatError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface ChatOrderParticipantRecord {
  id: string
  clientId: string
  clientName: string
  designerId: string
  designerName: string
  designerLastSeenAt: Date | null
  status: OrderStatus
  paymentExpiresAt: Date | null
  activeOfferExpiresAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface ChatStoredMessageRecord {
  id: string
  orderId: string
  senderId: string
  messageType: MessageType
  content: string
  attachmentKey: string | null
  attachmentName: string | null
  attachmentMime: string | null
  attachmentSize: number | null
  readAt: Date | null
  createdAt: Date
}

export interface ChatParticipantContext {
  record: ChatOrderParticipantRecord
  effectiveStatus: OrderStatus
  viewerRole: UserRole
  counterpartyUserId: string
  counterpartyName: string
}

export interface ChatServiceDeps {
  isDbConfigured?: () => boolean
  loadOrderParticipant?: (
    orderId: string,
  ) => Promise<ChatOrderParticipantRecord | null>
  loadMessages?: (
    orderId: string,
    limit: number,
    beforeMessageId?: string,
  ) => Promise<ChatStoredMessageRecord[]>
  countUnreadMessages?: (
    orderId: string,
    viewerUserId: string,
  ) => Promise<number>
  insertMessage?: (data: {
    orderId: string
    senderId: string
    messageType: ChatSendableMessageType
    content: string
    attachmentKey: string | null
    attachmentName: string | null
    attachmentMime: string | null
    attachmentSize: number | null
    createdAt: Date
  }) => Promise<ChatStoredMessageRecord>
  markUnreadMessagesAsRead?: (
    orderId: string,
    readerUserId: string,
    readAt: Date,
    upToMessageId?: string,
  ) => Promise<string[]>
  touchDesignerLastSeen?: (designerUserId: string, now: Date) => Promise<void>
  isR2Configured?: () => boolean
  signGetUrl?: (key: string) => Promise<string>
  roomHub?: ChatRoomHub
  now?: () => Date
}

function ensureDbConfigured(deps?: ChatServiceDeps): void {
  const configured =
    deps?.isDbConfigured?.() ??
    isDatabaseConfigured(getServerEnv().DATABASE_URL)
  if (!configured) {
    throw new ChatError(
      'CONFLICT',
      'Database belum dikonfigurasi untuk layanan chat.',
      503,
    )
  }
}

async function queryOrderParticipantInDb(
  orderId: string,
): Promise<ChatOrderParticipantRecord | null> {
  const rows = await db
    .select({
      id: orders.id,
      clientId: orders.clientId,
      designerId: orders.designerId,
      status: orders.status,
      activeOfferId: orders.activeOfferId,
      paymentExpiresAt: orders.paymentExpiresAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1)

  const orderRow = rows.at(0)
  if (!orderRow) {
    return null
  }

  const [participantRows, designerProfileRows, activeOfferRows] =
    await Promise.all([
      db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(
          sql`${user.id} IN (${orderRow.clientId}, ${orderRow.designerId})`,
        ),
      db
        .select({ lastSeenAt: designerProfiles.lastSeenAt })
        .from(designerProfiles)
        .where(eq(designerProfiles.userId, orderRow.designerId))
        .limit(1),
      orderRow.activeOfferId
        ? db
            .select({ expiresAt: offers.expiresAt })
            .from(offers)
            .where(eq(offers.id, orderRow.activeOfferId))
            .limit(1)
        : Promise.resolve([]),
    ])

  const participantMap = new Map(participantRows.map((u) => [u.id, u.name]))

  return {
    id: orderRow.id,
    clientId: orderRow.clientId,
    clientName: participantMap.get(orderRow.clientId) ?? 'Client',
    designerId: orderRow.designerId,
    designerName: participantMap.get(orderRow.designerId) ?? 'Desainer',
    designerLastSeenAt: designerProfileRows.at(0)?.lastSeenAt ?? null,
    status: orderRow.status,
    paymentExpiresAt: orderRow.paymentExpiresAt,
    activeOfferExpiresAt: activeOfferRows.at(0)?.expiresAt ?? null,
    createdAt: orderRow.createdAt,
    updatedAt: orderRow.updatedAt,
  }
}

async function queryOrderMessagesInDb(
  orderId: string,
  limit: number,
  beforeMessageId?: string,
): Promise<ChatStoredMessageRecord[]> {
  let anchorCreatedAt: Date | null = null
  if (beforeMessageId) {
    const anchorRows = await db
      .select({ createdAt: messages.createdAt })
      .from(messages)
      .where(
        and(eq(messages.orderId, orderId), eq(messages.id, beforeMessageId)),
      )
      .limit(1)
    anchorCreatedAt = anchorRows.at(0)?.createdAt ?? null
  }

  const rows = await db
    .select({
      id: messages.id,
      orderId: messages.orderId,
      senderId: messages.senderId,
      messageType: messages.messageType,
      content: messages.content,
      attachmentKey: messages.attachmentKey,
      attachmentName: messages.attachmentName,
      attachmentMime: messages.attachmentMime,
      attachmentSize: messages.attachmentSize,
      readAt: messages.readAt,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      anchorCreatedAt
        ? and(
            eq(messages.orderId, orderId),
            lte(messages.createdAt, anchorCreatedAt),
            ne(messages.id, beforeMessageId ?? ''),
          )
        : eq(messages.orderId, orderId),
    )
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit)

  return [...rows].reverse()
}

async function countUnreadInOrderInDb(
  orderId: string,
  viewerUserId: string,
): Promise<number> {
  const rows = await db
    .select({ unreadCount: sql<number>`count(${messages.id})::int` })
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

async function insertMessageInDb(data: {
  orderId: string
  senderId: string
  messageType: ChatSendableMessageType
  content: string
  attachmentKey: string | null
  attachmentName: string | null
  attachmentMime: string | null
  attachmentSize: number | null
  createdAt: Date
}): Promise<ChatStoredMessageRecord> {
  const rows = await db
    .insert(messages)
    .values({
      orderId: data.orderId,
      senderId: data.senderId,
      messageType: data.messageType,
      content: data.content,
      attachmentKey: data.attachmentKey,
      attachmentName: data.attachmentName,
      attachmentMime: data.attachmentMime,
      attachmentSize: data.attachmentSize,
      createdAt: data.createdAt,
    })
    .returning()

  const inserted = rows.at(0)
  if (!inserted) {
    throw new Error('Gagal menyimpan pesan ke database.')
  }
  return inserted
}

async function markUnreadMessagesInDb(
  orderId: string,
  readerUserId: string,
  readAt: Date,
  upToMessageId?: string,
): Promise<string[]> {
  let anchorCreatedAt: Date | null = null
  if (upToMessageId) {
    const anchorRows = await db
      .select({ createdAt: messages.createdAt })
      .from(messages)
      .where(
        and(eq(messages.orderId, orderId), eq(messages.id, upToMessageId)),
      )
      .limit(1)
    anchorCreatedAt = anchorRows.at(0)?.createdAt ?? null
  }

  const updated = await db
    .update(messages)
    .set({ readAt })
    .where(
      anchorCreatedAt
        ? and(
            eq(messages.orderId, orderId),
            ne(messages.senderId, readerUserId),
            isNull(messages.readAt),
            lte(messages.createdAt, anchorCreatedAt),
          )
        : and(
            eq(messages.orderId, orderId),
            ne(messages.senderId, readerUserId),
            isNull(messages.readAt),
          ),
    )
    .returning({ id: messages.id })

  return updated.map((row) => row.id)
}

async function updateDesignerLastSeenImmediateInDb(
  designerUserId: string,
  now: Date,
): Promise<void> {
  await db
    .update(designerProfiles)
    .set({ lastSeenAt: now, updatedAt: now })
    .where(eq(designerProfiles.userId, designerUserId))
}

/** Updates designer `last_seen_at` unconditionally during active WebSocket connect/send/disconnect events. */
export async function touchChatParticipantPresenceLogic(
  userId: string,
  role: UserRole,
  now: Date,
  deps?: Pick<ChatServiceDeps, 'touchDesignerLastSeen'>,
): Promise<void> {
  if (role !== 'designer') {
    return
  }
  const touch = deps?.touchDesignerLastSeen ?? updateDesignerLastSeenImmediateInDb
  await touch(userId, now)
}

/** Validates caller authentication, role onboarding, and order membership for chat access. */
export async function authorizeOrderChatParticipantLogic(
  caller: SessionUser | null,
  orderId: string,
  deps?: ChatServiceDeps,
): Promise<ChatParticipantContext> {
  if (!caller) {
    throw new ChatError(
      'UNAUTHORIZED',
      'Silakan masuk terlebih dahulu untuk mengakses chat pesanan.',
      401,
    )
  }

  if (caller.role !== 'client' && caller.role !== 'designer') {
    throw new ChatError(
      'FORBIDDEN',
      'Pilih peran akun terlebih dahulu sebelum membuka ruang chat.',
      403,
    )
  }

  const cleanOrderId = orderId.trim()
  if (!cleanOrderId) {
    throw new ChatError('BAD_REQUEST', 'ID pesanan wajib disertakan.', 400)
  }

  ensureDbConfigured(deps)
  const loadParticipant =
    deps?.loadOrderParticipant ?? queryOrderParticipantInDb
  const record = await loadParticipant(cleanOrderId)
  if (!record) {
    throw new ChatError('NOT_FOUND', 'Pesanan tidak ditemukan.', 404)
  }

  const isClient = record.clientId === caller.id
  const isDesigner = record.designerId === caller.id
  if (!isClient && !isDesigner) {
    throw new ChatError(
      'FORBIDDEN',
      'Kamu tidak memiliki akses ke percakapan pesanan ini.',
      403,
    )
  }

  const now = (deps?.now ?? (() => new Date()))()
  const effectiveStatus = resolveEffectiveOrderStatus({
    status: record.status,
    createdAt: record.createdAt,
    activeOfferExpiresAt: record.activeOfferExpiresAt,
    paymentExpiresAt: record.paymentExpiresAt,
    paymentUpdatedAt: record.status === 'awaiting_payment' ? record.updatedAt : null,
    now,
  })

  return {
    record,
    effectiveStatus,
    viewerRole: isClient ? 'client' : 'designer',
    counterpartyUserId: isClient ? record.designerId : record.clientId,
    counterpartyName: isClient ? record.designerName : record.clientName,
  }
}

async function resolveSafeAttachmentPreviewUrl(params: {
  messageType: MessageType
  attachmentKey: string | null
  r2Ready: boolean
  signGetUrl: (key: string) => Promise<string>
}): Promise<string | null> {
  if (params.messageType !== 'image' || !params.attachmentKey || !params.r2Ready) {
    return null
  }
  try {
    return await params.signGetUrl(params.attachmentKey)
  } catch {
    return null
  }
}

function resolveSenderDisplayName(
  senderId: string,
  record: ChatOrderParticipantRecord,
): string {
  if (senderId === record.clientId) return record.clientName
  if (senderId === record.designerId) return record.designerName
  return 'Sistem Ruang Desain'
}

/** Loads chronological order chat history, unread count, and counterparty live room presence. */
export async function getOrderChatMessagesLogic(
  caller: SessionUser | null,
  rawInput: GetOrderChatMessagesInput,
  deps?: ChatServiceDeps,
): Promise<OrderChatSnapshot> {
  const parsed = getOrderChatMessagesInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ChatError('BAD_REQUEST', 'Parameter riwayat chat tidak valid.', 400)
  }

  const authCtx = await authorizeOrderChatParticipantLogic(
    caller,
    parsed.data.orderId,
    deps,
  )
  const loadMsgs = deps?.loadMessages ?? queryOrderMessagesInDb
  const countUnread = deps?.countUnreadMessages ?? countUnreadInOrderInDb
  const r2Ready = deps?.isR2Configured?.() ?? isR2Configured(getServerEnv())
  const signGetUrl = deps?.signGetUrl ?? generateR2PresignedGetUrl
  const roomHub = deps?.roomHub ?? orderChatRoomHub

  const [storedRows, unreadCount] = await Promise.all([
    loadMsgs(
      authCtx.record.id,
      CHAT_HISTORY_PAGE_LIMIT,
      parsed.data.beforeMessageId,
    ),
    countUnread(authCtx.record.id, caller!.id),
  ])

  const serializedMessages: ChatMessageItem[] = await Promise.all(
    storedRows.map(async (row) => {
      const signedAttachmentUrl = await resolveSafeAttachmentPreviewUrl({
        messageType: row.messageType,
        attachmentKey: row.attachmentKey,
        r2Ready,
        signGetUrl,
      })

      return chatMessageItemSchema.parse({
        id: row.id,
        orderId: row.orderId,
        senderId: row.senderId,
        senderName: resolveSenderDisplayName(row.senderId, authCtx.record),
        messageType: row.messageType,
        content: row.content,
        attachmentKey: row.attachmentKey,
        attachmentName: row.attachmentName,
        attachmentMime: row.attachmentMime,
        attachmentSize: row.attachmentSize,
        signedAttachmentUrl,
        readAt: row.readAt ? row.readAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        deliveryStatus: 'sent',
      })
    }),
  )

  return orderChatSnapshotSchema.parse({
    orderId: authCtx.record.id,
    role: authCtx.viewerRole,
    orderStatus: authCtx.effectiveStatus,
    counterpartyOnline: roomHub.isUserOnlineInRoom(
      authCtx.record.id,
      authCtx.counterpartyUserId,
    ),
    designerLastSeenAt: authCtx.record.designerLastSeenAt
      ? authCtx.record.designerLastSeenAt.toISOString()
      : null,
    unreadCount,
    messages: serializedMessages,
  })
}

/** Validates, persists, signs image previews, refreshes presence, and broadcasts a new chat message. */
export async function persistOrderChatMessageLogic(
  caller: SessionUser | null,
  rawInput: SendOrderChatMessageInput,
  deps?: ChatServiceDeps,
): Promise<ChatMessageItem> {
  const typeCheck = chatSendableMessageTypeSchema.safeParse(rawInput.messageType)
  if (!typeCheck.success) {
    throw new ChatError(
      'BAD_REQUEST',
      'Tipe pesan chat tidak diizinkan dari panel pesan.',
      400,
    )
  }

  const normalizedContent = normalizeChatMessageContent({
    messageType: typeCheck.data,
    content: rawInput.content,
    attachmentName: rawInput.attachmentName,
  })

  const parsed = sendOrderChatMessageInputSchema.safeParse({
    ...rawInput,
    messageType: typeCheck.data,
    content: normalizedContent,
  })
  if (!parsed.success) {
    const firstMessage = parsed.error.issues[0]?.message
    throw new ChatError(
      'BAD_REQUEST',
      firstMessage || 'Format pesan atau lampiran tidak valid.',
      400,
    )
  }

  const data = parsed.data
  const authCtx = await authorizeOrderChatParticipantLogic(
    caller,
    data.orderId,
    deps,
  )

  if (isTerminalOrderStatus(authCtx.effectiveStatus)) {
    throw new ChatError(
      'CONFLICT',
      'Percakapan ditutup karena status pesanan telah selesai atau berakhir.',
      409,
    )
  }

  if (data.messageType === 'image' || data.messageType === 'file') {
    const keyValidation = validateOrderScopedAttachmentKey({
      orderId: authCtx.record.id,
      messageType: data.messageType,
      attachmentKey: data.attachmentKey,
      attachmentMime: data.attachmentMime,
      attachmentSize: data.attachmentSize,
    })
    if (!keyValidation.valid) {
      const expectedPrefix = `orders/${authCtx.record.id}/${data.messageType === 'image' ? 'chat_image' : 'chat_file'}/`
      const cleanKey = data.attachmentKey?.trim() ?? ''
      const isPrefixOrSecurityViolation =
        !cleanKey.startsWith(expectedPrefix) || cleanKey.includes('..')
      throw new ChatError(
        isPrefixOrSecurityViolation ? 'FORBIDDEN' : 'BAD_REQUEST',
        keyValidation.reason ?? 'Lampiran R2 tidak valid.',
        isPrefixOrSecurityViolation ? 403 : 400,
      )
    }
  }

  const now = (deps?.now ?? (() => new Date()))()
  const insertFn = deps?.insertMessage ?? insertMessageInDb
  const stored = await insertFn({
    orderId: authCtx.record.id,
    senderId: caller!.id,
    messageType: data.messageType,
    content: data.content,
    attachmentKey:
      data.messageType === 'text' ? null : (data.attachmentKey ?? null),
    attachmentName:
      data.messageType === 'text' ? null : (data.attachmentName ?? null),
    attachmentMime:
      data.messageType === 'text' ? null : (data.attachmentMime ?? null),
    attachmentSize:
      data.messageType === 'text' ? null : (data.attachmentSize ?? null),
    createdAt: now,
  })

  await touchChatParticipantPresenceLogic(caller!.id, authCtx.viewerRole, now, deps)

  const r2Ready = deps?.isR2Configured?.() ?? isR2Configured(getServerEnv())
  const signGetUrl = deps?.signGetUrl ?? generateR2PresignedGetUrl
  const signedAttachmentUrl = await resolveSafeAttachmentPreviewUrl({
    messageType: stored.messageType,
    attachmentKey: stored.attachmentKey,
    r2Ready,
    signGetUrl,
  })

  const messageItem = chatMessageItemSchema.parse({
    id: stored.id,
    orderId: stored.orderId,
    senderId: stored.senderId,
    senderName: resolveSenderDisplayName(stored.senderId, authCtx.record),
    messageType: stored.messageType,
    content: stored.content,
    attachmentKey: stored.attachmentKey,
    attachmentName: stored.attachmentName,
    attachmentMime: stored.attachmentMime,
    attachmentSize: stored.attachmentSize,
    signedAttachmentUrl,
    readAt: stored.readAt ? stored.readAt.toISOString() : null,
    createdAt: stored.createdAt.toISOString(),
    clientMessageId: data.clientMessageId,
    deliveryStatus: 'sent',
  })

  const roomHub = deps?.roomHub ?? orderChatRoomHub
  roomHub.broadcastToOrder(authCtx.record.id, {
    type: 'message_new',
    message: messageItem,
  })

  return messageItem
}

/** Marks unread counterparty messages in an order as read and broadcasts `read_receipt` to the room. */
export async function markOrderChatReadLogic(
  caller: SessionUser | null,
  rawInput: MarkOrderChatReadInput,
  deps?: ChatServiceDeps,
): Promise<{ readAt: string; messageIds: string[] }> {
  const parsed = markOrderChatReadInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ChatError('BAD_REQUEST', 'Parameter read receipt tidak valid.', 400)
  }

  const authCtx = await authorizeOrderChatParticipantLogic(
    caller,
    parsed.data.orderId,
    deps,
  )
  const now = (deps?.now ?? (() => new Date()))()
  const markRead = deps?.markUnreadMessagesAsRead ?? markUnreadMessagesInDb
  const messageIds = await markRead(
    authCtx.record.id,
    caller!.id,
    now,
    parsed.data.upToMessageId,
  )

  const readAtIso = now.toISOString()
  if (messageIds.length > 0) {
    const roomHub = deps?.roomHub ?? orderChatRoomHub
    roomHub.broadcastToOrder(authCtx.record.id, {
      type: 'read_receipt',
      readerId: caller!.id,
      readAt: readAtIso,
      messageIds,
    })
  }

  return {
    readAt: readAtIso,
    messageIds,
  }
}

/** Live server wrapper verifying order membership before returning chat history. */
export async function authorizeOrderChatParticipant(
  headers: Headers,
  orderId: string,
): Promise<{ user: SessionUser; context: ChatParticipantContext }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  const context = await authorizeOrderChatParticipantLogic(userRecord, orderId)
  return { user: userRecord, context }
}

export async function getOrderChatMessages(
  headers: Headers,
  input: GetOrderChatMessagesInput,
): Promise<OrderChatSnapshot> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return getOrderChatMessagesLogic(userRecord, input)
}

export async function sendOrderChatMessage(
  headers: Headers,
  input: SendOrderChatMessageInput,
): Promise<ChatMessageItem> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return persistOrderChatMessageLogic(userRecord, input)
}

export async function markOrderChatRead(
  headers: Headers,
  input: MarkOrderChatReadInput,
): Promise<{ readAt: string; messageIds: string[] }> {
  const userRecord = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client', 'designer'],
  })
  return markOrderChatReadLogic(userRecord, input)
}

/** Keeps unused Drizzle asc import verified for chronological helper exports when needed. */
export { asc }
