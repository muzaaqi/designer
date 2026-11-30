import { useEffect, useState } from 'react'
import { RulerIcon } from 'lucide-react'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import type { RoomCategory } from '@/lib/schema/domain'
import {
  calculateFloorAreaM2,
  formatFloorAreaLabel,
  formatMetersLabel,
} from '@/lib/schema/brief'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import { Card, CardContent } from '@/components/ui/card'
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

export interface BriefStepRoomProps {
  roomCategory: RoomCategory
  lengthM: number
  widthM: number
  ceilingHeightM: number
  onChangeRoomCategory: (category: RoomCategory) => void
  onChangeDimension: (
    field: 'lengthM' | 'widthM' | 'ceilingHeightM',
    value: number,
  ) => void
}

function parseDimensionValue(raw: string): number {
  const cleaned = raw.trim().replace(',', '.')
  if (!cleaned) return 0
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function formatDraftFromProp(value: number): string {
  return Number.isFinite(value) && value > 0 ? String(value) : ''
}

/** Step 1: Captures room category and physical dimensions (m) with live floor area (`m²`). */
export function BriefStepRoom({
  roomCategory,
  lengthM,
  widthM,
  ceilingHeightM,
  onChangeRoomCategory,
  onChangeDimension,
}: BriefStepRoomProps) {
  const [drafts, setDrafts] = useState({
    lengthM: formatDraftFromProp(lengthM),
    widthM: formatDraftFromProp(widthM),
    ceilingHeightM: formatDraftFromProp(ceilingHeightM),
  })

  useEffect(() => {
    setDrafts((prev) => ({
      lengthM:
        parseDimensionValue(prev.lengthM) === lengthM
          ? prev.lengthM
          : formatDraftFromProp(lengthM),
      widthM:
        parseDimensionValue(prev.widthM) === widthM
          ? prev.widthM
          : formatDraftFromProp(widthM),
      ceilingHeightM:
        parseDimensionValue(prev.ceilingHeightM) === ceilingHeightM
          ? prev.ceilingHeightM
          : formatDraftFromProp(ceilingHeightM),
    }))
  }, [lengthM, widthM, ceilingHeightM])

  const handleDimensionInput = (
    field: 'lengthM' | 'widthM' | 'ceilingHeightM',
    rawValue: string,
  ) => {
    setDrafts((prev) => ({ ...prev, [field]: rawValue }))
    onChangeDimension(field, parseDimensionValue(rawValue))
  }

  const floorAreaM2 = calculateFloorAreaM2(lengthM, widthM)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-room-category">Kategori Ruangan</Label>
        <Select
          name="roomCategory"
          value={roomCategory}
          items={ROOM_CATEGORIES.map((room) => ({
            value: room,
            label: getRoomCategoryLabel(room),
          }))}
          onValueChange={(value) => {
            if (value) {
              onChangeRoomCategory(value)
            }
          }}
        >
          <SelectTrigger id="brief-room-category" className="w-full">
            <SelectValue placeholder="Pilih kategori ruangan" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {ROOM_CATEGORIES.map((room) => (
                <SelectItem key={room} value={room}>
                  {getRoomCategoryLabel(room)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="brief-length-m">Panjang (m)</Label>
          <Input
            id="brief-length-m"
            name="lengthM"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.5"
            max="100"
            value={drafts.lengthM}
            onChange={(event) =>
              handleDimensionInput('lengthM', event.target.value)
            }
            placeholder="Contoh: 3.5"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="brief-width-m">Lebar (m)</Label>
          <Input
            id="brief-width-m"
            name="widthM"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.5"
            max="100"
            value={drafts.widthM}
            onChange={(event) =>
              handleDimensionInput('widthM', event.target.value)
            }
            placeholder="Contoh: 4.2"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="brief-ceiling-m">Tinggi Plafon (m)</Label>
          <Input
            id="brief-ceiling-m"
            name="ceilingHeightM"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="1.5"
            max="20"
            value={drafts.ceilingHeightM}
            onChange={(event) =>
              handleDimensionInput('ceilingHeightM', event.target.value)
            }
            placeholder="Contoh: 3.0"
            required
          />
        </div>
      </div>

      <Card size="sm" tone="beige">
        <CardContent>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <RulerIcon className="size-4 shrink-0" />
              <div className="flex flex-col">
                <span className="text-xs font-medium">
                  Luas Lantai Otomatis
                </span>
                <span className="text-xs opacity-80 tabular-nums">
                  {formatMetersLabel(lengthM)} × {formatMetersLabel(widthM)} (plafon{' '}
                  {formatMetersLabel(ceilingHeightM)})
                </span>
              </div>
            </div>
            <span className="text-xl font-semibold tabular-nums">
              {formatFloorAreaLabel(floorAreaM2)}
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
