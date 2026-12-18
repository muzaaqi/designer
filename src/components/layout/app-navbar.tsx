import { useRouter } from '@tanstack/react-router'
import {
  ClipboardListIcon,
  HomeIcon,
  SearchIcon,
  ShieldIcon,
  UserIcon,
} from 'lucide-react'
import type { AppNavIconKey, SessionUser } from '@/lib/schema/auth'
import { getAppNavItems, resolveActiveNavHref } from '@/lib/schema/auth'
import BetterAuthHeader from '@/integrations/better-auth/header-user'
import { BrandLogo } from '@/components/landing/brand-logo'
import { ThemeToggleIcon } from '@/components/landing/landing-navbar'
import { useTheme } from '@/components/theme-provider'
import { Button } from '@/components/ui/button'
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export function renderAppNavIcon(iconKey: AppNavIconKey) {
  switch (iconKey) {
    case 'home':
      return <HomeIcon />
    case 'search':
      return <SearchIcon />
    case 'orders':
      return <ClipboardListIcon />
    case 'user':
      return <UserIcon />
    case 'shield':
      return <ShieldIcon />
  }
}

export interface AppNavbarProps {
  user: SessionUser | null
  pathname: string
  onNavigate?: (href: string) => void
}

/** Unified role-aware topbar for tablet (`md`) and desktop app routes without mobile drawers. */
export function AppNavbar({ user, pathname, onNavigate }: AppNavbarProps) {
  const router = useRouter()
  const { setTheme } = useTheme()
  const role = user?.role ?? null
  const navItems = getAppNavItems(role)
  const activeHref = resolveActiveNavHref(pathname, role)

  const handleLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    event.preventDefault()
    if (onNavigate) {
      onNavigate(href)
      return
    }
    void router.navigate({ href })
  }

  const toggleTheme = () => {
    const isDark =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark')
    setTheme(isDark ? 'light' : 'dark')
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-navy-dark text-white">
      <div className="mx-auto flex h-19 w-full max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:gap-6">
        <BrandLogo light href="/" />

        {navItems.length > 0 && (
          <NavigationMenu className="hidden md:flex">
            <NavigationMenuList>
              {navItems.map((item) => {
                const isActive = activeHref === item.href
                return (
                  <NavigationMenuItem key={item.key}>
                    <NavigationMenuLink
                      variant="navbar"
                      active={isActive}
                      render={
                        <a
                          href={item.href}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(event) => handleLinkClick(event, item.href)}
                        />
                      }
                    >
                      {renderAppNavIcon(item.iconKey)}
                      {item.label}
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                )
              })}
            </NavigationMenuList>
          </NavigationMenu>
        )}

        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost-dark"
                  size="icon"
                  onClick={toggleTheme}
                  aria-label="Ubah tema"
                />
              }
            >
              <ThemeToggleIcon />
            </TooltipTrigger>
            <TooltipContent>Ganti tema terang atau gelap</TooltipContent>
          </Tooltip>

          {user ? (
            <BetterAuthHeader initialUser={user} />
          ) : (
            <Button
              variant="beige"
              size="sm"
              render={
                <a
                  href="/"
                  onClick={(event) => handleLinkClick(event, '/')}
                />
              }
            >
              Masuk
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
