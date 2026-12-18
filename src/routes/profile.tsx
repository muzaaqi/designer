import { createFileRoute } from '@tanstack/react-router'
import { requireAuthBeforeLoad } from '@/lib/auth-guards'
import { getMyProfileFn } from '@/server/functions/profile'
import { ClientProfileView } from '@/components/profile/client-profile-view'
import { DesignerProfileView } from '@/components/profile/designer-profile-view'
import { ProfileErrorBoundary } from '@/components/profile/profile-error-boundary'
import { ProfileSkeleton } from '@/components/profile/profile-skeleton'

export const Route = createFileRoute('/profile')({
  beforeLoad: async ({ location }) =>
    requireAuthBeforeLoad({ location, allowedRoles: ['client', 'designer'] }),
  loader: async () => getMyProfileFn(),
  component: ProfilePage,
  pendingComponent: ProfileSkeleton,
  errorComponent: ProfileErrorBoundary,
  head: () => ({
    meta: [
      {
        title: 'Profil — Ruang Desain',
      },
    ],
  }),
})

function ProfilePage() {
  const data = Route.useLoaderData()

  if (data.role === 'designer') {
    return <DesignerProfileView data={data} />
  }

  return <ClientProfileView data={data} />
}
