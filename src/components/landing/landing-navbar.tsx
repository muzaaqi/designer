import { useState } from 'react'
import { AlertCircleIcon, MenuIcon, MoonIcon, SunIcon } from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import BetterAuthHeader from '@/integrations/better-auth/header-user'
import { useTheme } from '@/components/theme-provider'
import { BrandLogo } from '@/components/landing/brand-logo'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
    { label: 'Browse by Room', href: '#rooms' },
    { label: 'Find Designers', href: '#designers' },
    { label: 'How It Works', href: '#how' },
    { label: 'About Us', href: '#about' },
  ]

export function LandingNavbar() {
  const { resolvedTheme, setTheme } = useTheme()
  const { data: session, isPending } = authClient.useSession()
  const [authError, setAuthError] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)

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
            'Autentikasi Google belum tersedia atau sedang bermasalah.',
        )
      }
    } catch {
      setAuthError(
        'Gagal terhubung ke layanan autentikasi Google. Periksa konfigurasi OAuth Anda.',
      )
    } finally {
      setSigningIn(false)
    }
  }

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }

  const isAuthenticated = Boolean(session?.user)

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-navy-dark text-white">
      <div className="mx-auto flex h-[76px] w-full max-w-[1180px] items-center justify-between gap-6 px-4 sm:px-6">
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
                  aria-label="Ubah tema tampilan"
                />
              }
            >
              {resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </TooltipTrigger>
            <TooltipContent>
              {resolvedTheme === 'dark'
                ? 'Beralih ke mode terang'
                : 'Beralih ke mode gelap'}
            </TooltipContent>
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
                Login
              </Button>
              <Button
                variant="beige"
                disabled={signingIn}
                onClick={() => {
                  void handleGoogleSignIn()
                }}
              >
                Join as Designer
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Button
            variant="ghost-dark"
            size="icon"
            onClick={toggleTheme}
            aria-label="Ubah tema tampilan"
          >
            {resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </Button>

          {isAuthenticated && <BetterAuthHeader />}

          <Sheet>
            <SheetTrigger
              render={
                <Button
                  variant="outline-dark"
                  size="icon"
                  aria-label="Buka menu navigasi"
                />
              }
            >
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>Ruang Desain</SheetTitle>
                <SheetDescription>
                  Navigasi cepat marketplace desainer interior terkurasi.
                </SheetDescription>
              </SheetHeader>

              <nav
                aria-label="Navigasi seluler"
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
                    <Button
                      variant="outline"
                      disabled={signingIn}
                      onClick={() => {
                        void handleGoogleSignIn()
                      }}
                    >
                      Login dengan Google
                    </Button>
                    <Button
                      variant="default"
                      disabled={signingIn}
                      onClick={() => {
                        void handleGoogleSignIn()
                      }}
                    >
                      Join as Designer
                    </Button>
                  </div>
                </>
              )}
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {authError && (
        <div className="mx-auto w-full max-w-[1180px] px-4 pb-3 sm:px-6">
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Autentikasi tertunda</AlertTitle>
            <AlertDescription>{authError}</AlertDescription>
          </Alert>
        </div>
      )}
    </header>
  )
}
