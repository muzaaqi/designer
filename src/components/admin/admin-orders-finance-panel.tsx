import { useMemo, useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { formatBriefCurrency } from '@/lib/schema/brief'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import type { AdminOrderRow, AdminPaymentRow } from '@/lib/schema/admin'
import type { OrderStatus, PaymentStatus } from '@/lib/schema/domain'
import {
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
} from '@/lib/schema/orders'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'

export interface AdminOrdersFinancePanelProps {
  orders: readonly AdminOrderRow[]
  payments: readonly AdminPaymentRow[]
}

type OrderGroupFilter = 'all' | 'active' | 'completed' | 'closed'

const CLOSED_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'declined',
  'rejected',
  'expired',
  'payment_expired',
  'cancelled',
])

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Menunggu',
  paid: 'Lunas',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
}

function getPaymentBadgeVariant(
  status: PaymentStatus,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'paid':
      return 'default'
    case 'pending':
      return 'secondary'
    case 'failed':
      return 'destructive'
    case 'expired':
      return 'outline'
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatDateTime(iso: string | null): string {
  if (!iso) return '-'
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '-' : dateTimeFormatter.format(parsed)
}

/** Displays platform-wide order monitoring and DOKU Checkout / escrow transaction logs. */
export function AdminOrdersFinancePanel({
  orders,
  payments,
}: AdminOrdersFinancePanelProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [orderGroup, setOrderGroup] = useState<OrderGroupFilter>('all')

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return orders.filter((ord) => {
      if (orderGroup === 'completed' && ord.effectiveStatus !== 'completed') {
        return false
      }
      if (
        orderGroup === 'closed' &&
        !CLOSED_STATUSES.has(ord.effectiveStatus)
      ) {
        return false
      }
      if (
        orderGroup === 'active' &&
        (ord.effectiveStatus === 'completed' ||
          CLOSED_STATUSES.has(ord.effectiveStatus))
      ) {
        return false
      }
      if (!q) return true
      return (
        ord.id.toLowerCase().includes(q) ||
        ord.clientName.toLowerCase().includes(q) ||
        ord.designerName.toLowerCase().includes(q) ||
        (ord.latestInvoiceNumber?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [orders, searchQuery, orderGroup])

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Monitoring Pesanan</CardTitle>
          <CardDescription>
            Pantau status pesanan, nilai penawaran, addon revisi berbayar, dan
            pemakaian kuota revisi di seluruh platform.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Cari ID pesanan, klien, desainer, atau invoice..."
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { value: 'all', label: 'Semua' },
                  { value: 'active', label: 'Berjalan' },
                  { value: 'completed', label: 'Selesai' },
                  { value: 'closed', label: 'Ditutup' },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  variant={orderGroup === opt.value ? 'default' : 'outline'}
                  onClick={() => setOrderGroup(opt.value)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Belum ada pesanan yang cocok dengan filter saat ini.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredOrders.map((ord) => {
                const totalMaxRevisions =
                  ord.maxRevisions !== null
                    ? ord.maxRevisions + ord.extraRevisionsGranted
                    : null
                return (
                  <div
                    key={ord.id}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          #{ord.id.slice(0, 8)}
                        </span>
                        <span className="text-sm font-semibold text-foreground">
                          {getRoomCategoryLabel(ord.roomCategory)}
                        </span>
                        <Badge
                          variant={getOrderStatusBadgeVariant(
                            ord.effectiveStatus,
                          )}
                        >
                          {formatOrderStatusLabel(ord.effectiveStatus)}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Diperbarui {formatDateTime(ord.updatedAt)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                      <div>
                        <span className="font-medium text-foreground">
                          Peserta:
                        </span>{' '}
                        {ord.clientName} → {ord.designerName}
                      </div>
                      <div className="tabular-nums">
                        <span className="font-medium text-foreground">
                          Nilai Escrow:
                        </span>{' '}
                        {ord.offerPrice !== null
                          ? formatBriefCurrency(
                              ord.offerPrice + ord.paidRevisionAddonsTotal,
                            )
                          : 'Belum ada penawaran'}
                        {ord.paidRevisionAddonsTotal > 0
                          ? ` (+${formatBriefCurrency(ord.paidRevisionAddonsTotal)} revisi)`
                          : ''}
                      </div>
                      <div className="tabular-nums">
                        <span className="font-medium text-foreground">
                          Revisi:
                        </span>{' '}
                        {totalMaxRevisions !== null
                          ? `${ord.revisionsUsed}/${totalMaxRevisions}`
                          : `${ord.revisionsUsed} (fleksibel)`}
                        {ord.latestInvoiceNumber
                          ? ` · Invoice ${ord.latestInvoiceNumber}`
                          : ''}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Separator />

      <Card>
        <CardHeader>
          <CardTitle>Riwayat Transaksi &amp; Escrow DOKU</CardTitle>
          <CardDescription>
            Log seluruh invoice pembayaran penawaran awal dan revisi tambahan
            berbayar yang masuk ke sistem escrow.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {payments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Belum ada transaksi pembayaran DOKU yang tercatat.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {payments.map((pay) => (
                <div
                  key={pay.id}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {pay.invoiceNumber}
                      </span>
                      <Badge
                        variant={
                          pay.kind === 'revision_addon'
                            ? 'secondary'
                            : 'outline'
                        }
                      >
                        {pay.kind === 'revision_addon'
                          ? 'Revisi Tambahan'
                          : 'Penawaran Awal'}
                      </Badge>
                      <Badge variant={getPaymentBadgeVariant(pay.status)}>
                        {PAYMENT_STATUS_LABELS[pay.status]}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Pesanan #{pay.orderId.slice(0, 8)} · {pay.clientName} →{' '}
                      {pay.designerName}
                      {pay.paymentMethod ? ` · ${pay.paymentMethod}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-0.5 sm:items-end">
                    <span className="text-sm font-semibold text-foreground tabular-nums">
                      {formatBriefCurrency(pay.amount)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {pay.paidAt
                        ? `Dibayar ${formatDateTime(pay.paidAt)}`
                        : `Dibuat ${formatDateTime(pay.createdAt)}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
