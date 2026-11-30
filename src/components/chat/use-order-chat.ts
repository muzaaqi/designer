import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { StagedChatAttachment } from '@/lib/media/chat-upload'
import {
  CHAT_WS_HEARTBEAT_MS,
  CHAT_WS_RECONNECT_BASE_MS,
  CHAT_WS_RECONNECT_MAX_MS,
  mergeOrderChatSnapshot,
  normalizeChatMessageContent,
  reconcileChatMessageList,
  wsServerEventSchema,
} from '@/lib/schema/chat'
import type {
  ChatMessageItem,
  ChatSendableMessageType,
  OrderChatSnapshot,
} from '@/lib/schema/chat'
import type { OrderStatus, UserRole } from '@/lib/schema/domain'
import type { OrderMessagePreview } from '@/lib/schema/orders'
import { isTerminalOrderStatus } from '@/lib/schema/orders'
import {
  getOrderChatMessagesFn,
  markOrderChatReadFn,
  sendOrderChatMessageFn,
} from '@/server/functions/chat'

export type ChatConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline'

export interface UseOrderChatOptions {
  orderId: string
  viewerUserId: string
  viewerName: string
  role: UserRole
  orderStatus: OrderStatus
  designerLastSeenAt: string | null
  initialUnreadCount: number
  initialMessages: readonly OrderMessagePreview[]
  onUnreadCountChange?: (count: number) => void
  onRevisionNoteReceived?: () => void
}

export interface UseOrderChatResult {
  messages: readonly ChatMessageItem[]
  unreadCount: number
  connectionState: ChatConnectionState
  counterpartyWsOnline: boolean
  counterpartyHasWsSignal: boolean
  designerLastSeenAt: string | null
  isSending: boolean
  errorMessage: string | null
  clearError: () => void
  sendMessage: (params: {
    text: string
    attachment?: StagedChatAttachment | null
    overrideClientMessageId?: string
  }) => Promise<boolean>
  retryFailedMessage: (clientMessageId: string) => Promise<void>
  markVisibleMessagesRead: () => Promise<void>
}

/** Builds the order-scoped WebSocket endpoint URL matching browser http/https protocol. */
export function buildOrderChatWsUrl(
  orderId: string,
  locationLike?: { protocol: string; host: string },
): string {
  const loc =
    locationLike ??
    (typeof window !== 'undefined'
      ? window.location
      : { protocol: 'http:', host: 'localhost:3000' })
  const wsProtocol = loc.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${wsProtocol}//${loc.host}/api/ws/orders?orderId=${encodeURIComponent(orderId)}`
}

/**
 * Safely attempts to send a frame over an open WebSocket; returns `false`
 * when the socket is missing, non-OPEN, or throws on an in-flight close race.
 */
export function trySendOverSocket(
  socket: { readyState: number; send: (data: string) => void } | null | undefined,
  payload: string,
): boolean {
  if (!socket || socket.readyState !== 1) {
    return false
  }
  try {
    socket.send(payload)
    return true
  } catch {
    return false
  }
}

/**
 * Revokes any tracked `blob:` preview URLs that are no longer referenced in the
 * reconciled message list (e.g. replaced by a real R2 presigned GET URL).
 */
export function cleanupReplacedBlobUrls(
  messages: readonly ChatMessageItem[],
  trackedBlobUrls: Set<string>,
  revokeUrl?: (url: string) => void,
): void {
  if (trackedBlobUrls.size === 0) {
    return
  }
  const activeUrls = new Set<string>()
  for (const msg of messages) {
    if (msg.signedAttachmentUrl?.startsWith('blob:')) {
      activeUrls.add(msg.signedAttachmentUrl)
    }
  }

  const doRevoke =
    revokeUrl ??
    ((url: string) => {
      if (
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        URL.revokeObjectURL(url)
      }
    })

  for (const url of [...trackedBlobUrls]) {
    if (!activeUrls.has(url)) {
      trackedBlobUrls.delete(url)
      doRevoke(url)
    }
  }
}

