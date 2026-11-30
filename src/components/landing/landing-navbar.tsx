import { useState } from 'react'
import { AlertCircleIcon, KeyRoundIcon, MoonIcon, SunIcon, XIcon } from 'lucide-react'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

const DEV_TEST_PRESETS = {
  designer: {
    name: 'Studio Uji Lokal',
    email: 'dev-designer@ruangdesain.local',
    password: 'DevPassword123!',
    redirectTo: '/onboarding?intent=designer',
  },
  client: {
    name: 'Klien Uji Lokal',
    email: 'dev-client@ruangdesain.local',
    password: 'DevPassword123!',
    redirectTo: '/onboarding',
  },
} as const

function DevTestAuthDialog({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('Pengguna Uji Lokal')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('DevPassword123!')
  const [submitting, setSubmitting] = useState(false)
  const [devError, setDevError] = useState<string | null>(null)

  const submitDevAuth = async (params: {
    name: string
    email: string
    password: string
    redirectTo: string
  }) => {
    setDevError(null)
    setSubmitting(true)
    try {
      const signInRes = await authClient.signIn.email({
        email: params.email.trim(),
        password: params.password,
      })

      if (signInRes.error) {
        const signUpRes = await authClient.signUp.email({
          name: params.name.trim() || 'Pengguna Uji Lokal',
          email: params.email.trim(),
          password: params.password,
        })
        if (signUpRes.error) {
          setDevError(
            signUpRes.error.message ||
              'Gagal masuk atau mendaftarkan akun uji lokal.',
          )
          return
        }
      }

      setOpen(false)
      window.location.assign(params.redirectTo)
    } catch {
      setDevError('Koneksi ke layanan autentikasi lokal gagal.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline-dark"
            size="sm"
            disabled={disabled || submitting}
          />
        }
      >
        <KeyRoundIcon data-icon="inline-start" />
        Dev Login
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Login Uji Lokal (Dev Only)</DialogTitle>
          <DialogDescription>
            Hanya aktif pada mode development localhost. Membuat user &amp; sesi
            Better Auth asli di database Neon.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Button
            type="button"
            disabled={submitting}
            onClick={() => {
              void submitDevAuth(DEV_TEST_PRESETS.designer)
            }}
          >
            Masuk Akun Dev Desainer
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => {
              void submitDevAuth(DEV_TEST_PRESETS.client)
            }}
          >
            Masuk Akun Dev Client
          </Button>
        </div>

        <form
          className="flex flex-col gap-3 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            void submitDevAuth({
              name,
              email,
              password,
              redirectTo: '/onboarding',
            })
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dev-auth-name">Nama</Label>
            <Input
              id="dev-auth-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nama akun uji"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dev-auth-email">Email</Label>
            <Input
              id="dev-auth-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="tester@ruangdesain.local"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dev-auth-password">Password</Label>
            <Input
              id="dev-auth-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          {devError ? (
            <p role="alert" className="text-xs text-destructive">
              {devError}
            </p>
          ) : null}
          <Button type="submit" variant="secondary" disabled={submitting}>
            {submitting ? 'Memproses...' : 'Masuk / Daftar Manual'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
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
              {import.meta.env.DEV ? (
                <DevTestAuthDialog disabled={signingIn} />
              ) : null}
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
