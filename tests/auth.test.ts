import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  AppBottomNavigation,
  AppShell,
} from '@/components/layout/app-shell'
import { AppNavbar } from '@/components/layout/app-navbar'
import { OnboardingErrorBoundary } from '@/components/onboarding/onboarding-error-boundary'
import { OnboardingSkeleton } from '@/components/onboarding/onboarding-skeleton'
import {
  RoleOnboardingView,
  submitOnboardingChoice,
} from '@/components/onboarding/role-onboarding-view'
import { resolveHeaderUser } from '@/integrations/better-auth/header-user'
import {
  APP_NAV_ITEMS_ADMIN,
  APP_NAV_ITEMS_CLIENT,
  APP_NAV_ITEMS_DESIGNER,
  getAppNavItems,
  onboardingRequestSchema,
  resolveActiveNavHref,
  resolveOnboardingIntent,
  resolvePostAuthRedirect,
  sanitizeRedirectPath,
  sessionUserSchema,
  shouldShowBottomNavigation,
} from '@/lib/schema/auth'
import { ONBOARDING_ROLES, USER_ROLES } from '@/lib/schema/domain'
import { promoteUserToAdminByEmailLogic } from '@/server/db/promote-admin'
import {
  AuthError,
  completeOnboardingLogic,
  getSessionUserLogic,
  requireAuthenticatedUserLogic,
} from '@/server/services/auth-guard'

