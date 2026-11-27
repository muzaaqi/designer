import { useState } from 'react'
import { AlertCircleIcon, MoonIcon, SunIcon, XIcon } from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import BetterAuthHeader from '@/integrations/better-auth/header-user'
import { useTheme } from '@/components/theme-provider'
import { BrandLogo } from '@/components/landing/brand-logo'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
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

export const LANDING_NAV_ITEMS: ReadonlyArray<{ label: string; href: string }> =
  [
    { label: 'Beranda', href: '#top' },
    { label: 'Ruang', href: '#rooms' },
    { label: 'Desainer', href: '#designers' },
    { label: 'Cara Kerja', href: '#how' },
    { label: 'Tentang', href: '#about' },
  ]

export function ThemeToggleIcon() {
  return (
    <>
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="block dark:hidden" />
    </>
  )
}

export function AuthErrorBanner({
  message,
  onDismiss,
}: {
  message: string
  onDismiss: () => void
}) {
  return (
    <Alert variant="destructive">
      <AlertCircleIcon />
      <AlertTitle>Belum bisa masuk</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onDismiss}
          aria-label="Tutup pesan autentikasi"
        >
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  )
}

export function LandingNavbar() {
  const { setTheme } = useTheme()
  const { data: session, isPending } = authClient.useSession()
  const [authError, setAuthError] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)

  const handleGoogleSignIn = async (intent?: 'designer') => {
    setAuthError(null)
    setSigningIn(true)
    const callbackURL =
      intent === 'designer' ? '/onboarding?intent=designer' : '/onboarding'
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL,
      })
      if (result.error) {
        setAuthError(
          result.error.message ||
            'Layanan masuk dengan Google belum tersedia saat ini. Coba lagi sebentar lagi.',
        )
      }
    } catch {
      setAuthError(
        'Koneksi ke layanan masuk Google gagal. Pastikan konfigurasi OAuth sudah aktif.',
      )
    } finally {
      setSigningIn(false)
    }
  }

  const toggleTheme = () => {
    const isDark =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark')
    setTheme(isDark ? 'light' : 'dark')
  }

  const isAuthenticated = Boolean(session?.user)

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-navy-dark text-white">
      <div className="mx-auto flex h-19 w-full max-w-295 items-center justify-between gap-2 px-4 sm:px-6 lg:gap-6">
        <BrandLogo light />

        <NavigationMenu className="hidden md:flex">
          <NavigationMenuList>
            {LANDING_NAV_ITEMS.map((item) => (
              <NavigationMenuItem key={item.href}>
                <NavigationMenuLink
                  variant="navbar"
                  render={<a href={item.href} />}
                >
                  {item.label}
                </NavigationMenuLink>
              </NavigationMenuItem>
            ))}
          </NavigationMenuList>
        </NavigationMenu>

        <div className="hidden items-center gap-2 md:flex">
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

          {isAuthenticated || isPending ? (
            <BetterAuthHeader />
          ) : (
            <>
              <Button
                variant="ghost-dark"
                disabled={signingIn}
                onClick={() => {
                  void handleGoogleSignIn()
                }}
              >
                Masuk
              </Button>
              <Button
                variant="beige"
                disabled={signingIn}
                onClick={() => {
                  void handleGoogleSignIn('designer')
                }}
              >
                Daftar Jadi Desainer
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 md:hidden">
          <Button
            variant="ghost-dark"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label="Ubah tema"
          >
            <ThemeToggleIcon />
          </Button>

          {isAuthenticated || isPending ? (
            <BetterAuthHeader />
          ) : (
            <>
              <Button
                variant="ghost-dark"
                size="sm"
                disabled={signingIn}
                onClick={() => {
                  void handleGoogleSignIn()
                }}
              >
                Masuk
              </Button>
              <Button
                variant="beige"
                size="sm"
                disabled={signingIn}
                onClick={() => {
                  void handleGoogleSignIn('designer')
                }}
              >
                Daftar
              </Button>
            </>
          )}
        </div>
      </div>

      {authError && (
        <div className="mx-auto w-full max-w-295 px-4 pb-3 sm:px-6">
          <AuthErrorBanner
            message={authError}
            onDismiss={() => setAuthError(null)}
          />
        </div>
      )}
    </header>
  )
}
