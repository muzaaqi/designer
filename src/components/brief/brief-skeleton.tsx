import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Pending skeleton matching the `max-w-4xl` `/apply/$designerId` Spatial Brief Builder layout. */
export function BriefSkeleton() {
  return (
    <AppShell user={null} pathname="/apply/loading" maxWidth="focused">
      <div
        aria-busy="true"
        aria-label="Sedang memuat formulir brief ruangan"
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    </AppShell>
  )
}
