import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { ArrowLeftIcon, ClipboardListIcon } from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import type { OrderDetailData } from '@/lib/schema/orders'
import { AppShell } from '@/components/layout/app-shell'
import { OrderBriefCard } from '@/components/orders/order-brief-card'
import { OrderChatPanel } from '@/components/orders/order-chat-panel'
import { OrderDeliveriesPanel } from '@/components/orders/order-deliveries-panel'
import { OrderOfferPanel } from '@/components/orders/order-offer-panel'
import { OrderReviewPanel } from '@/components/orders/order-review-panel'
import { OrderTimeline } from '@/components/orders/order-timeline'
import { buttonVariants } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'

export interface OrderDetailViewProps {
  orderId: string
  viewer: SessionUser
  data: OrderDetailData | null
}

/** Focused workspace (`/orders/$orderId`, `max-w-4xl`, no bottom nav) uniting timeline, Brief Card, offers, and chat. */
export function OrderDetailView({
  orderId,
  viewer,
  data,
}: OrderDetailViewProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [liveUnreadCount, setLiveUnreadCount] = useState(data?.unreadCount ?? 0)

  useEffect(() => {
    setLiveUnreadCount(data?.unreadCount ?? 0)
  }, [data?.order.id, data?.unreadCount])

  const handleBackToOrders = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey
    ) {
      return
    }
    event.preventDefault()
    void router.navigate({ href: '/orders' })
  }

  if (!data) {
    return (
      <AppShell
        user={viewer}
        pathname={`/orders/${orderId}`}
        maxWidth="focused"
      >
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClipboardListIcon />
            </EmptyMedia>
            <EmptyTitle>Pesanan tidak ditemukan</EmptyTitle>
            <EmptyDescription>
              Pesanan yang kamu cari tidak tersedia atau kamu tidak terdaftar
              sebagai peserta pesanan ini.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <a
              href="/orders"
              onClick={handleBackToOrders}
              className={buttonVariants({ variant: 'outline' })}
            >
              <ArrowLeftIcon data-icon="inline-start" />
              Kembali ke Daftar Pesanan
            </a>
          </EmptyContent>
        </Empty>
      </AppShell>
    )
  }

  const handleWorkspaceRefresh = async (options?: {
    invalidateChat?: boolean
  }) => {
    if (options?.invalidateChat) {
      await queryClient.invalidateQueries({
        queryKey: ['order-chat', data.order.id],
      })
    }
    await router.invalidate()
  }

  return (
    <AppShell user={viewer} pathname={`/orders/${orderId}`} maxWidth="focused">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <a
            href="/orders"
            onClick={handleBackToOrders}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Semua Pesanan
          </a>
        </div>

        <OrderTimeline
          data={data}
          unreadCountOverride={liveUnreadCount}
        />

        <OrderDeliveriesPanel
          data={data}
          onActionSuccess={handleWorkspaceRefresh}
        />

        <OrderReviewPanel
          orderId={data.order.id}
          status={data.effectiveStatus}
          isDesigner={data.role === 'designer'}
          review={data.review ?? null}
          onReviewSubmitted={() => handleWorkspaceRefresh()}
        />

        <OrderOfferPanel
          key={data.order.id}
          data={data}
          onMutated={() => {
            void router.invalidate()
          }}
        />

        <OrderBriefCard brief={data.brief} />

        <OrderChatPanel
          orderId={data.order.id}
          viewerUserId={viewer.id}
          viewerName={viewer.name}
          role={data.role}
          orderStatus={data.effectiveStatus}
          designerName={data.order.designerName}
          clientName={data.order.clientName}
          designerLastSeenAt={data.order.designerLastSeenAt}
          unreadCount={data.unreadCount}
          messagesPreview={data.messagesPreview}
          onUnreadCountChange={setLiveUnreadCount}
          onRevisionNoteReceived={() => {
            void router.invalidate()
          }}
        />
      </div>
    </AppShell>
  )
}
