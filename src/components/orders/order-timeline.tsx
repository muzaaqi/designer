import {
  CheckIcon,
  ClockIcon,
  MessageSquareIcon,
} from 'lucide-react'
import { formatCountdownLabel, getPaymentExpiryAt } from '@/lib/schema/orders'
import type { OrderDetailData } from '@/lib/schema/orders'
import type { OrderStatus } from '@/lib/schema/domain'
import { OrderStatusBadge } from '@/components/orders/order-status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface OrderTimelineProps {
  data: OrderDetailData
  unreadCountOverride?: number
}

const TIMELINE_STEPS: readonly {
  key: string
  label: string
  statuses: readonly OrderStatus[]
}[] = [
  { key: 'applied', label: 'Brief', statuses: ['applied'] },
  { key: 'offered', label: 'Penawaran', statuses: ['offered'] },
  {
    key: 'awaiting_payment',
    label: 'Bayar',
    statuses: ['awaiting_payment'],
  },
  { key: 'consultation', label: 'Konsultasi', statuses: ['consultation'] },
  { key: 'in_progress', label: 'Kerja', statuses: ['in_progress'] },
  {
    key: 'delivered',
    label: 'Revisi',
    statuses: ['delivered', 'revision_requested'],
  },
  { key: 'completed', label: 'Selesai', statuses: ['completed'] },
]

function resolveStageIndex(status: OrderStatus): number {
  const index = TIMELINE_STEPS.findIndex((step) =>
    step.statuses.includes(status),
  )
  return index
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

function resolveTerminalMessage(
  status: OrderStatus,
  declineReason: string | null,
): { title: string; description: string } | null {
  switch (status) {
    case 'declined':
      return {
        title: 'Brief ditolak oleh desainer',
        description:
          declineReason ||
          'Desainer belum dapat menerima brief ini. Kamu bisa memilih desainer lain di halaman Cari.',
      }
    case 'rejected':
      return {
        title: 'Penawaran ditolak oleh klien',
        description:
          'Pesanan ini ditutup karena penawaran tidak disetujui oleh klien.',
      }
    case 'expired':
      return {
        title: 'Pesanan kedaluwarsa',
        description:
          'Batas waktu respon 48 jam atau masa berlaku penawaran 24 jam telah berakhir.',
      }
    case 'payment_expired':
      return {
        title: 'Batas waktu pembayaran berakhir',
        description:
          'Tagihan pembayaran tidak diselesaikan dalam batas waktu 24 jam.',
      }
    case 'cancelled':
      return {
        title: 'Pesanan dibatalkan sebelum pembayaran',
        description:
          'Pesanan telah dibatalkan oleh klien sebelum transaksi pembayaran dilakukan.',
      }
    default:
      return null
  }
}

function resolveHeaderCountdown(data: OrderDetailData): string | null {
  if (data.effectiveStatus === 'applied') {
    const label = formatCountdownLabel(data.appliedExpiresAt)
    return label ? `Batas respon desainer (48 jam): ${label}` : null
  }
  if (data.effectiveStatus === 'offered' && data.activeOffer) {
    const label = formatCountdownLabel(data.activeOffer.expiresAt)
    return label ? `Masa berlaku penawaran (24 jam): ${label}` : null
  }
  if (data.effectiveStatus === 'awaiting_payment') {
    const target =
      data.order.paymentExpiresAt ?? getPaymentExpiryAt(data.order.updatedAt)
    const label = formatCountdownLabel(target)
    return label ? `Batas waktu pembayaran (24 jam): ${label}` : null
  }
  if (
    (data.effectiveStatus === 'in_progress' ||
      data.effectiveStatus === 'delivered' ||
      data.effectiveStatus === 'revision_requested') &&
    data.order.deadlineAt
  ) {
    const label = formatCountdownLabel(data.order.deadlineAt)
    return label ? `Estimasi selesai pengerjaan: ${label}` : null
  }
  return null
}

/** Displays counterparty identity, 13-status progression timeline, countdowns, and integrated `#order-chat` anchor. */
export function OrderTimeline({
  data,
  unreadCountOverride,
}: OrderTimelineProps) {
  const isClient = data.role === 'client'
  const displayedUnreadCount = unreadCountOverride ?? data.unreadCount
  const counterpartyName = isClient
    ? data.order.designerName
    : data.order.clientName
  const counterpartyAvatar = isClient
    ? data.order.designerAvatarUrl
    : data.order.clientAvatarUrl
  const activeStageIndex = resolveStageIndex(data.effectiveStatus)
  const terminalBanner = resolveTerminalMessage(
    data.effectiveStatus,
    data.order.declineReason,
  )
  const countdownText = resolveHeaderCountdown(data)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar size="default">
              {counterpartyAvatar && (
                <AvatarImage src={counterpartyAvatar} alt={counterpartyName} />
              )}
              <AvatarFallback>{getInitials(counterpartyName)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {isClient ? 'Desainer Pilihan' : 'Klien'}
              </p>
              <CardTitle>{counterpartyName}</CardTitle>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={data.effectiveStatus} />
            <a
              href="#order-chat"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <MessageSquareIcon data-icon="inline-start" />
              Chat Pesanan
              {displayedUnreadCount > 0 ? ` (${displayedUnreadCount})` : ''}
            </a>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-4">
          {countdownText && (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-medium text-foreground tabular-nums">
              <ClockIcon className="size-4 shrink-0 text-muted-foreground" />
              <span>{countdownText}</span>
            </div>
          )}

          {terminalBanner ? (
            <Alert variant="destructive">
              <AlertTitle>{terminalBanner.title}</AlertTitle>
              <AlertDescription>{terminalBanner.description}</AlertDescription>
            </Alert>
          ) : (
            <ol
              aria-label="Tahapan progres pesanan"
              className="grid grid-cols-2 gap-2 sm:grid-cols-7"
            >
              {TIMELINE_STEPS.map((step, index) => {
                const isDone =
                  activeStageIndex > index ||
                  (step.key === 'completed' &&
                    data.effectiveStatus === 'completed')
                const isCurrent = activeStageIndex === index && !isDone

                return (
                  <li
                    key={step.key}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium',
                      isDone
                        ? 'border-primary bg-primary text-primary-foreground'
                        : isCurrent
                          ? 'border-primary bg-muted text-foreground'
                          : 'border-border bg-card text-muted-foreground',
                    )}
                  >
                    {isDone && <CheckIcon className="size-3.5 shrink-0" />}
                    <span>{step.label}</span>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
