import { useEffect, useRef } from 'react'
import {
  AlertCircleIcon,
  MessageSquareIcon,
  WifiIcon,
  WifiOffIcon,
  XIcon,
} from 'lucide-react'
import { resolveChatPresenceLabel } from '@/lib/schema/chat'
import type { OrderStatus } from '@/lib/schema/domain'
import type { OrderMessagePreview } from '@/lib/schema/orders'
import { isTerminalOrderStatus } from '@/lib/schema/orders'
import { ChatComposer } from '@/components/chat/chat-composer'
import { ChatMessageItemBubble } from '@/components/chat/chat-message-item'
import { useOrderChat } from '@/components/chat/use-order-chat'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export interface OrderChatPanelProps {
  orderId: string
  viewerUserId: string
  viewerName: string
  role: 'client' | 'designer'
  orderStatus: OrderStatus
  designerName: string
  clientName: string
  designerLastSeenAt: string | null
  unreadCount: number
  messagesPreview: readonly OrderMessagePreview[]
  onUnreadCountChange?: (count: number) => void
  onRevisionNoteReceived?: () => void
}

function getConnectionStatusMeta(
  state: 'connecting' | 'connected' | 'reconnecting' | 'offline',
): { label: string; isOnline: boolean } {
  switch (state) {
    case 'connected':
      return { label: 'Live', isOnline: true }
    case 'reconnecting':
      return { label: 'Menghubungkan ulang...', isOnline: false }
    case 'offline':
      return { label: 'Mode sinkron', isOnline: false }
    default:
      return { label: 'Menghubungkan...', isOnline: false }
  }
}

/** Order-scoped `#order-chat` real-time WebSocket + R2 panel inside `/orders/$orderId`. */
export function OrderChatPanel({
  orderId,
  viewerUserId,
  viewerName,
  role,
  orderStatus,
  designerName,
  clientName,
  designerLastSeenAt,
  unreadCount: initialUnreadCount,
  messagesPreview,
  onUnreadCountChange,
  onRevisionNoteReceived,
}: OrderChatPanelProps) {
  const {
    messages,
    unreadCount,
    connectionState,
    counterpartyWsOnline,
    counterpartyHasWsSignal,
    designerLastSeenAt: liveDesignerLastSeenAt,
    isSending,
    errorMessage,
    clearError,
    sendMessage,
    retryFailedMessage,
  } = useOrderChat({
    orderId,
    viewerUserId,
    viewerName,
    role,
    orderStatus,
    designerLastSeenAt,
    initialUnreadCount,
    initialMessages: messagesPreview,
    onUnreadCountChange,
    onRevisionNoteReceived,
  })

  const messageEndRef = useRef<HTMLDivElement | null>(null)
  const prevCountRef = useRef(messages.length)

  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      messageEndRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      })
    }
    prevCountRef.current = messages.length
  }, [messages.length])

  const presence = resolveChatPresenceLabel({
    role,
    counterpartyWsOnline,
    counterpartyHasWsSignal,
    designerLastSeenAt: liveDesignerLastSeenAt,
  })
  const connectionMeta = getConnectionStatusMeta(connectionState)
  const isLocked = isTerminalOrderStatus(orderStatus)
  const counterpartyLabel = role === 'client' ? designerName : clientName

  return (
    <section id="order-chat" aria-labelledby="order-chat-heading">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquareIcon className="size-4 text-muted-foreground" />
              <CardTitle id="order-chat-heading">Chat Pesanan</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2 rounded-full',
                    presence.online ? 'bg-success' : 'bg-muted-foreground/40',
                  )}
                />
                {presence.label}
              </span>
              <Badge variant="outline">
                {connectionMeta.isOnline ? (
                  <WifiIcon data-icon="inline-start" />
                ) : (
                  <WifiOffIcon data-icon="inline-start" />
                )}
                {connectionMeta.label}
              </Badge>
              {unreadCount > 0 && (
                <Badge variant="secondary">{unreadCount} belum dibaca</Badge>
              )}
            </div>
          </div>
          <CardDescription>
            Diskusi terpadu khusus pesanan ini bersama {counterpartyLabel}.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <div className="flex flex-col gap-4">
            {errorMessage && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertTitle>Pesan belum terkirim</AlertTitle>
                <AlertDescription>
                  <div className="flex items-center justify-between gap-2">
                    <span>{errorMessage}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Tutup pemberitahuan error"
                      onClick={clearError}
                    >
                      <XIcon />
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            <div
              role="log"
              aria-live="polite"
              aria-label="Riwayat pesan pesanan"
              className="flex max-h-96 flex-col gap-3 overflow-y-auto pr-1"
            >
              {messages.length > 0 ? (
                messages.map((msg) => (
                  <ChatMessageItemBubble
                    key={msg.clientMessageId ?? msg.id}
                    message={msg}
                    isOwn={msg.senderId === viewerUserId}
                    orderId={orderId}
                    onRetryFailed={(clientMsgId) => {
                      void retryFailedMessage(clientMsgId)
                    }}
                  />
                ))
              ) : (
                <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                  Belum ada percakapan pada pesanan ini. Mulai diskusikan ruang,
                  kirim gambar referensi WebP, atau lampirkan file PDF/ZIP di
                  bawah ini.
                </p>
              )}
              <div ref={messageEndRef} />
            </div>

            <Separator />

            <ChatComposer
              orderId={orderId}
              isLocked={isLocked}
              isSending={isSending}
              onSend={sendMessage}
            />
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
