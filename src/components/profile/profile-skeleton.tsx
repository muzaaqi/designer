import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Pending skeleton mirroring the `max-w-4xl` `/profile` workspace layout. */
export function ProfileSkeleton() {
  return (
    <AppShell user={null} pathname="/profile" maxWidth="focused">
      <div
        aria-busy="true"
        aria-label="Sedang memuat halaman profil"
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-2 border-b border-border pb-6">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-64 max-w-full" />
        </div>

        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Skeleton className="h-60 w-full" />
          <Skeleton className="h-60 w-full" />
        </div>
      </div>
    </AppShell>
  )
}
