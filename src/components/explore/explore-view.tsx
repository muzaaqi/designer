import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { AlertCircleIcon, BookmarkIcon, CompassIcon } from 'lucide-react'
import { hasActiveExploreFilters } from '@/lib/schema/explore'
import type { SessionUser } from '@/lib/schema/auth'
import type {
  ExploreFilters,
  ExplorePageData,
  ExploreSearchParams,
  ExploreTab,
} from '@/lib/schema/explore'
import { toggleFavoriteFn } from '@/server/functions/profile'
import { AppShell } from '@/components/layout/app-shell'
import { ExploreDesignerCard } from '@/components/explore/explore-designer-card'
import { ExploreFilterBar } from '@/components/explore/explore-filter-bar'
import { ExploreInspirationCard } from '@/components/explore/explore-inspiration-card'
import { navigateExploreHref } from '@/components/explore/explore-nav'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'

export interface ExploreViewProps {
  viewer: SessionUser | null
  data: ExplorePageData
  onUpdateSearch: (next: ExploreSearchParams) => void
}

/** 3-mode `/explore` showcase (`Desainer`, `Inspirasi`, `Favorit`) mounted inside `max-w-7xl` AppShell. */
export function ExploreView({
  viewer,
  data,
  onUpdateSearch,
}: ExploreViewProps) {
  const router = useRouter()
  const [favoriteOverrides, setFavoriteOverrides] = useState<
    Record<string, boolean>
  >({})
  const [busyFavoriteId, setBusyFavoriteId] = useState<string | null>(null)
  const [favoriteError, setFavoriteError] = useState<string | null>(null)

  const isDesignerViewer = viewer?.role === 'designer'
  const showFavoritesTab = !isDesignerViewer
  const hasFilters = hasActiveExploreFilters(data.filters)

  const handleChangeTab = (nextTab: ExploreTab) => {
    onUpdateSearch({
      ...data.filters,
      tab: nextTab,
    })
  }

  const handleUpdateFilters = (patch: Partial<ExploreFilters>) => {
    onUpdateSearch({
      ...data.filters,
      ...patch,
      tab: data.tab,
    })
  }

  const handleResetFilters = () => {
    onUpdateSearch({ tab: data.tab })
  }

  const resolveIsFavorited = (
    portfolioItemId: string,
    initialValue: boolean,
  ): boolean =>
    portfolioItemId in favoriteOverrides
      ? favoriteOverrides[portfolioItemId]
      : initialValue

  const handleToggleFavorite = async (portfolioItemId: string) => {
    if (busyFavoriteId) {
      return
    }
    setBusyFavoriteId(portfolioItemId)
    setFavoriteError(null)
    try {
      const result = await toggleFavoriteFn({
        data: { portfolioItemId },
      })
      setFavoriteOverrides((prev) => ({
        ...prev,
        [portfolioItemId]: result.favorited,
      }))
    } catch (err) {
      setFavoriteError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui daftar inspirasi favorit.',
      )
    } finally {
      setBusyFavoriteId(null)
    }
  }

  const visibleFavorites = data.favorites.filter((item) =>
    resolveIsFavorited(item.id, item.isFavorited),
  )

  return (
    <AppShell user={viewer} pathname="/explore" maxWidth="wide">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="font-serif-editorial text-3xl font-normal tracking-tight text-foreground sm:text-4xl">
            Temukan Desainer &amp; Inspirasi Ruang
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Telusuri studio interior independen berdasarkan kota, gaya desain,
            kategori ruangan, dan ulasan terverifikasi.
          </p>
        </header>

        <ExploreFilterBar
          tab={data.tab}
          filters={data.filters}
          showFavoritesTab={showFavoritesTab}
          availableCities={data.availableCities}
          availableStyles={data.availableStyles}
          onChangeTab={handleChangeTab}
          onUpdateFilters={handleUpdateFilters}
          onResetFilters={handleResetFilters}
        />

        {favoriteError && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Gagal memperbarui Favorit</AlertTitle>
            <AlertDescription>{favoriteError}</AlertDescription>
          </Alert>
        )}

        {data.tab === 'designers' &&
          (data.designers.length === 0 ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CompassIcon />
                </EmptyMedia>
                <EmptyTitle>Belum ada desainer yang sesuai</EmptyTitle>
                <EmptyDescription>
                  Coba ubah kata kunci pencarian atau longgarkan filter kota,
                  gaya, maupun rating agar lebih banyak studio muncul.
                </EmptyDescription>
              </EmptyHeader>
              {hasFilters && (
                <EmptyContent>
                  <Button variant="outline" onClick={handleResetFilters}>
                    Reset Filter
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {data.designers.map((card) => (
                <ExploreDesignerCard key={card.id} card={card} />
              ))}
            </div>
          ))}

        {data.tab === 'inspirations' &&
          (data.inspirations.length === 0 ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CompassIcon />
                </EmptyMedia>
                <EmptyTitle>Belum ada inspirasi ruang yang sesuai</EmptyTitle>
                <EmptyDescription>
                  Belum ada foto proyek yang cocok dengan kombinasi filter saat
                  ini.
                </EmptyDescription>
              </EmptyHeader>
              {hasFilters && (
                <EmptyContent>
                  <Button variant="outline" onClick={handleResetFilters}>
                    Reset Filter
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {data.inspirations.map((card) => (
                <ExploreInspirationCard
                  key={card.id}
                  card={card}
                  viewer={viewer}
                  isFavorited={resolveIsFavorited(card.id, card.isFavorited)}
                  isBusy={busyFavoriteId === card.id}
                  onToggleFavorite={(id) => {
                    void handleToggleFavorite(id)
                  }}
                />
              ))}
            </div>
          ))}

        {data.tab === 'favorites' &&
          (data.favoritesRequiresAuth ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BookmarkIcon />
                </EmptyMedia>
                <EmptyTitle>
                  Masuk untuk menyimpan dan melihat Favorit
                </EmptyTitle>
                <EmptyDescription>
                  Simpan foto inspirasi ruangan favoritmu sebagai bahan
                  referensi saat berkonsultasi dengan desainer.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  render={
                    <a
                      href="/"
                      onClick={(event) => navigateExploreHref(router, event, '/')}
                    />
                  }
                >
                  Masuk dengan Google
                </Button>
              </EmptyContent>
            </Empty>
          ) : visibleFavorites.length === 0 ? (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BookmarkIcon />
                </EmptyMedia>
                <EmptyTitle>Belum ada inspirasi favorit</EmptyTitle>
                <EmptyDescription>
                  {hasFilters
                    ? 'Tidak ada favorit yang cocok dengan filter saat ini.'
                    : 'Jelajahi galeri inspirasi dan simpan karya desainer yang sesuai dengan seleramu.'}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {hasFilters ? (
                  <Button variant="outline" onClick={handleResetFilters}>
                    Reset Filter
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => handleChangeTab('inspirations')}
                  >
                    Jelajahi Inspirasi
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleFavorites.map((card) => (
                <ExploreInspirationCard
                  key={card.id}
                  card={card}
                  viewer={viewer}
                  isFavorited={resolveIsFavorited(card.id, card.isFavorited)}
                  isBusy={busyFavoriteId === card.id}
                  onToggleFavorite={(id) => {
                    void handleToggleFavorite(id)
                  }}
                />
              ))}
            </div>
          ))}
      </div>
    </AppShell>
  )
}
