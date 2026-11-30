import { useRouter } from '@tanstack/react-router'
import { BookmarkIcon, ClipboardListIcon } from 'lucide-react'
import type { MyClientProfileData } from '@/lib/schema/profile'
import { AppShell } from '@/components/layout/app-shell'
import { AccountPreferencesCard } from '@/components/profile/account-preferences-card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface ClientProfileViewProps {
  data: MyClientProfileData
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'CL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** Unified `/profile` view for Clients: account identity, `/explore?tab=favorites` shortcut, theme, sign-out. */
export function ClientProfileView({ data }: ClientProfileViewProps) {
  const router = useRouter()
  const { user, favoritesCount } = data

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
    void router.navigate({ href })
  }

  return (
    <AppShell user={user} pathname="/profile" maxWidth="focused">
      <div className="flex flex-col gap-6">
        <div className="border-b border-border pb-6">
          <span className="text-xs font-bold tracking-widest text-terracotta uppercase">
            Profil Akun
          </span>
          <h1 className="mt-1 font-serif-editorial text-3xl font-normal text-foreground sm:text-4xl">
            {user.name || 'Akun Client'}
          </h1>
        </div>

        <Card>
          <CardContent>
            <div className="flex items-center gap-4">
              <Avatar size="lg">
                {user.image && (
                  <AvatarImage src={user.image} alt={user.name || 'Client'} />
                )}
                <AvatarFallback>
                  {getInitials(user.name || user.email)}
                </AvatarFallback>
              </Avatar>

              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-foreground">
                    {user.name}
                  </span>
                  <Badge variant="secondary">Client</Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  {user.email}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pintasan Cepat</CardTitle>
            <CardDescription>
              Akses inspirasi yang kamu simpan atau pantau pesanan desain yang
              sedang berjalan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="navy-outline"
                render={
                  <a
                    href="/explore?tab=favorites"
                    onClick={(event) =>
                      handleLinkClick(event, '/explore?tab=favorites')
                    }
                  />
                }
              >
                <BookmarkIcon data-icon="inline-start" />
                Lihat Favorit ({favoritesCount})
              </Button>
              <Button
                variant="outline"
                render={
                  <a
                    href="/orders"
                    onClick={(event) => handleLinkClick(event, '/orders')}
                  />
                }
              >
                <ClipboardListIcon data-icon="inline-start" />
                Pesanan Saya
              </Button>
            </div>
          </CardContent>
        </Card>

        <AccountPreferencesCard />
      </div>
    </AppShell>
  )
}
