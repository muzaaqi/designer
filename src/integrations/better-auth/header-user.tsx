import { HomeIcon, LogOutIcon, SearchIcon } from 'lucide-react'
import { authClient } from '#/lib/auth-client'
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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

export default function BetterAuthHeader() {
  const { data: session, isPending } = authClient.useSession()

  if (isPending) {
    return <Skeleton shape="circle" className="size-8" />
  }

  if (!session?.user) {
    return null
  }

  const userName = session.user.name || 'Pengguna'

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
          {session.user.image && (
            <AvatarImage src={session.user.image} alt={userName} />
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
                {session.user.email}
              </span>
            </div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem render={<a href="#top" />}>
            <HomeIcon />
            Beranda
          </DropdownMenuItem>
          <DropdownMenuItem render={<a href="#designers" />}>
            <SearchIcon />
            Cari Desainer
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              void authClient.signOut()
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
