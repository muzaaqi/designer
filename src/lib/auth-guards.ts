import { redirect } from '@tanstack/react-router'
import { resolvePostAuthRedirect } from '@/lib/schema/auth'
import type { SessionUser, UserRole } from '@/lib/schema/auth'
import { getSessionUserFn } from '@/server/functions/auth'

export interface RequireAuthBeforeLoadOptions {
  location: { href: string }
  allowedRoles?: readonly UserRole[]
}

/**
 * Route `beforeLoad` guard ensuring user is signed in, has completed onboarding,
 * and matches optional role restrictions before loading protected screens.
 */
export async function requireAuthBeforeLoad({
  location,
  allowedRoles,
}: RequireAuthBeforeLoadOptions): Promise<{ user: SessionUser }> {
  const user = await getSessionUserFn()

  if (!user) {
    throw redirect({ href: '/' })
  }

  if (!user.role) {
    throw redirect({ href: resolvePostAuthRedirect(null, location.href) })
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw redirect({ href: resolvePostAuthRedirect(user.role) })
  }

  return { user }
}

/**
 * Route `beforeLoad` guard for landing (`/`): keeps guests and onboarded users on `/`,
 * while redirecting authenticated accounts missing a role straight to `/onboarding`.
 */
export async function redirectIfUnonboardedBeforeLoad({
  location,
}: {
  location: { href: string; pathname?: string }
}): Promise<{ user: SessionUser | null }> {
  const user = await getSessionUserFn()
  const returnTarget =
    location.pathname === '/' || location.href === '/'
      ? undefined
      : location.href

  if (user && !user.role) {
    throw redirect({ href: resolvePostAuthRedirect(null, returnTarget) })
  }

  return { user }
}
