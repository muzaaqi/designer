import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  CheckIcon,
  ExternalLinkIcon,
  ImageIcon,
  LoaderCircleIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import type { RoomCategory } from '@/lib/schema/domain'
import { formatStartingPrice } from '@/lib/schema/landing'
import type {
  MyDesignerProfileData,
  PortfolioWorkItem,
} from '@/lib/schema/profile'
import {
  DESIGN_STYLE_PRESETS,
  MAX_DESIGNER_STYLES,
  formatLastSeenLabel,
  getRoomCategoryLabel,
  isDesignerOnline,
  normalizeDesignerProfileInput,
} from '@/lib/schema/profile'
import {
  deletePortfolioItemFn,
  refreshDesignerPresenceFn,
  setCoverPortfolioItemFn,
  updateDesignerProfileFn,
} from '@/server/functions/profile'
import { AppShell } from '@/components/layout/app-shell'
import { AccountPreferencesCard } from '@/components/profile/account-preferences-card'
import { PortfolioWorkDialog } from '@/components/profile/portfolio-work-dialog'
import { ReviewsSection } from '@/components/profile/reviews-section'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

interface DesignerProfileViewProps {
  data: MyDesignerProfileData
}

function getDesignerInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** Unified `/profile` management workspace for Designers (bio, location, online status, portfolio, reviews). */
export function DesignerProfileView({ data }: DesignerProfileViewProps) {
  const router = useRouter()
  const [profile, setProfile] = useState(data.profile)
  const [portfolioItems, setPortfolioItems] = useState<PortfolioWorkItem[]>(
    data.portfolioItems,
  )
  const [customStyleInput, setCustomStyleInput] = useState('')
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [isRefreshingPresence, setIsRefreshingPresence] = useState(false)
  const [presenceError, setPresenceError] = useState<string | null>(null)
  const [portfolioError, setPortfolioError] = useState<string | null>(null)
  const [busyPortfolioId, setBusyPortfolioId] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingWork, setEditingWork] = useState<PortfolioWorkItem | null>(null)

  const form = useForm({
    defaultValues: {
      bio: profile.bio ?? '',
      city: profile.city ?? '',
      startingPrice: profile.startingPrice
        ? String(profile.startingPrice)
        : '',
      styles: profile.styles,
      roomTypes: profile.roomTypes,
    },
    onSubmit: async ({ value }) => {
      setSaveMessage(null)
      setSaveError(null)

      try {
        const normalized = normalizeDesignerProfileInput({
          bio: value.bio,
          city: value.city,
          startingPrice: value.startingPrice,
          styles: value.styles,
          roomTypes: value.roomTypes,
        })
        const updated = await updateDesignerProfileFn({ data: normalized })
        setProfile(updated)
        setSaveMessage('Perubahan profil studio berhasil disimpan.')
        await router.invalidate()
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengaturan profil studio.',
        )
      }
    },
  })

  const online = isDesignerOnline(profile.lastSeenAt)
  const statusLabel = formatLastSeenLabel(profile.lastSeenAt)

  const handleRefreshPresence = async () => {
    setPresenceError(null)
    setIsRefreshingPresence(true)
    try {
      const result = await refreshDesignerPresenceFn()
      setProfile((prev) => ({ ...prev, lastSeenAt: result.lastSeenAt }))
    } catch (err) {
      setPresenceError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui status online. Periksa koneksi lalu coba lagi.',
      )
    } finally {
      setIsRefreshingPresence(false)
    }
  }

  const handlePublicProfileClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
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
    void router.navigate({ href: `/designers/${profile.id}` })
  }

  const handleWorkSaved = (
    savedItem: PortfolioWorkItem,
    mode: 'create' | 'edit',
  ) => {
    setPortfolioError(null)
    setPortfolioItems((prev) => {
      const base =
        mode === 'create'
          ? [...prev, savedItem]
          : prev.map((item) => (item.id === savedItem.id ? savedItem : item))

      if (!savedItem.isCover) {
        return base
      }

      return base.map((item) => ({
        ...item,
        isCover: item.id === savedItem.id,
      }))
    })
    void router.invalidate()
  }

  const handleSetCover = async (portfolioItemId: string) => {
    setPortfolioError(null)
    setBusyPortfolioId(portfolioItemId)
    try {
      const res = await setCoverPortfolioItemFn({ data: { portfolioItemId } })
      setPortfolioItems((prev) =>
        prev.map((item) => ({
          ...item,
          isCover: item.id === res.coverId,
        })),
      )
      await router.invalidate()
    } catch (err) {
      setPortfolioError(
        err instanceof Error ? err.message : 'Gagal memperbarui foto cover.',
      )
    } finally {
      setBusyPortfolioId(null)
    }
  }

  const handleDeleteWork = async (portfolioItemId: string) => {
    setPortfolioError(null)
    setBusyPortfolioId(portfolioItemId)
    try {
      const res = await deletePortfolioItemFn({ data: { portfolioItemId } })
      setPortfolioItems((prev) =>
        prev
          .filter((item) => item.id !== res.deletedId)
          .map((item) =>
            res.promotedCoverId && item.id === res.promotedCoverId
              ? { ...item, isCover: true }
              : item,
          ),
      )
      await router.invalidate()
    } catch (err) {
      setPortfolioError(
        err instanceof Error ? err.message : 'Gagal menghapus karya.',
      )
    } finally {
      setBusyPortfolioId(null)
    }
  }

  const addCustomStyleTag = (
    currentStyles: string[],
    setStyles: (next: string[]) => void,
  ) => {
    const trimmed = customStyleInput.trim()
    if (!trimmed) return
    const exists = currentStyles.some(
      (entry) => entry.toLowerCase() === trimmed.toLowerCase(),
    )
    if (exists || currentStyles.length >= MAX_DESIGNER_STYLES) {
      setCustomStyleInput('')
      return
    }
    setStyles([...currentStyles, trimmed])
    setCustomStyleInput('')
  }

  return (
    <AppShell user={data.user} pathname="/profile" maxWidth="focused">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-2 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="text-xs font-bold tracking-widest text-terracotta uppercase">
              Profil Studio Desainer
            </span>
            <h1 className="mt-1 font-serif-editorial text-3xl font-normal text-foreground sm:text-4xl">
              {profile.name}
            </h1>
          </div>

          <Button
            variant="navy-outline"
            size="sm"
            render={
              <a
                href={`/designers/${profile.id}`}
                onClick={handlePublicProfileClick}
              />
            }
          >
            Lihat Profil Publik
            <ExternalLinkIcon data-icon="inline-end" />
          </Button>
        </div>

        <Card>
          <CardContent>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <Avatar size="lg">
                  {profile.avatarUrl && (
                    <AvatarImage src={profile.avatarUrl} alt={profile.name} />
                  )}
                  <AvatarFallback>
                    {getDesignerInitials(profile.name)}
                  </AvatarFallback>
                </Avatar>

                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2 rounded-full',
                          online ? 'bg-success' : 'bg-muted-foreground',
                        )}
                      />
                      {statusLabel}
                    </span>
                    <Badge variant="outline">
                      <MapPinIcon />
                      {profile.city || 'Kota belum diatur'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {data.user.email} · {formatStartingPrice(profile.startingPrice)}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRefreshingPresence}
                onClick={() => {
                  void handleRefreshPresence()
                }}
              >
                <RefreshCwIcon
                  data-icon="inline-start"
                  className={isRefreshingPresence ? 'animate-spin' : undefined}
                />
                Perbarui Status Online
              </Button>
            </div>
            {presenceError && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertTitle>Gagal memperbarui status</AlertTitle>
                <AlertDescription>{presenceError}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pengaturan Profil &amp; Spesialisasi</CardTitle>
            <CardDescription>
              Informasi ini tampil di halaman Cari serta Profil Publik agar
              calon klien memahami gaya desain dan kisaran biayamu.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                event.stopPropagation()
                void form.handleSubmit()
              }}
              className="flex flex-col gap-6"
            >
              {saveError && (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertTitle>Gagal menyimpan</AlertTitle>
                  <AlertDescription>{saveError}</AlertDescription>
                </Alert>
              )}

              {saveMessage && (
                <Alert>
                  <CheckIcon />
                  <AlertTitle>Tersimpan</AlertTitle>
                  <AlertDescription>{saveMessage}</AlertDescription>
                </Alert>
              )}

              <form.Field name="bio">
                {(field) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="designer-bio-input">Bio Studio</Label>
                    <Textarea
                      id="designer-bio-input"
                      name="bio"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      maxLength={1000}
                      placeholder="Jelaskan pendekatan desain, pengalaman ruang, dan ciri khas karyamu."
                    />
                  </div>
                )}
              </form.Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <form.Field name="city">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="designer-city-input">Kota</Label>
                      <Input
                        id="designer-city-input"
                        name="city"
                        autoComplete="address-level2"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(event) =>
                          field.handleChange(event.target.value)
                        }
                        maxLength={120}
                        placeholder="Contoh: Bandung"
                      />
                    </div>
                  )}
                </form.Field>

                <form.Field name="startingPrice">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="designer-price-input">
                        Harga Mulai (Opsional, Rp)
                      </Label>
                      <Input
                        id="designer-price-input"
                        name="startingPrice"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(event) =>
                          field.handleChange(event.target.value)
                        }
                        aria-describedby="designer-price-help"
                        placeholder="Contoh: 2500000"
                      />
                      <span
                        id="designer-price-help"
                        className="text-xs text-muted-foreground"
                      >
                        Kosongkan bila harga hanya ditentukan lewat penawaran
                        per brief.
                      </span>
                    </div>
                  )}
                </form.Field>
              </div>

              <form.Field name="styles">
                {(field) => {
                  const selectedStyles = field.state.value
                  const toggleStyle = (styleName: string) => {
                    const exists = selectedStyles.some(
                      (s) => s.toLowerCase() === styleName.toLowerCase(),
                    )
                    if (exists) {
                      field.handleChange(
                        selectedStyles.filter(
                          (s) => s.toLowerCase() !== styleName.toLowerCase(),
                        ),
                      )
                      return
                    }
                    if (selectedStyles.length >= MAX_DESIGNER_STYLES) return
                    field.handleChange([...selectedStyles, styleName])
                  }

                  const customOnly = selectedStyles.filter(
                    (s) =>
                      !DESIGN_STYLE_PRESETS.some(
                        (p) => p.toLowerCase() === s.toLowerCase(),
                      ),
                  )

                  return (
                    <fieldset className="flex flex-col gap-3">
                      <legend className="text-sm font-medium text-foreground">
                        Gaya Desain (Maksimal {MAX_DESIGNER_STYLES})
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {DESIGN_STYLE_PRESETS.map((preset) => {
                          const active = selectedStyles.some(
                            (s) => s.toLowerCase() === preset.toLowerCase(),
                          )
                          return (
                            <Button
                              key={preset}
                              type="button"
                              size="sm"
                              variant={active ? 'default' : 'outline'}
                              aria-pressed={active}
                              onClick={() => toggleStyle(preset)}
                            >
                              {preset}
                            </Button>
                          )
                        })}
                        {customOnly.map((custom) => (
                          <Button
                            key={custom}
                            type="button"
                            size="sm"
                            variant="default"
                            aria-pressed={true}
                            onClick={() => toggleStyle(custom)}
                          >
                            {custom}
                          </Button>
                        ))}
                      </div>

                      <div className="flex gap-2">
                        <Input
                          id="custom-style-input"
                          name="customStyle"
                          value={customStyleInput}
                          onChange={(event) =>
                            setCustomStyleInput(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (
                              event.key === 'Enter' &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault()
                              addCustomStyleTag(
                                selectedStyles,
                                field.handleChange,
                              )
                            }
                          }}
                          placeholder="Tambah gaya khusus, misalnya: Mid-Century"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            addCustomStyleTag(selectedStyles, field.handleChange)
                          }
                        >
                          Tambah Gaya
                        </Button>
                      </div>
                    </fieldset>
                  )
                }}
              </form.Field>

              <form.Field name="roomTypes">
                {(field) => {
                  const selectedRooms = field.state.value
                  const toggleRoom = (room: RoomCategory) => {
                    if (selectedRooms.includes(room)) {
                      field.handleChange(
                        selectedRooms.filter((item) => item !== room),
                      )
                    } else {
                      field.handleChange([...selectedRooms, room])
                    }
                  }

                  return (
                    <fieldset className="flex flex-col gap-3">
                      <legend className="text-sm font-medium text-foreground">
                        Kategori Ruangan yang Dikerjakan
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {ROOM_CATEGORIES.map((room) => {
                          const active = selectedRooms.includes(room)
                          return (
                            <Button
                              key={room}
                              type="button"
                              size="sm"
                              variant={active ? 'secondary' : 'outline'}
                              aria-pressed={active}
                              onClick={() => toggleRoom(room)}
                            >
                              {getRoomCategoryLabel(room)}
                            </Button>
                          )
                        })}
                      </div>
                    </fieldset>
                  )
                }}
              </form.Field>

              <form.Subscribe selector={(state) => [state.isSubmitting]}>
                {([isSubmitting]) => (
                  <div className="flex justify-end border-t border-border pt-4">
                    <Button type="submit" disabled={isSubmitting}>
                      {isSubmitting ? (
                        <>
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                          Menyimpan Profil...
                        </>
                      ) : (
                        'Simpan Profil Studio'
                      )}
                    </Button>
                  </div>
                )}
              </form.Subscribe>
            </form>
          </CardContent>
        </Card>

        <section
          id="portfolio"
          aria-labelledby="portfolio-section-heading"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                id="portfolio-section-heading"
                className="font-serif-editorial text-2xl font-normal text-foreground"
              >
                Karya / Portofolio
              </h2>
              <p className="text-sm text-muted-foreground">
                Karya yang kamu unggah tampil di halaman Profil Publik dan mode
                Inspirasi pada halaman Cari.
              </p>
            </div>

            <Button
              type="button"
              disabled={busyPortfolioId !== null}
              onClick={() => {
                setEditingWork(null)
                setDialogOpen(true)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              Tambah Karya
            </Button>
          </div>

          {portfolioError && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Operasi karya gagal</AlertTitle>
              <AlertDescription>{portfolioError}</AlertDescription>
            </Alert>
          )}

          {portfolioItems.length === 0 ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ImageIcon />
                </EmptyMedia>
                <EmptyTitle>Belum ada karya portofolio</EmptyTitle>
                <EmptyDescription>
                  Tambahkan minimal satu karya ruang agar calon klien bisa
                  melihat gaya desainmu.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  type="button"
                  variant="navy-outline"
                  disabled={busyPortfolioId !== null}
                  onClick={() => {
                    setEditingWork(null)
                    setDialogOpen(true)
                  }}
                >
                  <PlusIcon data-icon="inline-start" />
                  Unggah Karya Pertama
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {portfolioItems.map((item) => {
                const anyPortfolioBusy = busyPortfolioId !== null
                return (
                  <Card key={item.id} variant="media-top">
                    <AspectRatio ratio={16 / 10}>
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="size-full bg-muted object-cover"
                      />
                    </AspectRatio>

                    <CardHeader>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">
                          {getRoomCategoryLabel(item.category)}
                        </Badge>
                        {item.completionYear && (
                          <Badge variant="outline">{item.completionYear}</Badge>
                        )}
                        {item.isCover && <Badge>Foto Cover</Badge>}
                      </div>
                      <CardTitle>{item.title}</CardTitle>
                      {item.description && (
                        <CardDescription>{item.description}</CardDescription>
                      )}
                    </CardHeader>

                    <CardFooter>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={anyPortfolioBusy}
                          onClick={() => {
                            setEditingWork(item)
                            setDialogOpen(true)
                          }}
                        >
                          <PencilIcon data-icon="inline-start" />
                          Edit
                        </Button>
                        {!item.isCover && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={anyPortfolioBusy}
                            onClick={() => {
                              void handleSetCover(item.id)
                            }}
                          >
                            <StarIcon data-icon="inline-start" />
                            Jadikan Cover
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={anyPortfolioBusy}
                          onClick={() => {
                            void handleDeleteWork(item.id)
                          }}
                        >
                          <Trash2Icon data-icon="inline-start" />
                          Hapus
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
                )
              })}
            </div>
          )}
        </section>

        <ReviewsSection
          reviews={data.reviews}
          averageRating={data.averageRating}
          reviewCount={data.reviewCount}
        />

        <AccountPreferencesCard />
      </div>

      <PortfolioWorkDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingItem={editingWork}
        hasAnyExistingWork={portfolioItems.length > 0}
        onSaved={handleWorkSaved}
      />
    </AppShell>
  )
}
