import { useEffect, useRef, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  BookmarkIcon,
  CheckIcon,
  ClipboardListIcon,
  ImagePlusIcon,
  LoaderCircleIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import { uploadProfileAvatar } from '@/lib/media/avatar-upload'
import type { SessionUser } from '@/lib/schema/auth'
import { MEDIA_ALLOWED_IMAGE_MIMES } from '@/lib/schema/media'
import type {
  ClientProfileUpdateInput,
  MyClientProfileData,
} from '@/lib/schema/profile'
import { normalizeClientProfileInput } from '@/lib/schema/profile'
import { updateClientProfileFn } from '@/server/functions/profile'
import { AppShell } from '@/components/layout/app-shell'
import { AccountPreferencesCard } from '@/components/profile/account-preferences-card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ClientProfileViewProps {
  data: MyClientProfileData
  onUploadAvatar?: (file: File) => Promise<string>
  onSaveProfile?: (input: ClientProfileUpdateInput) => Promise<SessionUser>
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'CL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** Syncs local Client state only when incoming loader user fields actually change while not editing. */
export function shouldSyncClientUserFromLoader(
  prevLoaderUser: SessionUser,
  nextLoaderUser: SessionUser,
  isEditing: boolean,
): boolean {
  if (isEditing) {
    return false
  }
  return (
    prevLoaderUser.id !== nextLoaderUser.id ||
    prevLoaderUser.name !== nextLoaderUser.name ||
    prevLoaderUser.email !== nextLoaderUser.email ||
    prevLoaderUser.image !== nextLoaderUser.image ||
    prevLoaderUser.role !== nextLoaderUser.role
  )
}

/** Unified `/profile` view for Clients: identity editing, WebP R2 avatar upload, `/explore?tab=favorites` shortcut, theme, sign-out. */
export function ClientProfileView({
  data,
  onUploadAvatar,
  onSaveProfile,
}: ClientProfileViewProps) {
  const router = useRouter()
  const { refetch: refetchSession } = authClient.useSession()
  const { favoritesCount } = data

  const [clientUser, setClientUser] = useState<SessionUser>(data.user)
  const [isEditing, setIsEditing] = useState(false)
  const [nameInput, setNameInput] = useState(data.user.name)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(data.user.image)
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const avatarFileInputRef = useRef<HTMLInputElement | null>(null)
  const isEditingRef = useRef(isEditing)
  isEditingRef.current = isEditing
  const prevLoaderUserRef = useRef<SessionUser>(data.user)

  useEffect(() => {
    const prevLoaderUser = prevLoaderUserRef.current
    prevLoaderUserRef.current = data.user
    if (
      shouldSyncClientUserFromLoader(
        prevLoaderUser,
        data.user,
        isEditingRef.current,
      )
    ) {
      setClientUser(data.user)
      setNameInput(data.user.name)
      setAvatarUrl(data.user.image)
    }
  }, [data.user])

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

  const handleStartEdit = () => {
    setNameInput(clientUser.name)
    setAvatarUrl(clientUser.image)
    setSaveMessage(null)
    setErrorMessage(null)
    setIsEditing(true)
  }

  const handleCancelEdit = () => {
    setNameInput(clientUser.name)
    setAvatarUrl(clientUser.image)
    setErrorMessage(null)
    setIsEditing(false)
  }

  const handleSelectAvatarFile = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    setErrorMessage(null)
    setIsUploadingAvatar(true)
    try {
      const uploader =
        onUploadAvatar ??
        (async (targetFile: File) => {
          const uploaded = await uploadProfileAvatar({ file: targetFile })
          return uploaded.publicUrl
        })
      const nextUrl = await uploader(file)
      setAvatarUrl(nextUrl)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah foto profil ke R2.',
      )
    } finally {
      setIsUploadingAvatar(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isUploadingAvatar || isSaving) {
      return
    }

    setErrorMessage(null)
    setSaveMessage(null)
    setIsSaving(true)

    try {
      const normalized = normalizeClientProfileInput({
        name: nameInput,
        image: avatarUrl,
      })
      const saver =
        onSaveProfile ??
        ((input: ClientProfileUpdateInput) =>
          updateClientProfileFn({ data: input }))
      const updated = await saver(normalized)
      setClientUser(updated)
      setNameInput(updated.name)
      setAvatarUrl(updated.image)
      setIsEditing(false)
      setSaveMessage('Perubahan profil akun berhasil disimpan.')
      await Promise.allSettled([refetchSession(), router.invalidate()])
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan perubahan profil. Silakan coba lagi.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <AppShell user={clientUser} pathname="/profile" maxWidth="focused">
      <div className="flex flex-col gap-6">
        <div className="border-b border-border pb-6">
          <span className="text-xs font-bold tracking-widest text-terracotta uppercase">
            Profil Akun
          </span>
          <h1 className="mt-1 font-serif-editorial text-3xl font-normal text-foreground sm:text-4xl">
            {clientUser.name || 'Akun Client'}
          </h1>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Identitas Akun</CardTitle>
                <CardDescription>
                  Kelola nama tampilan dan foto profil yang terlihat pada
                  pesanan serta ulasanmu.
                </CardDescription>
              </div>
              {!isEditing && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleStartEdit}
                >
                  <PencilIcon data-icon="inline-start" />
                  Ubah Profil
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent>
            <div className="flex flex-col gap-4">
              {saveMessage && (
                <Alert>
                  <CheckIcon />
                  <AlertTitle>Profil diperbarui</AlertTitle>
                  <AlertDescription>{saveMessage}</AlertDescription>
                </Alert>
              )}

              {errorMessage && (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertTitle>Belum dapat memperbarui profil</AlertTitle>
                  <AlertDescription>{errorMessage}</AlertDescription>
                </Alert>
              )}

              {!isEditing ? (
                <div className="flex items-center gap-4">
                  <Avatar size="lg">
                    {clientUser.image && (
                      <AvatarImage
                        src={clientUser.image}
                        alt={clientUser.name || 'Client'}
                      />
                    )}
                    <AvatarFallback>
                      {getInitials(clientUser.name || clientUser.email)}
                    </AvatarFallback>
                  </Avatar>

                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-foreground">
                        {clientUser.name}
                      </span>
                      <Badge variant="secondary">Client</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {clientUser.email}
                    </span>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                  <div className="flex flex-wrap items-center gap-4">
                    <Avatar size="lg">
                      {avatarUrl && (
                        <AvatarImage
                          src={avatarUrl}
                          alt={nameInput || 'Foto profil'}
                        />
                      )}
                      <AvatarFallback>
                        {getInitials(nameInput || clientUser.email)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={avatarFileInputRef}
                          type="file"
                          accept={MEDIA_ALLOWED_IMAGE_MIMES.join(',')}
                          className="hidden"
                          aria-label="Pilih foto profil client"
                          onChange={(event) => {
                            void handleSelectAvatarFile(event)
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isUploadingAvatar || isSaving}
                          onClick={() => avatarFileInputRef.current?.click()}
                        >
                          {isUploadingAvatar ? (
                            <LoaderCircleIcon
                              data-icon="inline-start"
                              className="animate-spin"
                            />
                          ) : (
                            <ImagePlusIcon data-icon="inline-start" />
                          )}
                          {avatarUrl ? 'Ganti Foto' : 'Unggah Foto'}
                        </Button>

                        {avatarUrl && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isUploadingAvatar || isSaving}
                            onClick={() => {
                              setAvatarUrl(null)
                              setErrorMessage(null)
                            }}
                          >
                            <Trash2Icon data-icon="inline-start" />
                            Hapus Foto
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Foto otomatis dikompresi ke WebP dan disimpan ke R2
                        (maks. 10 MB).
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label htmlFor="client-profile-name">Nama Lengkap</Label>
                    <Input
                      id="client-profile-name"
                      type="text"
                      value={nameInput}
                      onChange={(event) => setNameInput(event.target.value)}
                      placeholder="Masukkan nama lengkap"
                      minLength={2}
                      maxLength={80}
                      disabled={isSaving}
                      required
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUploadingAvatar || isSaving}
                      onClick={handleCancelEdit}
                    >
                      Batal
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isUploadingAvatar || isSaving}
                    >
                      {isSaving ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <CheckIcon data-icon="inline-start" />
                      )}
                      Simpan Perubahan
                    </Button>
                  </div>
                </form>
              )}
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
