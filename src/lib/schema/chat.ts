import { z } from 'zod'
import {
  messageTypeSchema,
  orderStatusSchema,
  userRoleSchema,
} from '@/lib/schema/domain'
import {
  MAX_DOC_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  MEDIA_ALLOWED_DOC_MIMES,
  MEDIA_ALLOWED_IMAGE_MIMES,
  isSafeObjectKey,
} from '@/lib/schema/media'
import { formatLastSeenLabel, isDesignerOnline } from '@/lib/schema/profile'

export const CHAT_HISTORY_PAGE_LIMIT = 50
export const CHAT_WS_MAX_FRAME_BYTES = 32_768
export const CHAT_WS_HEARTBEAT_MS = 25_000
export const CHAT_WS_RECONNECT_BASE_MS = 1_000
export const CHAT_WS_RECONNECT_MAX_MS = 15_000

export const CHAT_SENDABLE_MESSAGE_TYPES = ['text', 'image', 'file'] as const
export const chatSendableMessageTypeSchema = z.enum(CHAT_SENDABLE_MESSAGE_TYPES)
export type ChatSendableMessageType = z.infer<
  typeof chatSendableMessageTypeSchema
>

export const chatDeliveryStatusSchema = z.enum(['sending', 'sent', 'failed'])
export type ChatDeliveryStatus = z.infer<typeof chatDeliveryStatusSchema>

export const chatAttachmentMetadataSchema = z.object({
  attachmentKey: z.string().trim().min(1).nullable(),
  attachmentName: z.string().trim().min(1).max(255).nullable(),
  attachmentMime: z.string().trim().min(1).max(120).nullable(),
  attachmentSize: z.number().int().positive().nullable(),
  signedAttachmentUrl: z.string().nullable().optional(),
})
export type ChatAttachmentMetadata = z.infer<
  typeof chatAttachmentMetadataSchema
>

export const getOrderChatMessagesInputSchema = z.object({
  orderId: z.string().trim().min(1),
  beforeMessageId: z.string().trim().min(1).optional(),
})
export type GetOrderChatMessagesInput = z.infer<
  typeof getOrderChatMessagesInputSchema
>

export const sendOrderChatMessageInputSchema = z
  .object({
    orderId: z.string().trim().min(1),
    clientMessageId: z.string().trim().min(1).max(100).optional(),
    messageType: chatSendableMessageTypeSchema.default('text'),
    content: z.string().trim().min(1).max(4000),
    attachmentKey: z.string().trim().min(1).nullable().optional(),
    attachmentName: z.string().trim().min(1).max(255).nullable().optional(),
    attachmentMime: z.string().trim().min(1).max(120).nullable().optional(),
    attachmentSize: z.number().int().positive().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.messageType === 'text') {
      return
    }
    if (!data.attachmentKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentKey'],
        message: 'Key R2 lampiran wajib diisi untuk pesan gambar atau file.',
      })
    }
    if (!data.attachmentName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentName'],
        message: 'Nama file lampiran wajib diisi.',
      })
    }
    if (!data.attachmentMime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentMime'],
        message: 'Tipe MIME lampiran wajib diisi.',
      })
    }
    if (!data.attachmentSize) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachmentSize'],
        message: 'Ukuran file lampiran harus lebih dari 0 byte.',
      })
    }
  })
export type SendOrderChatMessageInput = z.infer<
  typeof sendOrderChatMessageInputSchema
>

export const markOrderChatReadInputSchema = z.object({
  orderId: z.string().trim().min(1),
  upToMessageId: z.string().trim().min(1).optional(),
})
export type MarkOrderChatReadInput = z.infer<
  typeof markOrderChatReadInputSchema
>

export const chatMessageItemSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  senderId: z.string().min(1),
  senderName: z.string().min(1),
  messageType: messageTypeSchema,
  content: z.string().min(1),
  attachmentKey: z.string().nullable(),
  attachmentName: z.string().nullable(),
  attachmentMime: z.string().nullable(),
  attachmentSize: z.number().int().positive().nullable(),
  signedAttachmentUrl: z.string().nullable().optional(),
  readAt: z.string().nullable(),
  createdAt: z.string().min(1),
  clientMessageId: z.string().optional(),
  deliveryStatus: chatDeliveryStatusSchema.optional(),
})
export type ChatMessageItem = z.infer<typeof chatMessageItemSchema>