describe('Task 1: Isomorphic Auth, Redirect & Navigation Contracts', () => {
  it('validates SessionUser and onboarding payload roles strictly', () => {
    expect(
      sessionUserSchema.safeParse({
        id: 'usr-1',
        name: 'Alya',
        email: 'alya@example.com',
        image: null,
        role: null,
      }).success,
    ).toBe(true)

    expect(
      onboardingRequestSchema.safeParse({
        role: 'designer',
        redirectTo: '/orders',
      }).success,
    ).toBe(true)
    expect(onboardingRequestSchema.safeParse({ role: 'admin' }).success).toBe(
      false,
    )
  })

  it('rejects unsafe external, protocol-relative, backslash, API, and onboarding redirects', () => {
    expect(sanitizeRedirectPath('https://evil.com/phish')).toBeNull()
    expect(sanitizeRedirectPath('//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/\\evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/onboarding')).toBeNull()
    expect(sanitizeRedirectPath('/onboarding?intent=designer')).toBeNull()
    expect(sanitizeRedirectPath('/api/auth/callback/google')).toBeNull()
    expect(sanitizeRedirectPath('/orders/ord-1?tab=chat')).toBe(
      '/orders/ord-1?tab=chat',
    )
  })

  it('computes role-aware post-auth redirects', () => {
    expect(resolvePostAuthRedirect(null)).toBe('/onboarding')
    expect(resolvePostAuthRedirect(null, '/orders')).toBe(
      '/onboarding?redirect=%2Forders',
    )
    expect(resolvePostAuthRedirect(null, 'https://evil.com')).toBe(
      '/onboarding',
    )
    expect(resolvePostAuthRedirect('designer')).toBe('/profile')
    expect(resolvePostAuthRedirect('designer', '/explore')).toBe('/profile')
    expect(resolvePostAuthRedirect('designer', '/orders/ord-1')).toBe(
      '/orders/ord-1',
    )
    expect(resolvePostAuthRedirect('client')).toBe('/explore')
    expect(resolvePostAuthRedirect('client', '/orders')).toBe('/orders')
  })

  it('exposes exact 1-word role navigation labels without Cari for Designer or Favorit globally', () => {
    expect(APP_NAV_ITEMS_CLIENT.map((item) => item.label)).toEqual([
      'Beranda',
      'Cari',
      'Pesanan',
      'Profil',
    ])
    expect(APP_NAV_ITEMS_DESIGNER.map((item) => item.label)).toEqual([
      'Beranda',
      'Pesanan',
      'Profil',
    ])
    expect(getAppNavItems('designer').map((item) => item.href)).not.toContain(
      '/explore',
    )
    expect(getAppNavItems('client').map((item) => item.label)).not.toContain(
      'Favorit',
    )
    expect(getAppNavItems(null)).toEqual([])
    expect(resolveOnboardingIntent('designer')).toBe('designer')
    expect(resolveOnboardingIntent('invalid')).toBeNull()
  })

  it('shows BottomNavigation on authenticated top-level pages including / and omits it for guests and focus routes', () => {
    expect(shouldShowBottomNavigation('/', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/', 'designer')).toBe(true)
    expect(shouldShowBottomNavigation('/', null)).toBe(false)
    expect(shouldShowBottomNavigation('/explore', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/orders/', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/profile', 'designer')).toBe(true)
    expect(shouldShowBottomNavigation('/explore', 'designer')).toBe(false)
    expect(shouldShowBottomNavigation('/explore', null)).toBe(false)
    expect(shouldShowBottomNavigation('/onboarding', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/designers/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/apply/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1/payment', 'client')).toBe(
      false,
    )
    expect(resolveActiveNavHref('/', 'client')).toBe('/')
    expect(resolveActiveNavHref('/', 'designer')).toBe('/')
    expect(resolveActiveNavHref('/orders/ord-1', 'designer')).toBe('/orders')
  })
})

describe('Task 2: Session Guards, Presence & Onboarding Logic', () => {
  it('returns null cleanly when database is unconfigured or session is empty', async () => {
    let sessionQueried = false
    const result = await getSessionUserLogic(new Headers(), {
      isDbConfigured: () => false,
      readAuthSession: async () => {
        sessionQueried = true
        return { userId: 'usr-1' }
      },
      findUserById: async () => null,
      touchDesignerPresence: async () => {},
    })

    expect(result).toBeNull()
    expect(sessionQueried).toBe(false)

    const anonymous = await getSessionUserLogic(new Headers(), {
      isDbConfigured: () => true,
      readAuthSession: async () => null,
      findUserById: async () => null,
      touchDesignerPresence: async () => {},
    })
    expect(anonymous).toBeNull()
  })

  it('updates designer lastSeenAt only for designers and fails closed on unknown DB roles', async () => {
    const touchedIds: string[] = []
    const now = new Date('2026-11-27T11:00:00.000Z')

    const designer = await getSessionUserLogic(new Headers(), {
      isDbConfigured: () => true,
      readAuthSession: async () => ({ userId: 'des-1' }),
      findUserById: async () => ({
        id: 'des-1',
        name: 'Raka Studio',
        email: 'raka@example.com',
        image: null,
        role: 'designer',
      }),
      touchDesignerPresence: async (userId) => {
        touchedIds.push(userId)
      },
      now: () => now,
    })

    expect(designer?.role).toBe('designer')
    expect(touchedIds).toEqual(['des-1'])

    const client = await getSessionUserLogic(new Headers(), {
      isDbConfigured: () => true,
      readAuthSession: async () => ({ userId: 'cli-1' }),
      findUserById: async () => ({
        id: 'cli-1',
        name: 'Dina',
        email: 'dina@example.com',
        image: null,
        role: 'client',
      }),
      touchDesignerPresence: async (userId) => {
        touchedIds.push(userId)
      },
      now: () => now,
    })

    expect(client?.role).toBe('client')
    expect(touchedIds).toEqual(['des-1'])

    const unknownRoleUser = await getSessionUserLogic(new Headers(), {
      isDbConfigured: () => true,
      readAuthSession: async () => ({ userId: 'usr-x' }),
      findUserById: async () => ({
        id: 'usr-x',
        name: 'Tamper',
        email: 'tamper@example.com',
        image: null,
        role: 'superadmin',
      }),
      touchDesignerPresence: async (userId) => {
        touchedIds.push(userId)
      },
    })

    expect(unknownRoleUser?.role).toBeNull()
    expect(touchedIds).toEqual(['des-1'])
  })

  it('enforces authentication, onboarding status, and allowedRoles on requireAuthenticatedUserLogic', () => {
    expect(() => requireAuthenticatedUserLogic(null)).toThrow(AuthError)
    try {
      requireAuthenticatedUserLogic(null)
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError)
      expect((err as AuthError).code).toBe('UNAUTHORIZED')
      expect((err as AuthError).statusCode).toBe(401)
    }

    const unonboarded = {
      id: 'usr-1',
      name: 'Nadia',
      email: 'nadia@example.com',
      image: null,
      role: null,
    }
    expect(() => requireAuthenticatedUserLogic(unonboarded)).toThrow(AuthError)
    expect(
      requireAuthenticatedUserLogic(unonboarded, { requireOnboarded: false }),
    ).toEqual(unonboarded)

    const clientUser = { ...unonboarded, role: 'client' as const }
    expect(() =>
      requireAuthenticatedUserLogic(clientUser, { allowedRoles: ['designer'] }),
    ).toThrow(AuthError)
    expect(
      requireAuthenticatedUserLogic(clientUser, {
        allowedRoles: ['client', 'designer'],
      }),
    ).toEqual(clientUser)
  })

  it('assigns role atomically once, seeds designer profile with lastSeenAt, and rejects duplicate role changes', async () => {
    const createdProfiles: Array<{ userId: string; seenAt: Date }> = []
    const now = new Date('2026-11-27T11:30:00.000Z')

    const designerResult = await completeOnboardingLogic(
      { userId: 'des-2', role: 'designer', redirectTo: '/explore' },
      {
        now: () => now,
        findUserById: async () => ({
          id: 'des-2',
          name: 'Sora Interior',
          email: 'sora@example.com',
          image: null,
          role: null,
        }),
        claimRoleOnce: async (userId, role) => ({
          id: userId,
          name: 'Sora Interior',
          email: 'sora@example.com',
          image: null,
          role,
        }),
        ensureDesignerProfile: async (userId, seenAt) => {
          createdProfiles.push({ userId, seenAt })
        },
      },
    )

    expect(designerResult.user.role).toBe('designer')
    expect(designerResult.redirectTo).toBe('/profile')
    expect(createdProfiles).toEqual([{ userId: 'des-2', seenAt: now }])

    const clientResult = await completeOnboardingLogic(
      { userId: 'cli-2', role: 'client', redirectTo: '/orders' },
      {
        now: () => now,
        findUserById: async () => ({
          id: 'cli-2',
          name: 'Bima',
          email: 'bima@example.com',
          image: null,
          role: null,
        }),
        claimRoleOnce: async (userId, role) => ({
          id: userId,
          name: 'Bima',
          email: 'bima@example.com',
          image: null,
          role,
        }),
        ensureDesignerProfile: async () => {
          throw new Error('Must not create designer profile for client')
        },
      },
    )
    expect(clientResult.redirectTo).toBe('/orders')

    await expect(
      completeOnboardingLogic(
        { userId: 'cli-2', role: 'designer' },
        {
          findUserById: async () => ({
            id: 'cli-2',
            name: 'Bima',
            email: 'bima@example.com',
            image: null,
            role: 'client',
          }),
          claimRoleOnce: async () => null,
          ensureDesignerProfile: async () => {},
        },
      ),
    ).rejects.toThrow(AuthError)

    // Race condition simulation: initial read saw null, atomic conditional UPDATE returns null
    let raceError: unknown = null
    try {
      await completeOnboardingLogic(
        { userId: 'cli-3', role: 'designer' },
        {
          findUserById: async () => ({
            id: 'cli-3',
            name: 'Concurrent',
            email: 'race@example.com',
            image: null,
            role: null,
          }),
          claimRoleOnce: async () => null,
          ensureDesignerProfile: async () => {
            throw new Error('Must not create profile when role claim failed')
          },
        },
      )
    } catch (err) {
      raceError = err
    }
    expect(raceError).toBeInstanceOf(AuthError)
    expect((raceError as AuthError).code).toBe('ROLE_ALREADY_SET')
    expect((raceError as AuthError).statusCode).toBe(409)
  })

  it('keeps server-only modules out of src/server/functions/auth.ts and src/lib/auth-client.ts', async () => {
    const fnSource = readFileSync(
      join(process.cwd(), 'src/server/functions/auth.ts'),
      'utf8',
    )
    expect(fnSource).not.toContain('@/server/db')
    expect(fnSource).not.toContain('@/server/env')
    expect(fnSource).not.toContain("from '@/server/auth")
    expect(fnSource).not.toContain('drizzle-orm')

    const clientSource = readFileSync(
      join(process.cwd(), 'src/lib/auth-client.ts'),
      'utf8',
    )
    expect(clientSource).not.toContain('@/server/auth')
    expect(clientSource).not.toContain('@/server/db')

    const fnModule = await import('@/server/functions/auth')
    expect(Object.keys(fnModule).sort()).toEqual([
      'completeOnboardingFn',
      'getSessionUserFn',
    ])
  })
})

function renderWithAppRouter(node: ReactElement): string {
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router: getRouter(),
      children: createElement(TooltipProvider, {
        children: node,
      }),
    }),
  )
}