function toInitialSnapshot(options: {
  orderId: string
  role: UserRole
  orderStatus: OrderStatus
  designerLastSeenAt: string | null
  initialUnreadCount: number
  initialMessages: readonly OrderMessagePreview[]
}): OrderChatSnapshot {
  return {
    orderId: options.orderId,
    role: options.role,
    orderStatus: options.orderStatus,
    counterpartyOnline: false,
    designerLastSeenAt: options.designerLastSeenAt,
    unreadCount: options.initialUnreadCount,
    messages: options.initialMessages.map((msg) => ({
      id: msg.id,
      orderId: options.orderId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      messageType: msg.messageType,
      content: msg.content,
      attachmentKey: msg.attachmentKey ?? null,
      attachmentName: msg.attachmentName ?? null,
      attachmentMime: msg.attachmentMime ?? null,
      attachmentSize: msg.attachmentSize ?? null,
      signedAttachmentUrl: msg.signedAttachmentUrl ?? null,
      readAt: msg.readAt,
      createdAt: msg.createdAt,
      deliveryStatus: 'sent',
    })),
  }
}

const PERMANENT_WS_CLOSE_CODES = new Set([1008, 4401, 4403, 4404])

/**
 * Manages TanStack Query history hydration, Nitro WebSocket live stream,
 * multi-tab presence signals, read receipts, and optimistic UI inside `/orders/$orderId`.
 */