export const orderChatSnapshotSchema = z.object({
  orderId: z.string().min(1),
  role: userRoleSchema,
  orderStatus: orderStatusSchema,
  counterpartyOnline: z.boolean(),
  designerLastSeenAt: z.string().nullable(),
  unreadCount: z.number().int().nonnegative(),
  messages: z.array(chatMessageItemSchema),
})
export type OrderChatSnapshot = z.infer<typeof orderChatSnapshotSchema>

export const wsClientEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('send_message'),
    clientMessageId: z.string().trim().min(1).max(100),
    messageType: chatSendableMessageTypeSchema.default('text'),
    content: z.string().trim().min(1).max(4000),
    attachmentKey: z.string().trim().min(1).nullable().optional(),
    attachmentName: z.string().trim().min(1).max(255).nullable().optional(),
    attachmentMime: z.string().trim().min(1).max(120).nullable().optional(),
    attachmentSize: z.number().int().positive().nullable().optional(),
  }),
  z.object({
    type: z.literal('mark_read'),
    upToMessageId: z.string().trim().min(1).optional(),
  }),
  z.object({
    type: z.literal('ping'),
  }),
])
export type WsClientEvent = z.infer<typeof wsClientEventSchema>

export const wsServerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('connected'),
    orderId: z.string().min(1),
    viewerId: z.string().min(1),
    counterpartyOnline: z.boolean(),
    designerLastSeenAt: z.string().nullable(),
  }),
  z.object({
    type: z.literal('message_ack'),
    clientMessageId: z.string().min(1),
    message: chatMessageItemSchema,
  }),
  z.object({
    type: z.literal('message_new'),
    message: chatMessageItemSchema,
  }),
  z.object({
    type: z.literal('read_receipt'),
    readerId: z.string().min(1),
    readAt: z.string().min(1),
    messageIds: z.array(z.string().min(1)),
  }),
  z.object({
    type: z.literal('presence'),
    userId: z.string().min(1),
    role: userRoleSchema,
    online: z.boolean(),
    lastSeenAt: z.string().nullable(),
  }),
  z.object({
    type: z.literal('pong'),
    serverTime: z.string().min(1),
  }),
  z.object({
    type: z.literal('error'),
    code: z.string().min(1),
    message: z.string().min(1),
    clientMessageId: z.string().optional(),
  }),
])
export type WsServerEvent = z.infer<typeof wsServerEventSchema>

/**
 * Enforces strict per-order R2 key isolation (`orders/<orderId>/chat_image|chat_file/<userId>/<leaf>`)
 * so chat callers cannot smuggle another order's objects or locked `delivery_final` assets.
 */
export function validateOrderScopedAttachmentKey(params: {
  orderId: string
  messageType: 'image' | 'file'
  attachmentKey?: string | null
  attachmentMime?: string | null
  attachmentSize?: number | null
}): { valid: boolean; reason?: string } {
  const key = params.attachmentKey?.trim() ?? ''
  if (!key || !isSafeObjectKey(key)) {
    return { valid: false, reason: 'Lokasi object R2 lampiran tidak valid.' }
  }

  const expectedPurpose =
    params.messageType === 'image' ? 'chat_image' : 'chat_file'
  const expectedPrefix = `orders/${params.orderId}/${expectedPurpose}/`
  const segments = key.split('/')
  if (!key.startsWith(expectedPrefix) || segments.length < 5) {
    return {
      valid: false,
      reason: 'Lampiran harus berasal dari folder R2 pesanan ini.',
    }
  }

  const mime = params.attachmentMime?.trim().toLowerCase() ?? ''
  const allowedMimes: readonly string[] =
    params.messageType === 'image'
      ? MEDIA_ALLOWED_IMAGE_MIMES
      : MEDIA_ALLOWED_DOC_MIMES
  if (!allowedMimes.includes(mime)) {
    return {
      valid: false,
      reason:
        params.messageType === 'image'
          ? 'Format gambar lampiran harus WebP, JPG, PNG, atau AVIF.'
          : 'Format dokumen harus gambar, PDF, atau arsip ZIP.',
    }
  }

  const size = params.attachmentSize ?? 0
  const maxBytes =
    params.messageType === 'image' ? MAX_IMAGE_UPLOAD_BYTES : MAX_DOC_UPLOAD_BYTES
  if (!Number.isInteger(size) || size <= 0 || size > maxBytes) {
    return {
      valid: false,
      reason:
        params.messageType === 'image'
          ? 'Ukuran gambar lampiran maksimal 10 MB.'
          : 'Ukuran file lampiran maksimal 25 MB.',
    }
  }

  return { valid: true }
}

