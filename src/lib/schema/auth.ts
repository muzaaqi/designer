import { z } from 'zod'
import { userRoleSchema } from '@/lib/schema/domain'
import type { UserRole } from '@/lib/schema/domain'

export type { UserRole }

/** Authenticated user payload shared across SSR loaders, guards, and client shell. */
export const sessionUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.string().email(),
  image: z.string().nullable(),
  role: userRoleSchema.nullable(),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/** Role choice submitted from `/onboarding`. */
export const onboardingRoleSchema = z.object({
  role: userRoleSchema,
})

/** Full onboarding POST request including optional sanitized return path. */
export const onboardingRequestSchema = z.object({
  role: userRoleSchema,
  redirectTo: z.string().nullable().optional(),
})
export type OnboardingRequest = z.infer<typeof onboardingRequestSchema>

/** Result returned after completing role onboarding. */
export const onboardingResultSchema = z.object({
  user: sessionUserSchema,
  redirectTo: z.string().min(1),
})
export type OnboardingResult = z.infer<typeof onboardingResultSchema>

export type AppNavIconKey = 'home' | 'search' | 'orders' | 'user'

export interface AppNavItem {
  key: string
  label: string
  href: string
  iconKey: AppNavIconKey
}

/** Client topbar & mobile bottom navigation items (strict 1-word labels). */
export const APP_NAV_ITEMS_CLIENT: readonly AppNavItem[] = [
  { key: 'home', label: 'Beranda', href: '/', iconKey: 'home' },
  { key: 'explore', label: 'Cari', href: '/explore', iconKey: 'search' },
  { key: 'orders', label: 'Pesanan', href: '/orders', iconKey: 'orders' },
  { key: 'profile', label: 'Profil', href: '/profile', iconKey: 'user' },
]

/** Designer topbar & mobile bottom navigation items (excludes `Cari` and `Favorit`). */
export const APP_NAV_ITEMS_DESIGNER: readonly AppNavItem[] = [
  { key: 'home', label: 'Beranda', href: '/', iconKey: 'home' },
  { key: 'orders', label: 'Pesanan', href: '/orders', iconKey: 'orders' },
  { key: 'profile', label: 'Profil', href: '/profile', iconKey: 'user' },
]

function normalizePathname(pathname: string): string {
  const pathOnly = pathname.split(/[?#]/, 1)[0] ?? '/'
  if (!pathOnly || pathOnly === '/') {
    return '/'
  }
  const trimmed = pathOnly.replace(/\/+$/, '')
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/** Returns role-filtered navigation items for the app topbar and mobile bottom navigation. */
export function getAppNavItems(role: UserRole | null): readonly AppNavItem[] {
  if (role === 'client') {
    return APP_NAV_ITEMS_CLIENT
  }
  if (role === 'designer') {
    return APP_NAV_ITEMS_DESIGNER
  }
  return []
}

/** Resolves which top-level navigation item is active for a given pathname and role. */
export function resolveActiveNavHref(
  pathname: string,
  role: UserRole | null,
): string {
  const items = getAppNavItems(role)
  if (items.length === 0) {
    return '/'
  }

  const normalized = normalizePathname(pathname)
  const matched = items.find(
    (item) =>
      item.href !== '/' &&
      (normalized === item.href || normalized.startsWith(`${item.href}/`)),
  )

  return matched ? matched.href : '/'
}

/**
 * Enforces `BottomNavigation` placement rules: shown on `/` (authenticated), `/explore` (Client),
 * `/orders`, and `/profile`; omitted for guests and on `/onboarding` and all focus/detail sub-routes.
 */
export function shouldShowBottomNavigation(
  pathname: string,
  role: UserRole | null,
): boolean {
  if (!role) {
    return false
  }

  const normalized = normalizePathname(pathname)
  if (normalized === '/' || normalized === '/orders' || normalized === '/profile') {
    return true
  }
  if (normalized === '/explore') {
    return role === 'client'
  }
  return false
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) {
      return true
    }
  }
  return false
}

/** Rejects open redirects, protocol-relative URLs, dot-segment traversals, backslashes, API paths, and `/onboarding` loops. */
export function sanitizeRedirectPath(
  redirectTo?: string | null,
): string | null {
  if (!redirectTo) {
    return null
  }

  const trimmed = redirectTo.trim()
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    hasControlCharacters(trimmed)
  ) {
    return null
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed, 'http://local.invalid')
  } catch {
    return null
  }

  if (parsed.origin !== 'http://local.invalid') {
    return null
  }

  let decodedPath: string
  try {
    decodedPath = decodeURIComponent(parsed.pathname)
  } catch {
    return null
  }

  if (
    parsed.pathname.startsWith('//') ||
    decodedPath.startsWith('//') ||
    decodedPath.includes('\\') ||
    hasControlCharacters(decodedPath) ||
    /\/\.{1,2}(\/|$)/.test(decodedPath)
  ) {
    return null
  }

  const canonicalPath = normalizePathname(parsed.pathname)
  const lowerPath = canonicalPath.toLowerCase()
  if (
    lowerPath === '/onboarding' ||
    lowerPath.startsWith('/onboarding/') ||
    lowerPath === '/api' ||
    lowerPath.startsWith('/api/')
  ) {
    return null
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

/** Computes the safe post-authentication or post-onboarding redirect destination by role. */
export function resolvePostAuthRedirect(
  role: UserRole | null,
  redirectTo?: string | null,
): string {
  const safePath = sanitizeRedirectPath(redirectTo)
  const effectivePath =
    safePath && normalizePathname(safePath) !== '/' ? safePath : null

  if (!role) {
    return effectivePath
      ? `/onboarding?redirect=${encodeURIComponent(effectivePath)}`
      : '/onboarding'
  }

  if (role === 'designer') {
    if (effectivePath) {
      const normalized = normalizePathname(effectivePath).toLowerCase()
      if (
        normalized === '/orders' ||
        normalized.startsWith('/orders/') ||
        normalized === '/profile' ||
        normalized.startsWith('/profile/')
      ) {
        return effectivePath
      }
    }
    return '/profile'
  }

  return effectivePath ?? '/explore'
}

/** Parses optional role pre-selection hint (`?intent=designer`) into a valid `UserRole` or `null`. */
export function resolveOnboardingIntent(
  intentParam?: string | null,
): UserRole | null {
  if (!intentParam) {
    return null
  }
  const parsed = userRoleSchema.safeParse(intentParam)
  return parsed.success ? parsed.data : null
}
