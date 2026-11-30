import {
  calculateFloorAreaM2,
  formatBriefCurrency,
  formatFloorAreaLabel,
  formatMetersLabel,
} from '@/lib/schema/brief'
import type { BriefFormValues } from '@/lib/schema/brief'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export interface BriefCardPreviewProps {
  designerName: string
  values: BriefFormValues
}

function formatOptionalBudgetRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string {
  if (min !== null && min !== undefined && max !== null && max !== undefined) {
    return `${formatBriefCurrency(min)} – ${formatBriefCurrency(max)}`
  }
  if (min !== null && min !== undefined) {
    return `Mulai ${formatBriefCurrency(min)}`
  }
  if (max !== null && max !== undefined) {
    return `Maksimal ${formatBriefCurrency(max)}`
  }
  return 'Belum ditentukan (menunggu penawaran desainer)'
}

/** One-page structured Brief Card summary compiled before Client submits the application (`FR-08`). */
export function BriefCardPreview({
  designerName,
  values,
}: BriefCardPreviewProps) {
  const floorAreaM2 = calculateFloorAreaM2(values.lengthM, values.widthM)

  return (
    <Card size="sm" tone="beige">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Ringkasan Brief Card</CardTitle>
          <Badge variant="outline">
            {getRoomCategoryLabel(values.roomCategory)}
          </Badge>
        </div>
        <CardDescription>
          Kartu brief ini akan diterima oleh {designerName} sebelum mengirimkan
          penawaran harga dan durasi kerja.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Dimensi Ruangan</dt>
            <dd className="font-medium text-foreground tabular-nums">
              {formatMetersLabel(values.lengthM)} ×{' '}
              {formatMetersLabel(values.widthM)} ×{' '}
              {formatMetersLabel(values.ceilingHeightM)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Luas Lantai</dt>
            <dd className="font-semibold text-foreground tabular-nums">
              {formatFloorAreaLabel(floorAreaM2)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Foto &amp; Sketsa</dt>
            <dd className="font-medium text-foreground">
              {values.roomPhotoKeys.length} foto ruangan
              {values.sketchKey ? ' · 1 sketsa/denah' : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Gaya Desain</dt>
            <dd className="font-medium text-foreground">
              {values.stylePreference.trim() || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">
              Referensi Anggaran
            </dt>
            <dd className="font-medium text-foreground tabular-nums">
              {formatOptionalBudgetRange(values.budgetMin, values.budgetMax)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">
              Inspirasi Terlampir
            </dt>
            <dd className="font-medium text-foreground">
              {values.inspirationUrls.length > 0
                ? `${values.inspirationUrls.length} foto referensi Favorit`
                : 'Tidak ada lampiran favorit'}
            </dd>
          </div>
          {values.constraintsNotes && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">
                Catatan &amp; Kendala
              </dt>
              <dd className="whitespace-pre-line text-foreground">
                {values.constraintsNotes}
              </dd>
            </div>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}
