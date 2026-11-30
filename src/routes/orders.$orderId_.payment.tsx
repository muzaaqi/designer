import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getOrderPaymentSummaryFn } from '@/server/functions/payments'
import { OrderPaymentErrorBoundary } from '@/components/orders/order-payment-error-boundary'
import { OrderPaymentSkeleton } from '@/components/orders/order-payment-skeleton'
import { OrderPaymentView } from '@/components/orders/order-payment-view'

export const Route = createFileRoute('/orders/$orderId_/payment')({
  validateSearch: (search: Record<string, unknown>) => ({
    from: typeof search.from === 'string' ? search.from : undefined,
  }),
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({
      location,
      allowedRoles: ['client'],
    }),
  loaderDeps: ({ search }) => ({ from: search.from }),
  loader: async ({ params, deps }) =>
    getOrderPaymentSummaryFn({
      data: {
        orderId: params.orderId,
        reconcile: deps.from === 'doku',
      },
    }),
  component: OrderPaymentPage,
  pendingComponent: OrderPaymentSkeleton,
  errorComponent: OrderPaymentErrorBoundary,
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `Pembayaran (${loaderData.designerName}) — Ruang Desain`
          : 'Pembayaran Pesanan — Ruang Desain',
      },
    ],
  }),
})

function OrderPaymentPage() {
  const { user } = Route.useRouteContext()
  const { orderId } = Route.useParams()
  const { from } = Route.useSearch()
  const summary = Route.useLoaderData()

  return (
    <OrderPaymentView
      orderId={orderId}
      viewer={user}
      initialSummary={summary}
      returnedFromDoku={from === 'doku'}
    />
  )
}
