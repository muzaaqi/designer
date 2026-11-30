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
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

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

interface SelectOptionItem {
  value: string
  label: string
}

const ALL_OPTION_VALUE = '__all__'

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

function ExploreFacetSelect({
  id,
  name,
  label,
  value,
  items,
  onValueChange,
}: {
  id: string
  name: string
  label: string
  value: string
  items: readonly SelectOptionItem[]
  onValueChange: (value: string) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        name={name}
        value={value}
        items={[...items]}
        onValueChange={(nextValue) => {
          if (nextValue) {
            onValueChange(nextValue)
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}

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

  const roomItems: SelectOptionItem[] = [
    { value: ALL_OPTION_VALUE, label: 'Semua Ruangan' },
    ...ROOM_CATEGORIES.map((room) => ({
      value: room,
      label: getRoomCategoryLabel(room),
    })),
  ]

  const styleItems: SelectOptionItem[] = [
    { value: ALL_OPTION_VALUE, label: 'Semua Gaya' },
    ...styleOptions.map((style) => ({ value: style, label: style })),
  ]

  const cityItems: SelectOptionItem[] = [
    { value: ALL_OPTION_VALUE, label: 'Semua Kota' },
    ...cityOptions.map((city) => ({ value: city, label: city })),
  ]

  const priceItems: SelectOptionItem[] = EXPLORE_PRICE_RANGES.map((range) => ({
    value: range.key,
    label: range.label,
  }))

  const ratingItems: SelectOptionItem[] = [
    { value: ALL_OPTION_VALUE, label: 'Semua Rating' },
    ...EXPLORE_RATING_OPTIONS.map((rating) => ({
      value: String(rating),
      label: `Minimal ${rating.toFixed(1)} bintang`,
    })),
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
        className="overflow-x-auto border-b border-border pb-3"
      >
        <Tabs
          value={tab}
          onValueChange={(nextTab) => onChangeTab(nextTab as ExploreTab)}
        >
          <TabsList>
            {tabItems.map((item) => (
              <TabsTrigger key={item.id} value={item.id}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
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
          <ExploreFacetSelect
            id="explore-filter-room"
            name="room"
            label="Kategori Ruangan"
            value={filters.room ?? ALL_OPTION_VALUE}
            items={roomItems}
            onValueChange={(val) =>
              onUpdateFilters({
                room:
                  val === ALL_OPTION_VALUE
                    ? undefined
                    : (val as RoomCategory),
              })
            }
          />

          <ExploreFacetSelect
            id="explore-filter-style"
            name="style"
            label="Gaya Desain"
            value={filters.style ?? ALL_OPTION_VALUE}
            items={styleItems}
            onValueChange={(val) =>
              onUpdateFilters({
                style: val === ALL_OPTION_VALUE ? undefined : val,
              })
            }
          />

          <ExploreFacetSelect
            id="explore-filter-city"
            name="city"
            label="Kota"
            value={filters.city ?? ALL_OPTION_VALUE}
            items={cityItems}
            onValueChange={(val) =>
              onUpdateFilters({
                city: val === ALL_OPTION_VALUE ? undefined : val,
              })
            }
          />

          <ExploreFacetSelect
            id="explore-filter-price"
            name="priceRange"
            label="Rentang Harga Awal"
            value={activePriceKey}
            items={priceItems}
            onValueChange={(val) =>
              handlePriceRangeChange(val as ExplorePriceRangeOption['key'])
            }
          />

          <ExploreFacetSelect
            id="explore-filter-rating"
            name="minRating"
            label="Rating Minimum"
            value={
              filters.minRating ? String(filters.minRating) : ALL_OPTION_VALUE
            }
            items={ratingItems}
            onValueChange={(val) =>
              onUpdateFilters({
                minRating: val === ALL_OPTION_VALUE ? undefined : Number(val),
              })
            }
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id="explore-online-only"
              checked={filters.onlineOnly === true}
              onCheckedChange={(checked) =>
                onUpdateFilters({
                  onlineOnly: checked ? true : undefined,
                })
              }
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