describe('Task 3: Unified App Navigation Shell & Landing Flow', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  const designerUser = {
    id: 'des-1',
    name: 'Raka Studio',
    email: 'raka@example.com',
    image: null,
    role: 'designer' as const,
  }

  it('renders AppNavbar with role-specific 1-word items and zero hamburger drawer', () => {
    const clientHtml = renderWithAppRouter(
      createElement(AppNavbar, {
        user: clientUser,
        pathname: '/explore',
      }),
    )
    expect(clientHtml).toContain('Beranda')
    expect(clientHtml).toContain('Cari')
    expect(clientHtml).toContain('Pesanan')
    expect(clientHtml).toContain('Profil')
    expect(clientHtml).toContain('md:flex')
    expect(clientHtml).not.toContain('Favorit')
    expect(clientHtml).not.toContain('SheetContent')

    const designerHtml = renderWithAppRouter(
      createElement(AppNavbar, {
        user: designerUser,
        pathname: '/orders',
      }),
    )
    expect(designerHtml).toContain('Beranda')
    expect(designerHtml).toContain('Pesanan')
    expect(designerHtml).toContain('Profil')
    expect(designerHtml).not.toContain('>Cari<')
    expect(designerHtml).not.toContain('/explore')
    expect(designerHtml).not.toContain('Favorit')
  })

  it('mounts AppBottomNavigation on authenticated top-level screens including / with active indicator and omits it for guests and focus routes', () => {
    const clientHomeHtml = renderWithAppRouter(
      createElement(AppBottomNavigation, {
        role: 'client',
        pathname: '/',
      }),
    )
    expect(clientHomeHtml).toContain('md:hidden')
    expect(clientHomeHtml).toContain('Beranda')
    expect(clientHomeHtml).toMatch(/aria-selected="true"[^>]*>.*Beranda/)

    const guestHomeHtml = renderWithAppRouter(
      createElement(AppBottomNavigation, {
        role: null,
        pathname: '/',
      }),
    )
    expect(guestHomeHtml).toBe('')

    const clientExploreHtml = renderWithAppRouter(
      createElement(AppBottomNavigation, {
        role: 'client',
        pathname: '/explore',
      }),
    )
    expect(clientExploreHtml).toContain('md:hidden')
    expect(clientExploreHtml).toContain('Beranda')
    expect(clientExploreHtml).toContain('Cari')
    expect(clientExploreHtml).toContain('Pesanan')
    expect(clientExploreHtml).toContain('Profil')

    const designerOrdersHtml = renderWithAppRouter(
      createElement(AppBottomNavigation, {
        role: 'designer',
        pathname: '/orders',
      }),
    )
    expect(designerOrdersHtml).toContain('Beranda')
    expect(designerOrdersHtml).toContain('Pesanan')
    expect(designerOrdersHtml).toContain('Profil')
    expect(designerOrdersHtml).not.toContain('Cari')

    const suppressedPaths = [
      '/onboarding',
      '/designers/des-1',
      '/apply/des-1',
      '/orders/ord-1',
      '/orders/ord-1/payment',
    ]
    for (const path of suppressedPaths) {
      const html = renderWithAppRouter(
        createElement(AppBottomNavigation, {
          role: 'client',
          pathname: path,
        }),
      )
      expect(html).toBe('')
    }
  })

  it('enforces max-w-7xl vs max-w-4xl container geometry in AppShell and onboarding guard on landing route', () => {
    const wideHtml = renderWithAppRouter(
      createElement(AppShell, {
        user: clientUser,
        pathname: '/explore',
        maxWidth: 'wide',
        children: createElement('div', null, 'Explore Content'),
      }),
    )
    expect(wideHtml).toContain('max-w-7xl')
    expect(wideHtml).toContain('data-slot="bottom-navigation"')

    const focusedHtml = renderWithAppRouter(
      createElement(AppShell, {
        user: { ...clientUser, role: null },
        pathname: '/onboarding',
        maxWidth: 'focused',
        children: createElement('div', null, 'Onboarding Content'),
      }),
    )
    expect(focusedHtml).toContain('max-w-4xl')
    expect(focusedHtml).not.toContain('data-slot="bottom-navigation"')

    const indexSource = readFileSync(
      join(process.cwd(), 'src/routes/index.tsx'),
      'utf8',
    )
    expect(indexSource).toContain('redirectIfUnonboardedBeforeLoad')
  })
})

