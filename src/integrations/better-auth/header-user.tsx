import { useRouter } from '@tanstack/react-router'
import {
  ClipboardListIcon,
  HomeIcon,
  LogOutIcon,
  SearchIcon,
  ShieldIcon,
  UserCheckIcon,
  UserIcon,
} from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import type { SessionUser, UserRole } from '@/lib/schema/auth'
import { userRoleSchema } from '@/lib/schema/domain'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'

interface BetterAuthHeaderProps {
  initialUser?: SessionUser | null
}

export interface HeaderUserSnapshot {
  name: string
  email: string
  image: string | null
  role: UserRole | null
}

/** Merges client session state with SSR-resolved `initialUser.role` so newly onboarded roles stay synced. */
export function resolveHeaderUser(
  sessionUser:
    | {
        name: string
        email: string
        image?: string | null
        role?: unknown
      }
    | null
    | undefined,
  initialUser: SessionUser | null = null,
): HeaderUserSnapshot | null {
  if (sessionUser) {
    const parsed = userRoleSchema.safeParse(sessionUser.role)
    return {
      name: sessionUser.name,
      email: sessionUser.email,
      image: sessionUser.image ?? null,
      role: parsed.success ? parsed.data : (initialUser?.role ?? null),
    }
  }
  return initialUser
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

export default function BetterAuthHeader({
  initialUser = null,
}: BetterAuthHeaderProps) {
  const router = useRouter()
  const { data: session, isPending } = authClient.useSession()

  const activeUser = resolveHeaderUser(session?.user, initialUser)

  if (isPending && !activeUser) {
    return <Skeleton shape="circle" className="size-8" />
  }

  if (!activeUser) {
    return null
  }

  const userName = activeUser.name || 'Pengguna'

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
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost-dark"
            size="icon"
            shape="pill"
            aria-label={`Menu akun ${userName}`}
          />
        }
      >
        <Avatar size="sm">
          {activeUser.image && (
            <AvatarImage src={activeUser.image} alt={userName} />
          )}
          <AvatarFallback>{getInitials(userName)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-foreground">
                {userName}
              </span>
              <span className="text-xs font-normal text-muted-foreground">
                {activeUser.email}
              </span>
            </div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            render={
              <a
                href="/"
                onClick={(event) => handleLinkClick(event, '/')}
              />
            }
          >
            <HomeIcon />
            Beranda
          </DropdownMenuItem>
          {activeUser.role === 'client' && (
            <DropdownMenuItem
              render={
                <a
                  href="/explore"
                  onClick={(event) => handleLinkClick(event, '/explore')}
                />
              }
            >
              <SearchIcon />
              Cari
            </DropdownMenuItem>
          )}
          {activeUser.role === 'admin' ? (
            <DropdownMenuItem
              render={
                <a
                  href="/admin"
                  onClick={(event) => handleLinkClick(event, '/admin')}
                />
              }
            >
              <ShieldIcon />
              Admin
            </DropdownMenuItem>
          ) : activeUser.role ? (
            <>
              <DropdownMenuItem
                render={
                  <a
                    href="/orders"
                    onClick={(event) => handleLinkClick(event, '/orders')}
                  />
                }
              >
                <ClipboardListIcon />
                Pesanan
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <a
                    href="/profile"
                    onClick={(event) => handleLinkClick(event, '/profile')}
                  />
                }
              >
                <UserIcon />
                Profil
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem
              render={
                <a
                  href="/onboarding"
                  onClick={(event) => handleLinkClick(event, '/onboarding')}
                />
              }
            >
              <UserCheckIcon />
              Pilih Peran
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              void authClient.signOut().then(() => {
                void router.invalidate()
                void router.navigate({ href: '/' })
              })
            }}
          >
            <LogOutIcon />
            Keluar
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
