import { useEffect, useState } from 'react'
import { RotateCcwIcon, SearchIcon } from 'lucide-react'
import {
  EXPLORE_PRICE_RANGES,
  EXPLORE_RATING_OPTIONS,
  hasActiveExploreFilters,
  resolvePriceRangeKey,
} from '@/lib/schema/explore'
import type {
  ExploreFilters,
  ExplorePriceRangeOption,
  ExploreTab,
} from '@/lib/schema/explore'
import type { RoomCategory } from '@/lib/schema/domain'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import {
  DESIGN_STYLE_PRESETS,
  getRoomCategoryLabel,
} from '@/lib/schema/profile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

export interface ExploreFilterBarProps {
  tab: ExploreTab
  filters: ExploreFilters
  showFavoritesTab: boolean
  availableCities: readonly string[]
  availableStyles: readonly string[]
  onChangeTab: (tab: ExploreTab) => void
  onUpdateFilters: (next: Partial<ExploreFilters>) => void
  onResetFilters: () => void
}

function mergeDistinctOptions(
  primary: readonly string[],
  secondary: readonly string[],
  selected?: string,
): string[] {
  const seen = new Map<string, string>()
  for (const candidate of [...primary, ...secondary, selected ?? '']) {
    const clean = candidate.trim()
    if (!clean) continue
    const lower = clean.toLowerCase()
    if (!seen.has(lower)) {
      seen.set(lower, clean)
    }
  }
  return Array.from(seen.values())
}

const SELECT_CLASS_NAME =
  'flex h-9 w-full rounded-md border border-input bg-popover px-3 py-1 text-base text-popover-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm'

/** Sub-navigation tabs (`Desainer`, `Inspirasi`, `Favorit`) and multi-facet search controls. */
export function ExploreFilterBar({
  tab,
  filters,
  showFavoritesTab,
  availableCities,
  availableStyles,
  onChangeTab,
  onUpdateFilters,
  onResetFilters,
}: ExploreFilterBarProps) {
  const [searchDraft, setSearchDraft] = useState(filters.q ?? '')

  useEffect(() => {
    setSearchDraft(filters.q ?? '')
  }, [filters.q])

  const styleOptions = mergeDistinctOptions(
    DESIGN_STYLE_PRESETS,
    availableStyles,
    filters.style,
  )
  const cityOptions = mergeDistinctOptions(availableCities, [], filters.city)
  const activePriceKey = resolvePriceRangeKey(
    filters.minPrice,
    filters.maxPrice,
  )
  const hasFilters = hasActiveExploreFilters(filters)

  const tabItems: readonly { id: ExploreTab; label: string }[] = showFavoritesTab
    ? [
        { id: 'designers', label: 'Desainer' },
        { id: 'inspirations', label: 'Inspirasi' },
        { id: 'favorites', label: 'Favorit' },
      ]
    : [
        { id: 'designers', label: 'Desainer' },
        { id: 'inspirations', label: 'Inspirasi' },
      ]

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const clean = searchDraft.trim()
    onUpdateFilters({ q: clean || undefined })
  }

  const handlePriceRangeChange = (
    key: ExplorePriceRangeOption['key'],
  ): void => {
    const range = EXPLORE_PRICE_RANGES.find((item) => item.key === key)
    onUpdateFilters({
      minPrice: range?.minPrice,
      maxPrice: range?.maxPrice,
    })
  }

  return (
    <div className="flex flex-col gap-5 rounded-xl border border-border bg-card p-4 sm:p-5">
      <nav
        aria-label="Kategori penelusuran"
        className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
      >
        {tabItems.map((item) => {
          const isActive = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChangeTab(item.id)}
              className={cn(
                'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {item.label}
            </button>
          )
        })}
      </nav>

      <search className="flex flex-col gap-4">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <div className="flex flex-1 items-center gap-2">
            <Label htmlFor="explore-search-input" className="sr-only">
              Cari nama desainer, gaya, atau kota
            </Label>
            <Input
              id="explore-search-input"
              name="q"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Cari nama desainer, gaya, atau kota..."
            />
          </div>
          <Button type="submit">
            <SearchIcon data-icon="inline-start" />
            Cari
          </Button>
        </form>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="explore-filter-room">Kategori Ruangan</Label>
            <select
              id="explore-filter-room"
              name="room"
              value={filters.room ?? ''}
              onChange={(event) => {
                const value = event.target.value as RoomCategory | ''
                onUpdateFilters({ room: value || undefined })
              }}
              className={SELECT_CLASS_NAME}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Semua Ruangan
              </option>
              {ROOM_CATEGORIES.map((room) => (
                <option
                  key={room}
                  value={room}
                  className="bg-popover text-popover-foreground"
                >
                  {getRoomCategoryLabel(room)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="explore-filter-style">Gaya Desain</Label>
            <select
              id="explore-filter-style"
              name="style"
              value={filters.style ?? ''}
              onChange={(event) =>
                onUpdateFilters({ style: event.target.value || undefined })
              }
              className={SELECT_CLASS_NAME}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Semua Gaya
              </option>
              {styleOptions.map((style) => (
                <option
                  key={style}
                  value={style}
                  className="bg-popover text-popover-foreground"
                >
                  {style}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="explore-filter-city">Kota</Label>
            <select
              id="explore-filter-city"
              name="city"
              value={filters.city ?? ''}
              onChange={(event) =>
                onUpdateFilters({ city: event.target.value || undefined })
              }
              className={SELECT_CLASS_NAME}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Semua Kota
              </option>
              {cityOptions.map((city) => (
                <option
                  key={city}
                  value={city}
                  className="bg-popover text-popover-foreground"
                >
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="explore-filter-price">Rentang Harga Awal</Label>
            <select
              id="explore-filter-price"
              name="priceRange"
              value={activePriceKey}
              onChange={(event) =>
                handlePriceRangeChange(
                  event.target.value as ExplorePriceRangeOption['key'],
                )
              }
              className={SELECT_CLASS_NAME}
            >
              {EXPLORE_PRICE_RANGES.map((range) => (
                <option
                  key={range.key}
                  value={range.key}
                  className="bg-popover text-popover-foreground"
                >
                  {range.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="explore-filter-rating">Rating Minimum</Label>
            <select
              id="explore-filter-rating"
              name="minRating"
              value={filters.minRating ? String(filters.minRating) : ''}
              onChange={(event) => {
                const raw = event.target.value
                onUpdateFilters({
                  minRating: raw ? Number(raw) : undefined,
                })
              }}
              className={SELECT_CLASS_NAME}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Semua Rating
              </option>
              {EXPLORE_RATING_OPTIONS.map((rating) => (
                <option
                  key={rating}
                  value={String(rating)}
                  className="bg-popover text-popover-foreground"
                >
                  Minimal {rating.toFixed(1)} bintang
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
          <div className="flex items-center gap-2">
            <input
              id="explore-online-only"
              type="checkbox"
              checked={filters.onlineOnly === true}
              onChange={(event) =>
                onUpdateFilters({
                  onlineOnly: event.target.checked ? true : undefined,
                })
              }
              className="size-4 rounded border border-input accent-primary"
            />
            <Label htmlFor="explore-online-only">Hanya desainer online</Label>
          </div>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
            >
              <RotateCcwIcon data-icon="inline-start" />
              Reset Filter
            </Button>
          )}
        </div>
      </search>
    </div>
  )
}
