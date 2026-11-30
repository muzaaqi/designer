import { useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { SessionUser, UserRole } from '@/lib/schema/auth'
import {
  getAppNavItems,
  resolveActiveNavHref,
  shouldShowBottomNavigation,
} from '@/lib/schema/auth'
import { AppNavbar, renderAppNavIcon } from '@/components/layout/app-navbar'
import {
  BottomNavigation,
  BottomNavigationItem,
  BottomNavigationItemIcon,
  BottomNavigationItemLabel,
  BottomNavigationList,
} from '@/components/ui/bottom-navigation'

export interface AppBottomNavigationProps {
  role: UserRole | null
  pathname: string
  onNavigate?: (href: string) => void
}

/**
 * Smartphone bottom navigation (`< md`), rendered on `/` (authenticated), `/explore` (Client),
 * `/orders`, and `/profile` routes and suppressed for guests and on all focus/detail routes.
 */
export function AppBottomNavigation({
  role,
  pathname,
  onNavigate,
}: AppBottomNavigationProps) {
  const router = useRouter()

  if (!role || !shouldShowBottomNavigation(pathname, role)) {
    return null
  }

  const navItems = getAppNavItems(role)
  const activeHref = resolveActiveNavHref(pathname, role)

  const handleNavigate = (href: string) => {
    if (onNavigate) {
      onNavigate(href)
      return
    }
    void router.navigate({ href })
  }

  return (
    <div className="md:hidden">
      <BottomNavigation
        value={activeHref}
        onValueChange={(details) => handleNavigate(details.value)}
      >
        <BottomNavigationList aria-label="Navigasi utama">
          {navItems.map((item) => (
            <BottomNavigationItem key={item.key} value={item.href}>
              <BottomNavigationItemIcon>
                {renderAppNavIcon(item.iconKey)}
              </BottomNavigationItemIcon>
              <BottomNavigationItemLabel>
                {item.label}
              </BottomNavigationItemLabel>
            </BottomNavigationItem>
          ))}
        </BottomNavigationList>
      </BottomNavigation>
    </div>
  )
}

export interface AppShellProps {
  user: SessionUser | null
  pathname: string
  maxWidth?: 'wide' | 'focused'
  children: ReactNode
  onNavigate?: (href: string) => void
}

/** Standard authenticated application layout enforcing container geometry and responsive nav rules. */
export function AppShell({
  user,
  pathname,
  maxWidth = 'focused',
  children,
  onNavigate,
}: AppShellProps) {
  const role = user?.role ?? null
  const showBottomNav = shouldShowBottomNavigation(pathname, role)

  return (
    <div className="flex min-h-screen flex-col">
      <AppNavbar user={user} pathname={pathname} onNavigate={onNavigate} />
      <main
        className={
          maxWidth === 'wide'
            ? 'mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6'
            : 'mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:py-12'
        }
      >
        {children}
        {showBottomNav && <div aria-hidden="true" className="h-16 md:hidden" />}
      </main>
      <AppBottomNavigation
        role={role}
        pathname={pathname}
        onNavigate={onNavigate}
      />
    </div>
  )
}
