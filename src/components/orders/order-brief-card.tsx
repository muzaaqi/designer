import { FileTextIcon, ImageIcon } from 'lucide-react'
import {
  formatBriefCurrency,
  formatFloorAreaLabel,
  formatMetersLabel,
} from '@/lib/schema/brief'
import type { OrderBriefCard as OrderBriefCardData } from '@/lib/schema/orders'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export interface OrderBriefCardProps {
  brief: OrderBriefCardData
}

function formatOptionalBudget(
  min: number | null,
  max: number | null,
): string {
  if (min !== null && max !== null) {
    return `${formatBriefCurrency(min)} – ${formatBriefCurrency(max)}`
  }
  if (min !== null) {
    return `Mulai ${formatBriefCurrency(min)}`
  }
  if (max !== null) {
    return `Maksimal ${formatBriefCurrency(max)}`
  }
  return 'Tidak dicantumkan'
}

/** One-page Spatial Brief Card reading dimensions, private R2 photos/sketch, notes, and inspirations. */
export function OrderBriefCard({ brief }: OrderBriefCardProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Brief Card Ruangan</CardTitle>
          <Badge variant="secondary">
            {getRoomCategoryLabel(brief.roomCategory)}
          </Badge>
        </div>
        <CardDescription>
          Detail ukuran ruang, foto kondisi asli, sketsa opsional, dan referensi
          gaya dari klien.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-muted/30 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Dimensi Ruangan</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {formatMetersLabel(brief.lengthM)} ×{' '}
                {formatMetersLabel(brief.widthM)} ×{' '}
                {formatMetersLabel(brief.ceilingHeightM)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Luas Lantai</dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {formatFloorAreaLabel(brief.floorAreaM2)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Gaya Desain</dt>
              <dd className="font-medium text-foreground">
                {brief.stylePreference}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                Referensi Anggaran Klien
              </dt>
              <dd className="font-medium text-foreground tabular-nums">
                {formatOptionalBudget(brief.budgetMin, brief.budgetMax)}
              </dd>
            </div>
            {brief.constraintsNotes && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">
                  Catatan &amp; Kendala Ruangan
                </dt>
                <dd className="mt-0.5 whitespace-pre-line text-foreground">
                  {brief.constraintsNotes}
                </dd>
              </div>
            )}
          </dl>

          <section
            aria-labelledby="brief-card-photos-heading"
            className="flex flex-col gap-3"
          >
            <h3
              id="brief-card-photos-heading"
              className="text-sm font-medium text-foreground"
            >
              Foto Kondisi Ruang ({brief.roomPhotoKeys.length})
            </h3>
            {brief.signedPhotoUrls.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {brief.signedPhotoUrls.map((url, idx) => (
                  <Card key={url} variant="flush">
                    <AspectRatio ratio={16 / 10}>
                      <img
                        src={url}
                        alt={`Foto kondisi ruang ${idx + 1}`}
                        className="size-full bg-muted object-cover"
                      />
                    </AspectRatio>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                <ImageIcon className="size-4 shrink-0" />
                <span>
                  {brief.roomPhotoKeys.length} foto ruang tersimpan privat di R2
                  (memerlukan konfigurasi presigned R2 aktif untuk pratinjau).
                </span>
              </div>
            )}
          </section>

          {brief.sketchKey && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2.5 text-sm">
                <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="font-medium text-foreground">
                  Lampiran Sketsa / Denah Ruang
                </span>
              </div>
              {brief.signedSketchUrl ? (
                <a
                  href={brief.signedSketchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  Buka Sketsa / Denah
                </a>
              ) : (
                <Badge variant="outline">Tautan privat belum aktif</Badge>
              )}
            </section>
          )}

          {brief.inspirationUrls.length > 0 && (
            <section
              aria-labelledby="brief-card-inspirations-heading"
              className="flex flex-col gap-3"
            >
              <h3
                id="brief-card-inspirations-heading"
                className="text-sm font-medium text-foreground"
              >
                Referensi Inspirasi Favorit ({brief.inspirationUrls.length})
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {brief.inspirationUrls.map((url, idx) => (
                  <Card key={url} variant="flush">
                    <AspectRatio ratio={16 / 10}>
                      <img
                        src={url}
                        alt={`Inspirasi desain ${idx + 1}`}
                        className="size-full bg-muted object-cover"
                      />
                    </AspectRatio>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
