import { useRouter } from '@tanstack/react-router'
import { LogOutIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import { useTheme } from '@/components/theme-provider'
import type { Theme } from '@/components/theme-provider'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

const THEME_OPTIONS: readonly {
  value: Theme
  label: string
}[] = [
  { value: 'light', label: 'Terang' },
  { value: 'dark', label: 'Gelap' },
  { value: 'system', label: 'Sistem' },
]

function renderThemeOptionIcon(value: Theme) {
  switch (value) {
    case 'light':
      return <SunIcon data-icon="inline-start" />
    case 'dark':
      return <MoonIcon data-icon="inline-start" />
    case 'system':
      return <MonitorIcon data-icon="inline-start" />
  }
}

/** Shared theme selector and sign-out section used by both Designer and Client `/profile` modes. */
export function AccountPreferencesCard() {
  const router = useRouter()
  const { theme, setTheme } = useTheme()

  const handleSignOut = async () => {
    await authClient.signOut()
    await router.navigate({ href: '/' })
    await router.invalidate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tema Tampilan &amp; Sesi Akun</CardTitle>
        <CardDescription>
          Sesuaikan pencahayaan antarmuka atau keluar dari akun Ruang Desain.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Tema Tampilan
            </span>
            <div className="flex flex-wrap gap-2">
              {THEME_OPTIONS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={theme === option.value ? 'default' : 'outline'}
                  aria-pressed={theme === option.value}
                  onClick={() => setTheme(option.value)}
                >
                  {renderThemeOptionIcon(option.value)}
                  {option.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                void handleSignOut()
              }}
            >
              <LogOutIcon data-icon="inline-start" />
              Keluar dari Akun
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
