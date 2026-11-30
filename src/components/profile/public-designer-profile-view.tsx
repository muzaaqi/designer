import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  ArrowRightIcon,
  BookmarkIcon,
  CompassIcon,
  MapPinIcon,
  PencilIcon,
  RefreshCwIcon,
  StarIcon,
} from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import { formatStartingPrice } from '@/lib/schema/landing'
import type { PublicDesignerProfileData } from '@/lib/schema/profile'
import {
  formatLastSeenLabel,
  getRoomCategoryLabel,
  isDesignerOnline,
} from '@/lib/schema/profile'
import { toggleFavoriteFn } from '@/server/functions/profile'
import { AppShell } from '@/components/layout/app-shell'
import { ReviewsSection } from '@/components/profile/reviews-section'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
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
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

interface PublicDesignerProfileViewProps {
  designerId: string
  viewer: SessionUser | null
  data: PublicDesignerProfileData | null
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** Pending skeleton mirroring the `max-w-7xl` public designer showcase layout. */
export function PublicDesignerSkeleton() {
  return (
    <AppShell user={null} pathname="/designers/loading" maxWidth="wide">
      <div
        aria-busy="true"
        aria-label="Sedang memuat profil desainer"
        className="flex flex-col gap-8"
      >
        <Skeleton className="h-44 w-full" />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    </AppShell>
  )
}

/** Resilient error boundary inside `max-w-7xl` layout for `/designers/$designerId`. */
export function PublicDesignerErrorBoundary({
  error,
  reset,
}: {
  error: unknown
  reset?: () => void
}) {
  const router = useRouter()

  if (error) {
    console.error('Public designer profile route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/designers/error" maxWidth="wide">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Profil desainer belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Ada gangguan sementara saat mengambil profil dan karya desainer ini.
          Coba muat ulang sebentar lagi.
        </AlertDescription>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={handleRetry}>
            <RefreshCwIcon data-icon="inline-start" />
            Coba Lagi
          </Button>
        </AlertAction>
      </Alert>
    </AppShell>
  )
}

/** Public `/designers/$designerId` gallery showcase (`FR-05`–`FR-06`) without `BottomNavigation`. */
export function PublicDesignerProfileView({
  designerId,
  viewer,
  data,
}: PublicDesignerProfileViewProps) {
  const router = useRouter()
  const [favoriteOverrides, setFavoriteOverrides] = useState<
    Record<string, boolean>
  >({})
  const [busyFavoriteId, setBusyFavoriteId] = useState<string | null>(null)
  const [favoriteError, setFavoriteError] = useState<string | null>(null)

  const handleSpaNav = (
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

  if (!data) {
    return (
      <AppShell
        user={viewer}
        pathname={`/designers/${designerId}`}
        maxWidth="wide"
      >
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CompassIcon />
            </EmptyMedia>
            <EmptyTitle>Profil desainer tidak ditemukan</EmptyTitle>
            <EmptyDescription>
              Profil yang kamu buka mungkin sudah tidak tersedia atau belum
              melengkapi akun sebagai desainer.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="navy-outline"
              render={
                <a href="/" onClick={(event) => handleSpaNav(event, '/')} />
              }
            >
              Kembali ke Beranda
            </Button>
          </EmptyContent>
        </Empty>
      </AppShell>
    )
  }

  const { profile, portfolioItems, reviews, averageRating, reviewCount } = data
  const online = isDesignerOnline(profile.lastSeenAt)
  const statusLabel = formatLastSeenLabel(profile.lastSeenAt)
  const isOwnDesignerProfile =
    viewer?.role === 'designer' && viewer.id === profile.userId
  const isDesignerViewer = viewer?.role === 'designer'

  const handleToggleFavorite = async (portfolioItemId: string) => {
    setFavoriteError(null)
    setBusyFavoriteId(portfolioItemId)
    try {
      const result = await toggleFavoriteFn({ data: { portfolioItemId } })
      setFavoriteOverrides((prev) => ({
        ...prev,
        [portfolioItemId]: result.favorited,
      }))
    } catch (err) {
      setFavoriteError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui status Favorit karya.',
      )
    } finally {
      setBusyFavoriteId(null)
    }
  }

  return (
    <AppShell
      user={viewer}
      pathname={`/designers/${designerId}`}
      maxWidth="wide"
    >
      <div className="flex flex-col gap-10">
        <Card>
          <CardContent>
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <Avatar size="lg">
                  {profile.avatarUrl && (
                    <AvatarImage src={profile.avatarUrl} alt={profile.name} />
                  )}
                  <AvatarFallback>{getInitials(profile.name)}</AvatarFallback>
                </Avatar>

                <div className="flex flex-col gap-3">
                  <div>
                    <span className="text-xs font-bold tracking-widest text-terracotta uppercase">
                      Profil Desainer Interior
                    </span>
                    <h1 className="mt-1 font-serif-editorial text-3xl font-normal text-foreground sm:text-4xl">
                      {profile.name}
                    </h1>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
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
                      {profile.city || 'Indonesia'}
                    </Badge>

                    {reviewCount > 0 && averageRating !== null ? (
                      <Badge variant="secondary">
                        <StarIcon className="fill-warning text-warning" />
                        {averageRating.toFixed(1)} ({reviewCount} ulasan)
                      </Badge>
                    ) : (
                      <Badge variant="outline">Belum ada ulasan</Badge>
                    )}
                  </div>

                  <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    {profile.bio ||
                      'Desainer interior lepas untuk penataan rumah, apartemen, dan ruang kerja.'}
                  </p>

                  {(profile.styles.length > 0 ||
                    profile.roomTypes.length > 0) && (
                    <div className="flex flex-wrap gap-1.5">
                      {profile.styles.map((styleTag) => (
                        <Badge key={styleTag} variant="secondary">
                          {styleTag}
                        </Badge>
                      ))}
                      {profile.roomTypes.map((room) => (
                        <Badge key={room} variant="outline">
                          {getRoomCategoryLabel(room)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-col gap-3 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                <div>
                  <span className="text-xs text-muted-foreground">
                    Estimasi biaya
                  </span>
                  <p className="mt-0.5 text-base font-semibold text-foreground tabular-nums">
                    {formatStartingPrice(profile.startingPrice)}
                  </p>
                </div>

                {isOwnDesignerProfile ? (
                  <Button
                    variant="navy-outline"
                    render={
                      <a
                        href="/profile"
                        onClick={(event) => handleSpaNav(event, '/profile')}
                      />
                    }
                  >
                    <PencilIcon data-icon="inline-start" />
                    Edit di Profil Saya
                  </Button>
                ) : (
                  !isDesignerViewer && (
                    <Button
                      size="lg"
                      render={
                        <a
                          href={`/apply/${profile.id}`}
                          onClick={(event) =>
                            handleSpaNav(event, `/apply/${profile.id}`)
                          }
                        />
                      }
                    >
                      Ajukan Desain
                      <ArrowRightIcon data-icon="inline-end" />
                    </Button>
                  )
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <section
          aria-labelledby="public-portfolio-heading"
          className="flex flex-col gap-5"
        >
          <div>
            <h2
              id="public-portfolio-heading"
              className="font-serif-editorial text-2xl font-normal text-foreground sm:text-3xl"
            >
              Karya / Portofolio
            </h2>
            <p className="text-sm text-muted-foreground">
              {portfolioItems.length > 0
                ? `${portfolioItems.length} proyek ruang yang pernah dikerjakan`
                : 'Desainer belum mengunggah foto karya ruang.'}
            </p>
          </div>

          {favoriteError && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Gagal menyimpan Favorit</AlertTitle>
              <AlertDescription>{favoriteError}</AlertDescription>
            </Alert>
          )}

          {portfolioItems.length === 0 ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CompassIcon />
                </EmptyMedia>
                <EmptyTitle>Belum ada karya portofolio</EmptyTitle>
                <EmptyDescription>
                  Kamu masih dapat mengirim brief ruangan langsung agar
                  desainer memahami kebutuhan dan gayamu.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {portfolioItems.map((item) => {
                const isFavorited =
                  item.id in favoriteOverrides
                    ? favoriteOverrides[item.id]
                    : (item.isFavorited ?? false)
                const isBusy = busyFavoriteId === item.id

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
                      </div>
                      <CardTitle>{item.title}</CardTitle>
                      {item.description && (
                        <CardDescription>{item.description}</CardDescription>
                      )}
                    </CardHeader>

                    {!isDesignerViewer && (
                      <CardFooter className="mt-auto">
                        {viewer?.role === 'client' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant={isFavorited ? 'default' : 'outline'}
                            disabled={isBusy}
                            aria-pressed={isFavorited}
                            onClick={() => {
                              void handleToggleFavorite(item.id)
                            }}
                          >
                            <BookmarkIcon data-icon="inline-start" />
                            {isFavorited ? 'Tersimpan' : 'Simpan Favorit'}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            render={
                              <a
                                href="/"
                                onClick={(event) => handleSpaNav(event, '/')}
                              />
                            }
                          >
                            <BookmarkIcon data-icon="inline-start" />
                            Masuk untuk simpan
                          </Button>
                        )}
                      </CardFooter>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
        </section>

        <ReviewsSection
          reviews={reviews}
          averageRating={averageRating}
          reviewCount={reviewCount}
        />
      </div>
    </AppShell>
  )
}
