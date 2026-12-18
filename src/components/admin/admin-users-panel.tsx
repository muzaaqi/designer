import { useMemo, useState } from 'react'
import {
  AlertCircleIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  SearchIcon,
  ShieldIcon,
} from 'lucide-react'
import type { AdminUserRow } from '@/lib/schema/admin'
import type { UserRole } from '@/lib/schema/domain'
import { updateUserRoleByAdminFn } from '@/server/functions/admin'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export interface AdminUsersPanelProps {
  viewerUserId: string
  users: readonly AdminUserRow[]
  onMutated: () => Promise<void> | void
}

type RoleFilterValue = 'all' | UserRole | 'unassigned'

const ROLE_LABELS: Record<UserRole, string> = {
  client: 'Client',
  designer: 'Desainer',
  admin: 'Admin',
}

function getRoleBadgeVariant(
  role: UserRole | null,
): 'default' | 'secondary' | 'outline' {
  if (role === 'admin') return 'default'
  if (role === 'designer') return 'secondary'
  return 'outline'
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (!parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
})

function formatShortDate(iso: string): string {
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : dateFormatter.format(parsed)
}

/** Manages platform users and designers, including search, role filtering, and guarded role changes. */
export function AdminUsersPanel({
  viewerUserId,
  users,
  onMutated,
}: AdminUsersPanelProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('all')
  const [pendingChange, setPendingChange] = useState<{
    user: AdminUserRow
    nextRole: UserRole
  } | null>(null)
  const [isUpdating, setIsUpdating] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return users.filter((item) => {
      if (roleFilter === 'unassigned' && item.role !== null) return false
      if (
        roleFilter !== 'all' &&
        roleFilter !== 'unassigned' &&
        item.role !== roleFilter
      ) {
        return false
      }
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        (item.designerCity?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [users, searchQuery, roleFilter])

  const handleConfirmRoleChange = () => {
    if (!pendingChange || isUpdating) return
    void (async () => {
      setIsUpdating(true)
      setErrorMessage(null)
      try {
        await updateUserRoleByAdminFn({
          data: {
            userId: pendingChange.user.id,
            role: pendingChange.nextRole,
          },
        })
        setPendingChange(null)
        await onMutated()
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Gagal memperbarui peran pengguna.',
        )
        setPendingChange(null)
      } finally {
        setIsUpdating(false)
      }
    })()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Manajemen Pengguna &amp; Desainer</CardTitle>
        <CardDescription>
          Pantau seluruh akun terdaftar, lihat profil publik desainer, dan
          kelola penetapan peran akun secara terkontrol.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Perubahan peran gagal</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari nama, email, atau kota desainer..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: 'all', label: 'Semua' },
                { value: 'client', label: 'Client' },
                { value: 'designer', label: 'Desainer' },
                { value: 'admin', label: 'Admin' },
                { value: 'unassigned', label: 'Belum Pilih' },
              ] as const
            ).map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={roleFilter === opt.value ? 'default' : 'outline'}
                onClick={() => setRoleFilter(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Tidak ada pengguna yang cocok dengan filter pencarian saat ini.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {filteredUsers.map((item) => {
              const isSelf = item.id === viewerUserId
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Avatar size="default">
                      {item.image && (
                        <AvatarImage src={item.image} alt={item.name} />
                      )}
                      <AvatarFallback>{getInitials(item.name)}</AvatarFallback>
                    </Avatar>

                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {item.name}
                        </span>
                        <Badge variant={getRoleBadgeVariant(item.role)}>
                          {item.role === 'admin' && <ShieldIcon />}
                          {item.role ? ROLE_LABELS[item.role] : 'Belum Pilih'}
                        </Badge>
                        {isSelf && <Badge variant="outline">Akun Anda</Badge>}
                      </div>

                      <p className="truncate text-xs text-muted-foreground">
                        {item.email} · Bergabung{' '}
                        {formatShortDate(item.createdAt)}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Pesanan sebagai Client: {item.ordersAsClientCount} ·
                        Pesanan sebagai Desainer: {item.ordersAsDesignerCount}
                        {item.designerProfileId
                          ? ` · Karya: ${item.portfolioCount}${item.designerCity ? ` · ${item.designerCity}` : ''}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.designerProfileId && (
                      <a
                        href={`/designers/${item.designerProfileId}`}
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                        })}
                      >
                        <ExternalLinkIcon data-icon="inline-start" />
                        Profil Desainer
                      </a>
                    )}

                    {isSelf ? (
                      <span className="text-xs text-muted-foreground">
                        Peran sendiri terkunci
                      </span>
                    ) : (
                      <Select
                        value={item.role ?? ''}
                        onValueChange={(nextVal) => {
                          if (
                            nextVal === 'client' ||
                            nextVal === 'designer' ||
                            nextVal === 'admin'
                          ) {
                            if (nextVal !== item.role) {
                              setPendingChange({ user: item, nextRole: nextVal })
                            }
                          }
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label={`Ubah peran ${item.name}`}
                        >
                          <SelectValue placeholder="Pilih peran" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="client">Client</SelectItem>
                          <SelectItem value="designer">Desainer</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <AlertDialog
          open={pendingChange !== null}
          onOpenChange={(open) => {
            if (!open && !isUpdating) setPendingChange(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Ubah peran pengguna?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingChange
                  ? `Ubah peran akun ${pendingChange.user.name} (${pendingChange.user.email}) menjadi ${ROLE_LABELS[pendingChange.nextRole]}? Jika diubah ke Desainer, profil desainer akan otomatis disiapkan.`
                  : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isUpdating}>Batal</AlertDialogCancel>
              <AlertDialogAction
                disabled={isUpdating}
                onClick={handleConfirmRoleChange}
              >
                {isUpdating ? (
                  <LoaderCircleIcon
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : null}
                Ya, Simpan Peran
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  )
}