/** Supplies safe non-empty content captions for media-only messages while preserving trimmed captions. */
export function normalizeChatMessageContent(params: {
  messageType: ChatSendableMessageType
  content?: string | null
  attachmentName?: string | null
}): string {
  const trimmed = (params.content ?? '').trim()
  if (trimmed.length > 0) {
    return trimmed.slice(0, 4000)
  }

  const cleanName = params.attachmentName?.trim()
  if (params.messageType === 'image') {
    return cleanName ? `Lampiran gambar: ${cleanName}` : 'Lampiran gambar'
  }
  if (params.messageType === 'file') {
    return cleanName ? `Lampiran file: ${cleanName}` : 'Lampiran file'
  }
  return ''
}

/** Formats attachment byte sizes into crisp B, KB, or MB labels. */
export function formatAttachmentSizeLabel(sizeBytes: number | null): string {
  if (!sizeBytes || sizeBytes <= 0) {
    return '0 B'
  }
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`
  }
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Resolves live presence indicator copy in `/orders/$orderId`.
 * Explicit WebSocket connect/disconnect signals override the 5-minute DB `isDesignerOnline` window
 * so leaving the room updates presence promptly.
 */
export function resolveChatPresenceLabel(params: {
  role: 'client' | 'designer'
  counterpartyWsOnline: boolean
  counterpartyHasWsSignal: boolean
  designerLastSeenAt: string | null
  now?: Date
}): { online: boolean; label: string } {
  if (params.counterpartyWsOnline) {
    return { online: true, label: 'Online' }
  }

  if (params.counterpartyHasWsSignal) {
    return {
      online: false,
      label:
        params.role === 'client' ? 'Offline di ruang chat' : 'Offline',
    }
  }

  if (params.role === 'client') {
    const now = params.now ?? new Date()
    const online = isDesignerOnline(params.designerLastSeenAt, now)
    return {
      online,
      label: online
        ? 'Online'
        : formatLastSeenLabel(params.designerLastSeenAt, now),
    }
  }

  return { online: false, label: 'Offline' }
}

/** Inserts or reconciles an authoritative/optimistic chat message without duplicating by `id` or `clientMessageId`. */
export function reconcileChatMessageList(
  current: readonly ChatMessageItem[],
  incoming: ChatMessageItem,
): ChatMessageItem[] {
  let replaced = false
  const next: ChatMessageItem[] = []
  for (const item of current) {
    const matchesCanonicalId = item.id === incoming.id
    const matchesClientId = Boolean(
      incoming.clientMessageId &&
        (item.clientMessageId === incoming.clientMessageId ||
          item.id === incoming.clientMessageId),
    )
    if (matchesCanonicalId || matchesClientId) {
      replaced = true
      next.push({
        ...item,
        ...incoming,
        signedAttachmentUrl:
          incoming.signedAttachmentUrl ?? item.signedAttachmentUrl ?? null,
      })
    } else {
      next.push(item)
    }
  }

  if (!replaced) {
    next.push(incoming)
  }

  next.sort((a, b) => {
    const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    if (diff !== 0) {
      return diff
    }
    return a.id.localeCompare(b.id)
  })

  return next
}

/**
 * Merges a fresh server snapshot with any unconfirmed local `'sending'` or `'failed'`
 * optimistic messages so reconnects and focus refetches never delete retryable messages.
 */
export function mergeOrderChatSnapshot(
  serverSnapshot: OrderChatSnapshot,
  existingSnapshot?: OrderChatSnapshot,
): OrderChatSnapshot {
  if (!existingSnapshot || existingSnapshot.messages.length === 0) {
    return serverSnapshot
  }

  let mergedMessages = [...serverSnapshot.messages]
  for (const localMsg of existingSnapshot.messages) {
    const isPendingOrFailed =
      localMsg.deliveryStatus === 'failed' ||
      localMsg.deliveryStatus === 'sending'
    if (!isPendingOrFailed) {
      continue
    }

    const alreadyConfirmed = mergedMessages.some(
      (srv) =>
        srv.id === localMsg.id ||
        (Boolean(localMsg.clientMessageId) &&
          srv.clientMessageId === localMsg.clientMessageId),
    )
    if (!alreadyConfirmed) {
      mergedMessages = reconcileChatMessageList(mergedMessages, localMsg)
    }
  }

  return {
    ...serverSnapshot,
    messages: mergedMessages,
  }
}
