import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getBriefBuilderInitFn } from '@/server/functions/brief'
import { BriefBuilderView } from '@/components/brief/brief-builder-view'
import { BriefErrorBoundary } from '@/components/brief/brief-error-boundary'
import { BriefSkeleton } from '@/components/brief/brief-skeleton'

export const Route = createFileRoute('/apply/$designerId')({
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({ location, allowedRoles: ['client'] }),
  loader: async ({ params }) =>
    getBriefBuilderInitFn({
      data: { designerId: params.designerId },
    }),
  component: ApplyBriefPage,
  pendingComponent: BriefSkeleton,
  errorComponent: BriefErrorBoundary,
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.designer
          ? `Ajukan Brief ke ${loaderData.designer.name} — Ruang Desain`
          : 'Ajukan Brief Desain — Ruang Desain',
      },
    ],
  }),
})

function ApplyBriefPage() {
  const { user } = Route.useRouteContext()
  const { designerId } = Route.useParams()
  const data = Route.useLoaderData()

  return (
    <BriefBuilderView designerId={designerId} viewer={user} data={data} />
  )
}
