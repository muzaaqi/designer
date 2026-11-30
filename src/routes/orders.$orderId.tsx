import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getOrderDetailFn } from '@/server/functions/orders'
import { OrderDetailErrorBoundary } from '@/components/orders/order-detail-error-boundary'
import { OrderDetailSkeleton } from '@/components/orders/order-detail-skeleton'
import { OrderDetailView } from '@/components/orders/order-detail-view'

export const Route = createFileRoute('/orders/$orderId')({
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({
      location,
      allowedRoles: ['client', 'designer'],
    }),
  loader: async ({ params }) =>
    getOrderDetailFn({
      data: { orderId: params.orderId },
    }),
  component: OrderDetailPage,
  pendingComponent: OrderDetailSkeleton,
  errorComponent: OrderDetailErrorBoundary,
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `Detail Pesanan (${loaderData.order.clientName} · ${loaderData.order.designerName}) — Ruang Desain`
          : 'Detail Pesanan — Ruang Desain',
      },
    ],
  }),
})

function OrderDetailPage() {
  const { user } = Route.useRouteContext()
  const { orderId } = Route.useParams()
  const data = Route.useLoaderData()

  return <OrderDetailView orderId={orderId} viewer={user} data={data} />
}
