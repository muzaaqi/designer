import { describe, expect, it } from 'bun:test'
import {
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

  it('shows BottomNavigation only on top-level app pages and omits it on landing and focus routes', () => {
    expect(shouldShowBottomNavigation('/explore', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/orders/', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/profile', 'designer')).toBe(true)
    expect(shouldShowBottomNavigation('/explore', 'designer')).toBe(false)
    expect(shouldShowBottomNavigation('/explore', null)).toBe(false)
    expect(shouldShowBottomNavigation('/', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/onboarding', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/designers/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/apply/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1/payment', 'client')).toBe(
      false,
    )
    expect(resolveActiveNavHref('/orders/ord-1', 'designer')).toBe('/orders')
  })
})
