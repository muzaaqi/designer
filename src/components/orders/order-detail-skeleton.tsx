import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Pending skeleton mirroring `/orders/$orderId` focused layout (`max-w-4xl`, no bottom nav). */
export function OrderDetailSkeleton() {
  return (
    <AppShell user={null} pathname="/orders/loading" maxWidth="focused">
      <div
        aria-busy="true"
        aria-label="Sedang memuat detail pesanan"
        className="flex flex-col gap-6"
      >
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </AppShell>
  )
}
