import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getAdminDashboardDataFn } from '@/server/functions/admin'
import { AdminDashboardView } from '@/components/admin/admin-dashboard-view'
import { AdminErrorBoundary } from '@/components/admin/admin-error-boundary'
import { AdminSkeleton } from '@/components/admin/admin-skeleton'

export const Route = createFileRoute('/admin')({
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({ location, allowedRoles: ['admin'] }),
  loader: async () => getAdminDashboardDataFn(),
  component: AdminPage,
  pendingComponent: AdminSkeleton,
  errorComponent: AdminErrorBoundary,
  head: () => ({
    meta: [
      {
        title: 'Panel Admin — Ruang Desain',
      },
    ],
  }),
})

function AdminPage() {
  const { user } = Route.useRouteContext()
  const data = Route.useLoaderData()

  return <AdminDashboardView viewer={user} data={data} />
}
