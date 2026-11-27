import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'

/** Pending skeleton mirroring the `max-w-4xl` `/onboarding` two-card role picker. */
export function OnboardingSkeleton() {
  return (
    <AppShell user={null} pathname="/onboarding" maxWidth="focused">
      <div
        aria-busy="true"
        aria-label="Sedang memuat halaman pemilihan peran"
        className="flex flex-col gap-8"
      >
        <div className="flex flex-col gap-3 border-b border-border pb-6">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-5 w-full max-w-2xl" />
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-4 w-80 max-w-full" />
          <Skeleton className="h-10 w-56" />
        </div>
      </div>
    </AppShell>
  )
}
