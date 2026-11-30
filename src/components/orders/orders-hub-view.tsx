import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  ArrowRightIcon,
  ClipboardListIcon,
  ClockIcon,
  MessageSquareIcon,
  WalletIcon,
} from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import { formatBriefCurrency } from '@/lib/schema/brief'
import type { OrderStatus } from '@/lib/schema/domain'
import {
  formatCountdownLabel,
  getOrderStatusBadgeVariant,
} from '@/lib/schema/orders'
import type {
  OrderHubItem,
  OrdersFilterTab,
  OrdersHubData,
} from '@/lib/schema/orders'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import { AppShell } from '@/components/layout/app-shell'
import { OrderStatusBadge } from '@/components/orders/order-status-badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

export interface OrdersHubViewProps {
  viewer: SessionUser
  data: OrdersHubData
}

const ACTIVE_WORK_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'consultation',
  'in_progress',
  'delivered',
  'revision_requested',
])

const NEGOTIATION_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'offered',
  'awaiting_payment',
])

const CLOSED_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'completed',
  'declined',
  'rejected',
  'expired',
  'payment_expired',
  'cancelled',
])

function matchesHubTab(status: OrderStatus, tab: OrdersFilterTab): boolean {
  switch (tab) {
    case 'all':
      return true
    case 'incoming':
      return status === 'applied'
    case 'negotiation':
      return NEGOTIATION_STATUSES.has(status)
    case 'active':
      return ACTIVE_WORK_STATUSES.has(status)
    case 'completed':
      return CLOSED_STATUSES.has(status)
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

function resolveCardTimerText(item: OrderHubItem): string | null {
  if (item.status === 'applied') {
    const label = formatCountdownLabel(item.appliedExpiresAt)
    return label ? `Batas respon desainer: ${label}` : null
  }
  if (item.status === 'offered' && item.offerExpiresAt) {
    const label = formatCountdownLabel(item.offerExpiresAt)
    return label ? `Berlaku: ${label}` : null
  }
  if (
    (item.status === 'in_progress' ||
      item.status === 'delivered' ||
      item.status === 'revision_requested') &&
    item.deadlineAt
  ) {
    const label = formatCountdownLabel(item.deadlineAt)
    return label ? `Tenggat: ${label}` : null
  }
  return null
}

/** Unified role-aware `/orders` hub (`max-w-4xl`) with ledger summary, filter tabs, and unread indicators. */
export function OrdersHubView({ viewer, data }: OrdersHubViewProps) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<OrdersFilterTab>('all')

  const isDesigner = data.role === 'designer'
  const filteredItems = data.items.filter((item) =>
    matchesHubTab(item.status, activeTab),
  )

  const counts = {
    all: data.items.length,
    incoming: data.items.filter((item) => item.status === 'applied').length,
    negotiation: data.items.filter((item) =>
      NEGOTIATION_STATUSES.has(item.status),
    ).length,
    active: data.items.filter((item) => ACTIVE_WORK_STATUSES.has(item.status))
      .length,
    completed: data.items.filter((item) => CLOSED_STATUSES.has(item.status))
      .length,
  }

  const tabs: readonly { id: OrdersFilterTab; label: string; count: number }[] =
    isDesigner
      ? [
          { id: 'all', label: 'Semua', count: counts.all },
          { id: 'incoming', label: 'Brief Masuk', count: counts.incoming },
          { id: 'negotiation', label: 'Penawaran', count: counts.negotiation },
          { id: 'active', label: 'Berjalan', count: counts.active },
          { id: 'completed', label: 'Selesai', count: counts.completed },
        ]
      : [
          { id: 'all', label: 'Semua', count: counts.all },
          { id: 'incoming', label: 'Menunggu', count: counts.incoming },
          { id: 'negotiation', label: 'Penawaran', count: counts.negotiation },
          { id: 'active', label: 'Berjalan', count: counts.active },
          { id: 'completed', label: 'Selesai', count: counts.completed },
        ]

  const navigateHref = (
    event: React.MouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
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
    void router.navigate({ href })
  }

  return (
    <AppShell user={viewer} pathname="/orders" maxWidth="focused">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1.5">
          <h1 className="font-serif-editorial text-3xl font-normal tracking-tight text-foreground">
            Pesanan Desain Interior
          </h1>
          <p className="text-sm text-muted-foreground">
            {isDesigner
              ? 'Kelola brief yang masuk, kirim penawaran harga, pantau pengerjaan, dan tinjau ringkasan saldo.'
              : 'Pantau status brief, tinjau penawaran desainer, pembayaran, serta diskusi tiap pesanan.'}
          </p>
        </header>

        {isDesigner && data.ledger && (
          <Card size="sm">
            <CardHeader>
              <div className="flex items-center gap-2">
                <WalletIcon className="size-4 text-muted-foreground" />
                <CardTitle>Ringkasan Saldo Studio</CardTitle>
              </div>
              <CardDescription>
                Dihitung langsung dari buku besar transaksi (escrow &amp;
                pelepasan dana desain selesai).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <p className="text-xs text-muted-foreground">
                    Dana di Escrow
                  </p>
                  <p className="mt-1 text-xl font-semibold text-foreground tabular-nums">
                    {formatBriefCurrency(data.ledger.inEscrowBalance)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <p className="text-xs text-muted-foreground">
                    Saldo Tersedia
                  </p>
                  <p className="mt-1 text-xl font-semibold text-foreground tabular-nums">
                    {formatBriefCurrency(data.ledger.availableBalance)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {!isDesigner && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card size="sm">
              <CardContent>
                <span className="text-xs text-muted-foreground">Menunggu</span>
                <p className="text-xl font-semibold text-foreground tabular-nums">
                  {counts.incoming}
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent>
                <span className="text-xs text-muted-foreground">
                  Penawaran / Bayar
                </span>
                <p className="text-xl font-semibold text-foreground tabular-nums">
                  {counts.negotiation}
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent>
                <span className="text-xs text-muted-foreground">Berjalan</span>
                <p className="text-xl font-semibold text-foreground tabular-nums">
                  {counts.active}
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent>
                <span className="text-xs text-muted-foreground">
                  Selesai / Tutup
                </span>
                <p className="text-xl font-semibold text-foreground tabular-nums">
                  {counts.completed}
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        <div className="overflow-x-auto pb-1">
          <Tabs
            value={activeTab}
            onValueChange={(next) => setActiveTab(next as OrdersFilterTab)}
          >
            <TabsList>
              {tabs.map((tabItem) => (
                <TabsTrigger key={tabItem.id} value={tabItem.id}>
                  {tabItem.label} ({tabItem.count})
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {data.items.length === 0 ? (
          <Empty variant="outline">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ClipboardListIcon />
              </EmptyMedia>
              <EmptyTitle>Belum ada pesanan</EmptyTitle>
              <EmptyDescription>
                {isDesigner
                  ? 'Lengkapi profil dan karya portofolio studio agar klien mudah menemukanmu.'
                  : 'Telusuri desainer interior pilihan lalu ajukan brief ruangan pertamamu.'}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <a
                href={isDesigner ? '/profile' : '/explore'}
                onClick={(event) =>
                  navigateHref(event, isDesigner ? '/profile' : '/explore')
                }
                className={buttonVariants({ variant: 'outline' })}
              >
                {isDesigner ? 'Kelola Profil Studio' : 'Cari Desainer'}
              </a>
            </EmptyContent>
          </Empty>
        ) : filteredItems.length === 0 ? (
          <Empty variant="outline">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ClipboardListIcon />
              </EmptyMedia>
              <EmptyTitle>Belum ada pesanan pada kategori ini</EmptyTitle>
              <EmptyDescription>
                Pilih tab lain atau tampilkan semua pesanan untuk melihat daftar
                lengkap.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setActiveTab('all')}>
                Tampilkan Semua
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="flex flex-col gap-4">
            {filteredItems.map((item) => {
              const timerText = resolveCardTimerText(item)
              const orderHref = `/orders/${item.id}`

              return (
                <Card key={item.id} interactive>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar size="default">
                          {item.counterpartyAvatarUrl && (
                            <AvatarImage
                              src={item.counterpartyAvatarUrl}
                              alt={item.counterpartyName}
                            />
                          )}
                          <AvatarFallback>
                            {getInitials(item.counterpartyName)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <CardTitle>{item.counterpartyName}</CardTitle>
                          <CardDescription>
                            {getRoomCategoryLabel(item.roomCategory)}
                          </CardDescription>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.unreadCount > 0 && (
                          <Badge
                            variant={getOrderStatusBadgeVariant(item.status)}
                          >
                            <MessageSquareIcon />
                            {item.unreadCount} pesan baru
                          </Badge>
                        )}
                        <OrderStatusBadge status={item.status} />
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent>
                    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-3">
                      <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium text-foreground tabular-nums">
                          {item.offeredPrice !== null
                            ? `${formatBriefCurrency(item.offeredPrice)}${
                                item.offeredDurationDays !== null
                                  ? ` · ${item.offeredDurationDays} hari`
                                  : ''
                              }`
                            : 'Menunggu penawaran desainer'}
                        </span>
                        {timerText && (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                            <ClockIcon className="size-3.5 shrink-0" />
                            {timerText}
                          </span>
                        )}
                      </div>

                      <a
                        href={orderHref}
                        onClick={(event) => navigateHref(event, orderHref)}
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                        })}
                      >
                        Buka Detail
                        <ArrowRightIcon data-icon="inline-end" />
                      </a>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </AppShell>
  )
}
