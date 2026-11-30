import { createFileRoute } from '@tanstack/react-router'
import { redirectIfUnonboardedBeforeLoad } from '@/lib/auth-guards'
import { getPublicDesignerProfileFn } from '@/server/functions/profile'
import {
  PublicDesignerErrorBoundary,
  PublicDesignerProfileView,
  PublicDesignerSkeleton,
} from '@/components/profile/public-designer-profile-view'

export const Route = createFileRoute('/designers/$designerId')({
  beforeLoad: async ({ location }) => redirectIfUnonboardedBeforeLoad({ location }),
  loader: async ({ params }) =>
    getPublicDesignerProfileFn({
      data: { designerId: params.designerId },
    }),
  component: PublicDesignerPage,
  pendingComponent: PublicDesignerSkeleton,
  errorComponent: PublicDesignerErrorBoundary,
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `${loaderData.profile.name} — Profil Desainer Ruang Desain`
          : 'Profil Desainer — Ruang Desain',
      },
    ],
  }),
})

function PublicDesignerPage() {
  const { user } = Route.useRouteContext()
  const { designerId } = Route.useParams()
  const data = Route.useLoaderData()

  return (
    <PublicDesignerProfileView
      designerId={designerId}
      viewer={user}
      data={data}
    />
  )
}
