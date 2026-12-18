import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { RefreshCwIcon, ShieldIcon } from 'lucide-react'
import type { AdminDashboardData } from '@/lib/schema/admin'
import type { SessionUser } from '@/lib/schema/auth'
import { AppShell } from '@/components/layout/app-shell'
import { AdminModerationPanel } from '@/components/admin/admin-moderation-panel'
import { AdminOrdersFinancePanel } from '@/components/admin/admin-orders-finance-panel'
import { AdminOverviewSection } from '@/components/admin/admin-overview-section'
import { AdminUsersPanel } from '@/components/admin/admin-users-panel'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export interface AdminDashboardViewProps {
  viewer: SessionUser
  data: AdminDashboardData
}

/** Main `/admin` console (`max-w-7xl`) combining platform KPIs, user management, escrow monitoring, and moderation. */
export function AdminDashboardView({ viewer, data }: AdminDashboardViewProps) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<'users' | 'finance' | 'moderation'>(
    'users',
  )
  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = async () => {
    if (isRefreshing) return
    setIsRefreshing(true)
    try {
      await router.invalidate()
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <AppShell user={viewer} pathname="/admin" maxWidth="wide">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-widest text-terracotta uppercase">
              <ShieldIcon className="size-3.5" />
              Panel Admin
            </span>
            <h1 className="font-serif-editorial text-3xl font-normal tracking-tight text-foreground sm:text-4xl">
              Kontrol Platform Ruang Desain
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Ringkasan operasional marketplace, manajemen peran akun,
              monitoring pesanan &amp; escrow DOKU, serta moderasi ulasan dan
              karya portofolio.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshing}
            onClick={() => {
              void handleRefresh()
            }}
          >
            <RefreshCwIcon
              data-icon="inline-start"
              className={isRefreshing ? 'animate-spin' : undefined}
            />
            Muat Ulang Data
          </Button>
        </div>

        <AdminOverviewSection overview={data.overview} />

        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            if (
              value === 'users' ||
              value === 'finance' ||
              value === 'moderation'
            ) {
              setActiveTab(value)
            }
          }}
        >
          <TabsList>
            <TabsTrigger value="users">
              Pengguna ({data.users.length})
            </TabsTrigger>
            <TabsTrigger value="finance">
              Pesanan &amp; Escrow ({data.orders.length})
            </TabsTrigger>
            <TabsTrigger value="moderation">
              Moderasi ({data.reviews.length + data.portfolioItems.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="users">
            <div className="pt-4">
              <AdminUsersPanel
                viewerUserId={viewer.id}
                users={data.users}
                onMutated={handleRefresh}
              />
            </div>
          </TabsContent>

          <TabsContent value="finance">
            <div className="pt-4">
              <AdminOrdersFinancePanel
                orders={data.orders}
                payments={data.payments}
              />
            </div>
          </TabsContent>

          <TabsContent value="moderation">
            <div className="pt-4">
              <AdminModerationPanel
                reviews={data.reviews}
                portfolioItems={data.portfolioItems}
                onMutated={handleRefresh}
              />
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  )
}
