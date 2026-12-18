import {
  ClipboardListIcon,
  ImageIcon,
  ShieldCheckIcon,
  StarIcon,
  UsersIcon,
  WalletIcon,
} from 'lucide-react'
import { formatBriefCurrency } from '@/lib/schema/brief'
import type { AdminOverviewMetrics } from '@/lib/schema/admin'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export interface AdminOverviewSectionProps {
  overview: AdminOverviewMetrics
}

/** Displays platform-wide KPI cards for users, orders, append-only escrow balances, and content ratings. */
export function AdminOverviewSection({ overview }: AdminOverviewSectionProps) {
  return (
    <section
      aria-label="Ringkasan platform"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardDescription>Total Pengguna</CardDescription>
            <UsersIcon className="size-4 text-muted-foreground" />
          </div>
          <CardTitle>
            <span className="text-2xl tabular-nums">{overview.totalUsers}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Client {overview.clientCount} · Desainer {overview.designerCount} ·
            Admin {overview.adminCount}
            {overview.unassignedCount > 0
              ? ` · Belum pilih peran ${overview.unassignedCount}`
              : ''}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardDescription>Pesanan Platform</CardDescription>
            <ClipboardListIcon className="size-4 text-muted-foreground" />
          </div>
          <CardTitle>
            <span className="text-2xl tabular-nums">
              {overview.totalOrders}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Berjalan {overview.activeOrdersCount} · Selesai{' '}
            {overview.completedOrdersCount} · Ditutup{' '}
            {overview.closedOrdersCount}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardDescription>Dana Escrow Masuk</CardDescription>
            <WalletIcon className="size-4 text-muted-foreground" />
          </div>
          <CardTitle>
            <span className="text-2xl tabular-nums">
              {formatBriefCurrency(overview.totalEscrowReceived)}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-0.5 text-xs text-muted-foreground tabular-nums">
            <span>
              Ditahan: {formatBriefCurrency(overview.inEscrowBalance)} ·
              Dilepas: {formatBriefCurrency(overview.totalEscrowReleased)}
            </span>
            {overview.paidRevisionAddonsCount > 0 && (
              <span>
                Revisi berbayar: {overview.paidRevisionAddonsCount}x (
                {formatBriefCurrency(overview.paidRevisionAddonsTotal)})
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardDescription>Konten &amp; Kualitas</CardDescription>
            <ShieldCheckIcon className="size-4 text-muted-foreground" />
          </div>
          <CardTitle>
            <span className="inline-flex items-center gap-2 text-2xl tabular-nums">
              <StarIcon className="size-5 text-terracotta" />
              {overview.averageRating !== null
                ? `${overview.averageRating.toFixed(1)} / 5`
                : 'Belum ada'}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ImageIcon className="size-3.5 shrink-0" />
            <span>
              {overview.totalPortfolioItems} karya · {overview.totalReviews}{' '}
              ulasan
            </span>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
