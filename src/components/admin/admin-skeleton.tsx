import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Route pending skeleton inside `max-w-7xl` layout for `/admin`. */
export function AdminSkeleton() {
  return (
    <AppShell user={null} pathname="/admin" maxWidth="wide">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2 border-b border-border pb-6">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-80" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>

        <Skeleton className="h-10 w-80 rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </AppShell>
  )
}
