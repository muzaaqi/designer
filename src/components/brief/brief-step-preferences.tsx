import { BookmarkIcon, CheckIcon } from 'lucide-react'
import {
  MAX_BRIEF_BUDGET_IDR,
  MAX_BRIEF_INSPIRATIONS,
} from '@/lib/schema/brief'
import type {
  BriefFavoriteOption,
  BriefFormValues,
} from '@/lib/schema/brief'
import {
  DESIGN_STYLE_PRESETS,
  getRoomCategoryLabel,
} from '@/lib/schema/profile'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export interface BriefStepPreferencesProps {
  values: BriefFormValues
  savedFavorites: readonly BriefFavoriteOption[]
  onChangeStylePreference: (style: string) => void
  onChangeBudgetMin: (value: number | null) => void
  onChangeBudgetMax: (value: number | null) => void
  onChangeConstraintsNotes: (notes: string | null) => void
  onToggleInspirationUrl: (imageUrl: string) => void
}

function parseOptionalRupiah(raw: string): number | null {
  const cleaned = raw.trim()
  if (!cleaned) return null
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.trunc(parsed)
}

/** Step 3: Captures style preference, optional budget range, room notes, and saved Favorite inspirations. */
export function BriefStepPreferences({
  values,
  savedFavorites,
  onChangeStylePreference,
  onChangeBudgetMin,
  onChangeBudgetMax,
  onChangeConstraintsNotes,
  onToggleInspirationUrl,
}: BriefStepPreferencesProps) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Label htmlFor="brief-style-preference">Gaya Desain Pilihan</Label>
        <div className="flex flex-wrap gap-1.5">
          {DESIGN_STYLE_PRESETS.map((preset) => {
            const isSelected =
              values.stylePreference.trim().toLowerCase() ===
              preset.toLowerCase()
            return (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant={isSelected ? 'default' : 'outline'}
                aria-pressed={isSelected}
                onClick={() => onChangeStylePreference(preset)}
              >
                {preset}
              </Button>
            )
          })}
        </div>
        <Input
          id="brief-style-preference"
          name="stylePreference"
          type="text"
          value={values.stylePreference}
          onChange={(event) => onChangeStylePreference(event.target.value)}
          placeholder="Contoh: Japandi hangat dengan aksen kayu natural"
          maxLength={120}
          required
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="brief-budget-min">
              Rentang Anggaran Minimal (Opsional, Rp)
            </Label>
            <Input
              id="brief-budget-min"
              name="budgetMin"
              type="number"
              min="0"
              max={MAX_BRIEF_BUDGET_IDR}
              step="50000"
              value={values.budgetMin !== null ? String(values.budgetMin) : ''}
              onChange={(event) =>
                onChangeBudgetMin(parseOptionalRupiah(event.target.value))
              }
              placeholder="Contoh: 2000000"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="brief-budget-max">
              Rentang Anggaran Maksimal (Opsional, Rp)
            </Label>
            <Input
              id="brief-budget-max"
              name="budgetMax"
              type="number"
              min="0"
              max={MAX_BRIEF_BUDGET_IDR}
              step="50000"
              value={values.budgetMax !== null ? String(values.budgetMax) : ''}
              onChange={(event) =>
                onChangeBudgetMax(parseOptionalRupiah(event.target.value))
              }
              placeholder="Contoh: 5000000"
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Anggaran bersifat opsional sebagai referensi awal. Harga penawaran
          final tetap ditentukan oleh desainer setelah meninjau Brief Card kamu.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-constraints-notes">
          Catatan &amp; Kendala Ruangan (Opsional)
        </Label>
        <Textarea
          id="brief-constraints-notes"
          name="constraintsNotes"
          rows={4}
          maxLength={2000}
          value={values.constraintsNotes ?? ''}
          onChange={(event) => {
            const raw = event.target.value
            onChangeConstraintsNotes(raw.trim() ? raw : null)
          }}
          placeholder="Ceritakan kebutuhan aktivitas ruang, posisi jendela/pintu yang tidak bisa diubah, atau preferensi material."
        />
      </div>

      <section
        aria-labelledby="brief-favorites-heading"
        className="flex flex-col gap-3 border-t border-border pt-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <BookmarkIcon className="size-4 text-muted-foreground" />
              <h3
                id="brief-favorites-heading"
                className="text-sm font-medium text-foreground"
              >
                Lampirkan Inspirasi dari Favorit (Opsional)
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Pilih maksimal {MAX_BRIEF_INSPIRATIONS} karya tersimpan sebagai
              referensi visual untuk desainer.
            </p>
          </div>
          {values.inspirationUrls.length > 0 && (
            <Badge variant="secondary">
              {values.inspirationUrls.length} dipilih
            </Badge>
          )}
        </div>

        {savedFavorites.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
            Belum ada karya tersimpan di tab Favorit. Kamu tetap bisa mengirim
            brief ini atau menyimpan inspirasi terlebih dahulu dari halaman
            Cari.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {savedFavorites.map((item) => {
              const isSelected = values.inspirationUrls.includes(item.imageUrl)
              const atLimit =
                !isSelected &&
                values.inspirationUrls.length >= MAX_BRIEF_INSPIRATIONS

              return (
                <Card key={item.id} variant="media-top" size="sm">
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
                    </div>
                    <CardTitle>{item.title}</CardTitle>
                    <CardDescription>oleh {item.designerName}</CardDescription>
                  </CardHeader>
                  <CardFooter className="mt-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? 'default' : 'outline'}
                      aria-pressed={isSelected}
                      disabled={atLimit}
                      onClick={() => onToggleInspirationUrl(item.imageUrl)}
                    >
                      {isSelected ? (
                        <CheckIcon data-icon="inline-start" />
                      ) : (
                        <BookmarkIcon data-icon="inline-start" />
                      )}
                      {isSelected
                        ? 'Dipilih untuk Brief'
                        : 'Pilih sebagai Referensi'}
                    </Button>
                  </CardFooter>
                </Card>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
