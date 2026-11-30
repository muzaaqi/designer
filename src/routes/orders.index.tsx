import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getOrdersHubFn } from '@/server/functions/orders'
import { OrdersErrorBoundary } from '@/components/orders/orders-error-boundary'
import { OrdersHubView } from '@/components/orders/orders-hub-view'
import { OrdersSkeleton } from '@/components/orders/orders-skeleton'

export const Route = createFileRoute('/orders/')({
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({
      location,
      allowedRoles: ['client', 'designer'],
    }),
  loader: async () => getOrdersHubFn(),
  component: OrdersHubPage,
  pendingComponent: OrdersSkeleton,
  errorComponent: OrdersErrorBoundary,
  head: () => ({
    meta: [{ title: 'Pesanan — Ruang Desain' }],
  }),
})

function OrdersHubPage() {
  const { user } = Route.useRouteContext()
  const data = Route.useLoaderData()

  return <OrdersHubView viewer={user} data={data} />
}
