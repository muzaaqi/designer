import { MessageSquareIcon } from 'lucide-react'
import type { OrderMessagePreview } from '@/lib/schema/orders'
import { formatLastSeenLabel, isDesignerOnline } from '@/lib/schema/profile'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface OrderChatPanelProps {
  role: 'client' | 'designer'
  designerName: string
  clientName: string
  designerLastSeenAt: string | null
  unreadCount: number
  messagesPreview: readonly OrderMessagePreview[]
}

/** Order-scoped `#order-chat` panel embedded inside `/orders/$orderId` (prepared for Fase 8 WebSocket + R2 attachments). */
export function OrderChatPanel({
  role,
  designerName,
  clientName,
  designerLastSeenAt,
  unreadCount,
  messagesPreview,
}: OrderChatPanelProps) {
  const showDesignerPresence = role === 'client'
  const online = isDesignerOnline(designerLastSeenAt)
  const presenceLabel = online
    ? 'Online'
    : formatLastSeenLabel(designerLastSeenAt)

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
              {showDesignerPresence && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2 rounded-full',
                      online ? 'bg-success' : 'bg-muted-foreground/40',
                    )}
                  />
                  {presenceLabel}
                </span>
              )}
              {unreadCount > 0 && (
                <Badge variant="secondary">{unreadCount} belum dibaca</Badge>
              )}
            </div>
          </div>
          <CardDescription>
            Diskusi terpadu khusus pesanan ini bersama{' '}
            {showDesignerPresence ? designerName : clientName}.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <div className="flex flex-col gap-3">
            {messagesPreview.length > 0 ? (
              <div className="flex flex-col gap-2.5">
                {messagesPreview.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-lg border border-border bg-muted/30 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {msg.senderName}
                      </span>
                      <span>
                        {new Date(msg.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-foreground">
                      {msg.content}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                Belum ada riwayat pesan pada pesanan ini. Pengiriman pesan teks
                dan lampiran file R2 real-time akan diaktifkan di tahap WebSocket
                berikutnya pada panel yang sama ini.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
