import { useState } from 'react'
import {
  AlertCircleIcon,
  MenuIcon,
  MoonIcon,
  SunIcon,
  XIcon,
} from 'lucide-react'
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
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export const LANDING_NAV_ITEMS: ReadonlyArray<{ label: string; href: string }> =
  [
    { label: 'Inspirasi Ruang', href: '#rooms' },
    { label: 'Cari Desainer', href: '#designers' },
    { label: 'Cara Kerja', href: '#how' },
    { label: 'Tentang Kami', href: '#about' },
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
  const [sheetOpen, setSheetOpen] = useState(false)

  const handleGoogleSignIn = async () => {
    setAuthError(null)
    setSigningIn(true)
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: '/',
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
      <div className="mx-auto flex h-19 w-full max-w-295 items-center justify-between gap-6 px-4 sm:px-6">
        <BrandLogo light />

        <NavigationMenu className="hidden lg:flex">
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

        <div className="hidden items-center gap-2 lg:flex">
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
                  void handleGoogleSignIn()
                }}
              >
                Daftar Jadi Desainer
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Button
            variant="ghost-dark"
            size="icon"
            onClick={toggleTheme}
            aria-label="Ubah tema"
          >
            <ThemeToggleIcon />
          </Button>

          {isAuthenticated && <BetterAuthHeader />}

          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline-dark"
                  size="icon"
                  aria-label="Buka menu"
                />
              }
            >
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>Ruang Desain</SheetTitle>
                <SheetDescription>
                  Cari desainer interior dan pantau progres ruanganmu di satu
                  tempat.
                </SheetDescription>
              </SheetHeader>

              <nav
                aria-label="Menu navigasi"
                className="flex flex-col gap-1 px-4"
              >
                {LANDING_NAV_ITEMS.map((item) => (
                  <SheetClose
                    key={item.href}
                    render={
                      <a
                        href={item.href}
                        className="rounded-md px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                      />
                    }
                  >
                    {item.label}
                  </SheetClose>
                ))}
              </nav>

              {!isAuthenticated && (
                <>
                  <Separator className="my-2" />
                  <div className="grid grid-cols-1 gap-2 px-4">
                    {authError && (
                      <AuthErrorBanner
                        message={authError}
                        onDismiss={() => setAuthError(null)}
                      />
                    )}
                    <Button
                      variant="outline"
                      disabled={signingIn}
                      onClick={() => {
                        void handleGoogleSignIn()
                      }}
                    >
                      Masuk dengan Google
                    </Button>
                    <Button
                      variant="default"
                      disabled={signingIn}
                      onClick={() => {
                        void handleGoogleSignIn()
                      }}
                    >
                      Daftar Jadi Desainer
                    </Button>
                  </div>
                </>
              )}
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {authError && !sheetOpen && (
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
