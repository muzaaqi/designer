import { createFileRoute } from '@tanstack/react-router'
import { redirectIfUnonboardedBeforeLoad } from '@/lib/auth-guards'
import { exploreSearchSchema } from '@/lib/schema/explore'
import type { ExploreSearchParams } from '@/lib/schema/explore'
import { getExplorePageDataFn } from '@/server/functions/explore'
import { ExploreErrorBoundary } from '@/components/explore/explore-error-boundary'
import { ExploreSkeleton } from '@/components/explore/explore-skeleton'
import { ExploreView } from '@/components/explore/explore-view'

export const Route = createFileRoute('/explore')({
  validateSearch: (
    search: Record<string, unknown>,
  ): Partial<ExploreSearchParams> => exploreSearchSchema.parse(search),
  beforeLoad: async ({ location }) =>
    redirectIfUnonboardedBeforeLoad({ location }),
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ deps }) => getExplorePageDataFn({ data: deps.search }),
  component: ExplorePage,
  pendingComponent: ExploreSkeleton,
  errorComponent: ExploreErrorBoundary,
  head: () => ({
    meta: [{ title: 'Cari Desainer & Inspirasi — Ruang Desain' }],
  }),
})

function ExplorePage() {
  const { user } = Route.useRouteContext()
  const data = Route.useLoaderData()
  const navigate = Route.useNavigate()

  return (
    <ExploreView
      viewer={user}
      data={data}
      onUpdateSearch={(next) => {
        void navigate({ search: next })
      }}
    />
  )
}
