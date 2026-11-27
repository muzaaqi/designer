import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import {
  resolveOnboardingIntent,
  resolvePostAuthRedirect,
} from '@/lib/schema/auth'
import { getSessionUserFn } from '@/server/functions/auth'
import { AppShell } from '@/components/layout/app-shell'
import { OnboardingErrorBoundary } from '@/components/onboarding/onboarding-error-boundary'
import { OnboardingSkeleton } from '@/components/onboarding/onboarding-skeleton'
import { RoleOnboardingView } from '@/components/onboarding/role-onboarding-view'

const onboardingSearchSchema = z.object({
  intent: z.string().optional(),
  redirect: z.string().optional(),
})

export const Route = createFileRoute('/onboarding')({
  validateSearch: (search: Record<string, unknown>) =>
    onboardingSearchSchema.parse(search),
  beforeLoad: async ({ search }) => {
    const user = await getSessionUserFn()

    if (!user) {
      throw redirect({ href: '/' })
    }

    if (user.role !== null) {
      throw redirect({
        href: resolvePostAuthRedirect(user.role, search.redirect),
      })
    }

    return { user }
  },
  component: OnboardingPage,
  pendingComponent: OnboardingSkeleton,
  errorComponent: OnboardingErrorBoundary,
  head: () => ({
    meta: [
      {
        title: 'Pilih Peran Akun — Ruang Desain',
      },
    ],
  }),
})

function OnboardingPage() {
  const { user } = Route.useRouteContext()
  const search = Route.useSearch()

  return (
    <AppShell user={user} pathname="/onboarding" maxWidth="focused">
      <RoleOnboardingView
        user={user}
        initialIntent={resolveOnboardingIntent(search.intent)}
        redirectTo={search.redirect}
      />
    </AppShell>
  )
}
