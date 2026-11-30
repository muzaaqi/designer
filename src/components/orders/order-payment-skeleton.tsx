import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Pending skeleton mirroring `/orders/$orderId/payment` focused layout (`max-w-4xl`, no bottom nav). */
export function OrderPaymentSkeleton() {
  return (
    <AppShell
      user={null}
      pathname="/orders/payment-loading"
      maxWidth="focused"
    >
      <div
        aria-busy="true"
        aria-label="Sedang memuat ringkasan pembayaran"
        className="flex flex-col gap-6"
      >
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    </AppShell>
  )
}