describe('Task 4: Onboarding Route & Resilience Components', () => {
  const newUser = {
    id: 'usr-new',
    name: 'Nadia Putri',
    email: 'nadia@example.com',
    image: null,
    role: null,
  }

  it('renders RoleOnboardingView with single-role warning, intent pre-selection, and zero emojis', () => {
    const defaultHtml = renderWithAppRouter(
      createElement(RoleOnboardingView, {
        user: newUser,
        initialIntent: null,
      }),
    )
    expect(defaultHtml).toContain('Pilih Peran Akunmu')
    expect(defaultHtml).toContain('Client')
    expect(defaultHtml).toContain('Desainer')
    expect(defaultHtml).toContain('satu peran')
    expect(defaultHtml).toContain('Pilih peran akun terlebih dahulu')

    const designerIntentHtml = renderWithAppRouter(
      createElement(RoleOnboardingView, {
        user: newUser,
        initialIntent: 'designer',
      }),
    )
    expect(designerIntentHtml).toContain('Lanjutkan sebagai Desainer')
    expect(designerIntentHtml).toContain('aria-pressed="true"')
  })

  it('renders OnboardingSkeleton and OnboardingErrorBoundary inside max-w-4xl shell without bottom nav', () => {
    const skeletonHtml = renderWithAppRouter(createElement(OnboardingSkeleton))
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')
    expect(skeletonHtml).not.toContain('data-slot="bottom-navigation"')

    const errorHtml = renderWithAppRouter(
      createElement(OnboardingErrorBoundary, {
        error: new Error('Network unavailable'),
        reset: () => {},
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Halaman pemilihan peran belum bisa dimuat')
    expect(errorHtml).toContain('Coba Lagi')
    expect(errorHtml).not.toContain('data-slot="bottom-navigation"')
  })

  it('declares resilient pendingComponent, errorComponent, and session guards in /onboarding route', () => {
    const onboardingSource = readFileSync(
      join(process.cwd(), 'src/routes/onboarding.tsx'),
      'utf8',
    )
    expect(onboardingSource).toContain('pendingComponent: OnboardingSkeleton')
    expect(onboardingSource).toContain(
      'errorComponent: OnboardingErrorBoundary',
    )
    expect(onboardingSource).toContain('getSessionUserFn')
    expect(onboardingSource).toContain('resolvePostAuthRedirect')
  })
})

describe('Final Review Fixes (Critical & Important)', () => {
  it('blocks direct client updates to user.role via input: false on Better Auth server and client config', () => {
    const serverAuthSource = readFileSync(
      join(process.cwd(), 'src/server/auth.ts'),
      'utf8',
    )
    const clientAuthSource = readFileSync(
      join(process.cwd(), 'src/lib/auth-client.ts'),
      'utf8',
    )
    expect(serverAuthSource).toContain('input: false')
    expect(clientAuthSource).toContain('input: false')
  })

  it('rejects dot-segment, encoded traversal, case-bypassed onboarding/api, and cross-role canonical redirects', () => {
    expect(sanitizeRedirectPath('/.//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/%2e//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/foo/..//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/%2e%2e//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/orders/../onboarding')).toBeNull()
    expect(sanitizeRedirectPath('/orders/../api/auth/signout')).toBeNull()
    expect(sanitizeRedirectPath('/Onboarding')).toBeNull()
    expect(sanitizeRedirectPath('/API/auth/session')).toBeNull()
    expect(sanitizeRedirectPath('/orders/../orders/ord-1?tab=chat')).toBe(
      '/orders/ord-1?tab=chat',
    )
    expect(resolvePostAuthRedirect('designer', '/orders/../explore')).toBe(
      '/profile',
    )
  })

  it('excludes root landing path "/" as a post-onboarding redirect destination', () => {
    expect(resolvePostAuthRedirect(null, '/')).toBe('/onboarding')
    expect(resolvePostAuthRedirect('client', '/')).toBe('/explore')
    expect(resolvePostAuthRedirect('designer', '/')).toBe('/profile')
  })

  it('falls back to initialUser.role in BetterAuthHeader and survives transient refetch failures after onboarding commit', async () => {
    const resolved = resolveHeaderUser(
      {
        name: 'Dina',
        email: 'dina@example.com',
        image: null,
        role: null,
      },
      {
        id: 'cli-1',
        name: 'Dina',
        email: 'dina@example.com',
        image: null,
        role: 'client',
      },
    )
    expect(resolved?.role).toBe('client')

    const navigatedTo: string[] = []
    await submitOnboardingChoice({
      role: 'client',
      redirectTo: null,
      submitRole: async (role) => ({
        user: {
          id: 'cli-1',
          name: 'Dina',
          email: 'dina@example.com',
          image: null,
          role,
        },
        redirectTo: '/explore',
      }),
      refreshSession: async () => {
        throw new Error('Transient refetch failure')
      },
      navigateTo: async (href) => {
        navigatedTo.push(href)
      },
    })

    expect(navigatedTo).toEqual(['/explore'])
  })
})

describe('Admin Role Contracts, Guards, Navigation & Provisioning', () => {
  it('adds admin to USER_ROLES while blocking admin from public onboarding and intent pre-selection', async () => {
    expect(USER_ROLES).toEqual(['client', 'designer', 'admin'])
    expect(ONBOARDING_ROLES).toEqual(['client', 'designer'])

    expect(
      sessionUserSchema.safeParse({
        id: 'adm-1',
        name: 'Admin Ruang Desain',
        email: 'admin@ruangdesain.id',
        image: null,
        role: 'admin',
      }).success,
    ).toBe(true)

    expect(onboardingRequestSchema.safeParse({ role: 'admin' }).success).toBe(
      false,
    )
    expect(resolveOnboardingIntent('admin')).toBeNull()

    await expect(
      completeOnboardingLogic(
        {
          userId: 'usr-1',
          role: 'admin' as unknown as 'client',
        },
        {
          findUserById: async () => ({
            id: 'usr-1',
            name: 'User',
            email: 'user@example.com',
            image: null,
            role: null,
          }),
          claimRoleOnce: async () => null,
          ensureDesignerProfile: async () => {},
        },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_ROLE', statusCode: 400 })
  })

  it('routes admin redirects, 1-word admin nav, bottom nav visibility, and admin-only guards cleanly', () => {
    expect(resolvePostAuthRedirect('admin')).toBe('/admin')
    expect(resolvePostAuthRedirect('admin', '/admin')).toBe('/admin')
    expect(resolvePostAuthRedirect('admin', '/orders')).toBe('/admin')
    expect(resolvePostAuthRedirect('admin', '/')).toBe('/admin')

    expect(APP_NAV_ITEMS_ADMIN.map((item) => item.label)).toEqual([
      'Beranda',
      'Admin',
    ])
    expect(getAppNavItems('admin').map((item) => item.href)).toEqual([
      '/',
      '/admin',
    ])
    expect(shouldShowBottomNavigation('/', 'admin')).toBe(true)
    expect(shouldShowBottomNavigation('/admin', 'admin')).toBe(true)
    expect(shouldShowBottomNavigation('/orders', 'admin')).toBe(false)
    expect(shouldShowBottomNavigation('/profile', 'admin')).toBe(false)
    expect(shouldShowBottomNavigation('/explore', 'admin')).toBe(false)
    expect(resolveActiveNavHref('/admin', 'admin')).toBe('/admin')

    const adminUser = {
      id: 'adm-1',
      name: 'Admin',
      email: 'admin@ruangdesain.id',
      image: null,
      role: 'admin' as const,
    }
    const clientUser = {
      id: 'cli-1',
      name: 'Client',
      email: 'client@example.com',
      image: null,
      role: 'client' as const,
    }
    expect(
      requireAuthenticatedUserLogic(adminUser, { allowedRoles: ['admin'] }).role,
    ).toBe('admin')
    expect(() =>
      requireAuthenticatedUserLogic(clientUser, { allowedRoles: ['admin'] }),
    ).toThrow(AuthError)
  })

  it('promotes an existing user to admin by normalized email and rejects invalid or missing emails', async () => {
    const users = [
      {
        id: 'usr-1',
        name: 'Alya',
        email: 'alya@ruangdesain.id',
        role: 'client' as string | null,
      },
    ]

    await expect(
      promoteUserToAdminByEmailLogic('not-an-email', {
        findUserByEmail: async () => null,
        setUserAdminRole: async () => null,
      }),
    ).rejects.toThrow()

    await expect(
      promoteUserToAdminByEmailLogic('missing@ruangdesain.id', {
        findUserByEmail: async () => null,
        setUserAdminRole: async () => null,
      }),
    ).rejects.toThrow('tidak ditemukan')

    const promoted = await promoteUserToAdminByEmailLogic(
      '  ALYA@RuangDesain.ID ',
      {
        findUserByEmail: async (email) =>
          users.find((u) => u.email.toLowerCase() === email) ?? null,
        setUserAdminRole: async (userId) => {
          const target = users.find((u) => u.id === userId)
          if (!target) return null
          target.role = 'admin'
          return { ...target, role: 'admin' as const }
        },
      },
    )
    expect(promoted).toMatchObject({
      id: 'usr-1',
      email: 'alya@ruangdesain.id',
      role: 'admin',
    })
  })
})