export function useOrderChat(options: UseOrderChatOptions): UseOrderChatResult {
  const {
    orderId,
    viewerUserId,
    viewerName,
    role,
    orderStatus,
    designerLastSeenAt,
    initialUnreadCount,
    initialMessages,
    onUnreadCountChange,
    onRevisionNoteReceived,
  } = options

  const queryClient = useQueryClient()
  const chatQueryKey = useMemo(
    () => ['order-chat', orderId] as const,
    [orderId],
  )
  const initialSnapshot = useMemo(
    () =>
      toInitialSnapshot({
        orderId,
        role,
        orderStatus,
        designerLastSeenAt,
        initialUnreadCount,
        initialMessages,
      }),
    [
      designerLastSeenAt,
      initialMessages,
      initialUnreadCount,
      orderId,
      orderStatus,
      role,
    ],
  )

  const activeLocalBlobUrlsRef = useRef<Set<string>>(new Set())

  const { data: snapshot } = useQuery({
    queryKey: chatQueryKey,
    initialData: initialSnapshot,
    queryFn: async () => {
      const serverSnapshot = await getOrderChatMessagesFn({
        data: { orderId },
      })
      const existing =
        queryClient.getQueryData<OrderChatSnapshot>(chatQueryKey)
      const merged = mergeOrderChatSnapshot(serverSnapshot, existing)
      cleanupReplacedBlobUrls(
        merged.messages,
        activeLocalBlobUrlsRef.current,
      )
      return merged
    },
    staleTime: 15_000,
  })

  const [connectionState, setConnectionState] =
    useState<ChatConnectionState>('connecting')
  const [counterpartyWsOnline, setCounterpartyWsOnline] = useState(
    snapshot.counterpartyOnline,
  )
  const [counterpartyHasWsSignal, setCounterpartyHasWsSignal] = useState(false)
  const [liveDesignerLastSeenAt, setLiveDesignerLastSeenAt] = useState<
    string | null
  >(snapshot.designerLastSeenAt)
  const [isSending, setIsSending] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const onUnreadRef = useRef(onUnreadCountChange)
  onUnreadRef.current = onUnreadCountChange
  const onRevisionNoteRef = useRef(onRevisionNoteReceived)
  onRevisionNoteRef.current = onRevisionNoteReceived

  useEffect(() => {
    setLiveDesignerLastSeenAt(snapshot.designerLastSeenAt)
  }, [snapshot.designerLastSeenAt])

  useEffect(() => {
    onUnreadRef.current?.(snapshot.unreadCount)
  }, [snapshot.unreadCount])

  useEffect(() => {
    const tracked = activeLocalBlobUrlsRef.current
    return () => {
      if (
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        for (const url of tracked) {
          URL.revokeObjectURL(url)
        }
      }
      tracked.clear()
    }
  }, [])

  const sendMarkReadPayload = useCallback(
    async (upToMessageId?: string) => {
      const payload = JSON.stringify({
        type: 'mark_read',
        upToMessageId,
      })
      if (trySendOverSocket(wsRef.current, payload)) {
        return
      }

      try {
        const res = await markOrderChatReadFn({
          data: { orderId, upToMessageId },
        })
        if (res.messageIds.length > 0) {
          queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
            if (!prev) return prev
            const idSet = new Set(res.messageIds)
            const updatedMessages = prev.messages.map((msg) =>
              idSet.has(msg.id) ? { ...msg, readAt: res.readAt } : msg,
            )
            const nextUnread = updatedMessages.filter(
              (m) => m.senderId !== viewerUserId && !m.readAt,
            ).length
            return {
              ...prev,
              unreadCount: nextUnread,
              messages: updatedMessages,
            }
          })
        }
      } catch {
        // Non-blocking fallback mark read
      }
    },
    [chatQueryKey, orderId, queryClient, viewerUserId],
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      return
    }

    let disposed = false
    let reconnectTimer: number | null = null
    let heartbeatTimer: number | null = null
    let attempt = 0

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer)
        heartbeatTimer = null
      }
    }

    const connect = () => {
      if (disposed) return
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting')
      const wsUrl = buildOrderChatWsUrl(orderId)
      const socket = new WebSocket(wsUrl)
      wsRef.current = socket

      socket.onopen = () => {
        if (disposed) {
          socket.close()
          return
        }
        const isReconnect = attempt > 0
        attempt = 0
        setConnectionState('connected')

        if (isReconnect) {
          void queryClient.invalidateQueries({ queryKey: chatQueryKey })
        }

        if (document.visibilityState === 'visible') {
          trySendOverSocket(socket, JSON.stringify({ type: 'mark_read' }))
        }

        heartbeatTimer = window.setInterval(() => {
          trySendOverSocket(socket, JSON.stringify({ type: 'ping' }))
        }, CHAT_WS_HEARTBEAT_MS)
      }

      socket.onmessage = (rawEvent) => {
        if (typeof rawEvent.data !== 'string') return
        let parsedJson: unknown
        try {
          parsedJson = JSON.parse(rawEvent.data)
        } catch {
          return
        }

        const parsed = wsServerEventSchema.safeParse(parsedJson)
        if (!parsed.success) return

        const event = parsed.data
        if (event.type === 'connected') {
          setCounterpartyWsOnline(event.counterpartyOnline)
          setCounterpartyHasWsSignal(true)
          if (event.designerLastSeenAt !== null) {
            setLiveDesignerLastSeenAt(event.designerLastSeenAt)
          }
          return
        }

        if (event.type === 'presence') {
          if (event.userId !== viewerUserId) {
            setCounterpartyWsOnline(event.online)
            setCounterpartyHasWsSignal(true)
          }
          if (event.role === 'designer' && event.lastSeenAt !== null) {
            setLiveDesignerLastSeenAt(event.lastSeenAt)
          }
          return
        }

        if (event.type === 'message_ack') {
          queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
            if (!prev) return prev
            const reconciled = reconcileChatMessageList(prev.messages, {
              ...event.message,
              clientMessageId: event.clientMessageId,
              deliveryStatus: 'sent',
            })
            cleanupReplacedBlobUrls(
              reconciled,
              activeLocalBlobUrlsRef.current,
            )
            return {
              ...prev,
              messages: reconciled,
            }
          })
          return
        }

        if (event.type === 'message_new') {
          const isIncoming = event.message.senderId !== viewerUserId
          queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
            if (!prev) return prev
            const reconciled = reconcileChatMessageList(prev.messages, {
              ...event.message,
              deliveryStatus: 'sent',
            })
            cleanupReplacedBlobUrls(
              reconciled,
              activeLocalBlobUrlsRef.current,
            )
            const nextUnread = reconciled.filter(
              (m) => m.senderId !== viewerUserId && !m.readAt,
            ).length
            return {
              ...prev,
              unreadCount: nextUnread,
              messages: reconciled,
            }
          })

          if (isIncoming && event.message.messageType === 'revision_note') {
            onRevisionNoteRef.current?.()
          }

          if (isIncoming && document.visibilityState === 'visible') {
            trySendOverSocket(
              socket,
              JSON.stringify({
                type: 'mark_read',
                upToMessageId: event.message.id,
              }),
            )
          }
          return
        }

        if (event.type === 'read_receipt') {
          const readIds = new Set(event.messageIds)
          queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
            if (!prev) return prev
            const updatedMessages = prev.messages.map((msg) =>
              readIds.has(msg.id) ? { ...msg, readAt: event.readAt } : msg,
            )
            const nextUnread = updatedMessages.filter(
              (m) => m.senderId !== viewerUserId && !m.readAt,
            ).length
            return {
              ...prev,
              unreadCount: nextUnread,
              messages: updatedMessages,
            }
          })
          return
        }

        if (event.type === 'error') {
          setErrorMessage(event.message)
          if (event.clientMessageId) {
            queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
              if (!prev) return prev
              return {
                ...prev,
                messages: prev.messages.map((msg) =>
                  msg.clientMessageId === event.clientMessageId ||
                  msg.id === event.clientMessageId
                    ? { ...msg, deliveryStatus: 'failed' }
                    : msg,
                ),
              }
            })
          }
        }
      }

      socket.onerror = () => {
        // Error events always precede onclose in browser WebSocket lifecycle
      }

      socket.onclose = (closeEvent) => {
        clearTimers()
        if (wsRef.current === socket) {
          wsRef.current = null
        }
        if (disposed) return

        if (PERMANENT_WS_CLOSE_CODES.has(closeEvent.code)) {
          setConnectionState('offline')
          return
        }

        setConnectionState('reconnecting')
        const delay = Math.min(
          CHAT_WS_RECONNECT_MAX_MS,
          CHAT_WS_RECONNECT_BASE_MS * 2 ** attempt,
        )
        attempt += 1
        reconnectTimer = window.setTimeout(connect, delay)
      }
    }

    connect()

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        trySendOverSocket(wsRef.current, JSON.stringify({ type: 'mark_read' }))
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      clearTimers()
      if (wsRef.current) {
        wsRef.current.close(1000, 'Leaving workspace')
        wsRef.current = null
      }
    }
  }, [chatQueryKey, orderId, queryClient, viewerUserId])

  const sendMessage = useCallback(
    async (params: {
      text: string
      attachment?: StagedChatAttachment | null
      overrideClientMessageId?: string
    }): Promise<boolean> => {
      if (isTerminalOrderStatus(orderStatus)) {
        setErrorMessage(
          'Percakapan ditutup karena status pesanan telah selesai atau berakhir.',
        )
        return false
      }

      const attachment = params.attachment ?? null
      const messageType: ChatSendableMessageType = attachment
        ? attachment.kind
        : 'text'
      const normalizedContent = normalizeChatMessageContent({
        messageType,
        content: params.text,
        attachmentName: attachment?.attachmentName,
      })

      if (!normalizedContent) {
        return false
      }

      const clientMessageId =
        params.overrideClientMessageId ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)

      if (attachment?.localPreviewUrl?.startsWith('blob:')) {
        activeLocalBlobUrlsRef.current.add(attachment.localPreviewUrl)
      }

      const optimisticMessage: ChatMessageItem = {
        id: clientMessageId,
        clientMessageId,
        orderId,
        senderId: viewerUserId,
        senderName: viewerName,
        messageType,
        content: normalizedContent,
        attachmentKey: attachment?.attachmentKey ?? null,
        attachmentName: attachment?.attachmentName ?? null,
        attachmentMime: attachment?.attachmentMime ?? null,
        attachmentSize: attachment?.attachmentSize ?? null,
        signedAttachmentUrl:
          attachment?.kind === 'image'
            ? (attachment.localPreviewUrl ?? null)
            : null,
        readAt: null,
        createdAt: new Date().toISOString(),
        deliveryStatus: 'sending',
      }

      setErrorMessage(null)
      queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
        const base = prev ?? initialSnapshot
        return {
          ...base,
          messages: reconcileChatMessageList(base.messages, optimisticMessage),
        }
      })

      const wsPayload = JSON.stringify({
        type: 'send_message',
        clientMessageId,
        messageType,
        content: normalizedContent,
        attachmentKey: attachment?.attachmentKey ?? null,
        attachmentName: attachment?.attachmentName ?? null,
        attachmentMime: attachment?.attachmentMime ?? null,
        attachmentSize: attachment?.attachmentSize ?? null,
      })

      if (trySendOverSocket(wsRef.current, wsPayload)) {
        return true
      }

      // HTTP server function fallback while WebSocket reconnects or close raced
      setIsSending(true)
      try {
        const persisted = await sendOrderChatMessageFn({
          data: {
            orderId,
            clientMessageId,
            messageType,
            content: normalizedContent,
            attachmentKey: attachment?.attachmentKey ?? null,
            attachmentName: attachment?.attachmentName ?? null,
            attachmentMime: attachment?.attachmentMime ?? null,
            attachmentSize: attachment?.attachmentSize ?? null,
          },
        })
        queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
          if (!prev) return prev
          const reconciled = reconcileChatMessageList(prev.messages, {
            ...persisted,
            clientMessageId,
            deliveryStatus: 'sent',
          })
          cleanupReplacedBlobUrls(reconciled, activeLocalBlobUrlsRef.current)
          return {
            ...prev,
            messages: reconciled,
          }
        })
        return true
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Pesan gagal dikirim. Coba kirim ulang.'
        setErrorMessage(msg)
        queryClient.setQueryData<OrderChatSnapshot>(chatQueryKey, (prev) => {
          if (!prev) return prev
          return {
            ...prev,
            messages: prev.messages.map((item) =>
              item.clientMessageId === clientMessageId ||
              item.id === clientMessageId
                ? { ...item, deliveryStatus: 'failed' }
                : item,
            ),
          }
        })
        return false
      } finally {
        setIsSending(false)
      }
    },
    [
      chatQueryKey,
      initialSnapshot,
      orderId,
      orderStatus,
      queryClient,
      viewerName,
      viewerUserId,
    ],
  )

  const retryFailedMessage = useCallback(
    async (clientMessageId: string) => {
      const current = queryClient.getQueryData<OrderChatSnapshot>(chatQueryKey)
      const target = current?.messages.find(
        (m) =>
          m.clientMessageId === clientMessageId || m.id === clientMessageId,
      )
      if (!target) return

      const attachment: StagedChatAttachment | null =
        (target.messageType === 'image' || target.messageType === 'file') &&
        target.attachmentKey &&
        target.attachmentName &&
        target.attachmentMime &&
        target.attachmentSize
          ? {
              kind: target.messageType,
              attachmentKey: target.attachmentKey,
              attachmentName: target.attachmentName,
              attachmentMime: target.attachmentMime,
              attachmentSize: target.attachmentSize,
              localPreviewUrl: target.signedAttachmentUrl ?? null,
            }
          : null

      await sendMessage({
        text: target.content,
        attachment,
        overrideClientMessageId: clientMessageId,
      })
    },
    [chatQueryKey, queryClient, sendMessage],
  )

  return {
    messages: snapshot.messages,
    unreadCount: snapshot.unreadCount,
    connectionState,
    counterpartyWsOnline,
    counterpartyHasWsSignal,
    designerLastSeenAt: liveDesignerLastSeenAt,
    isSending,
    errorMessage,
    clearError: () => setErrorMessage(null),
    sendMessage,
    retryFailedMessage,
    markVisibleMessagesRead: () => sendMarkReadPayload(),
  }
}
