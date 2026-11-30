import { useRef } from 'react'
import {
  FileTextIcon,
  ImageIcon,
  ImagePlusIcon,
  LoaderCircleIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react'
import {
  MAX_BRIEF_ROOM_PHOTOS,
  MIN_BRIEF_ROOM_PHOTOS,
} from '@/lib/schema/brief'
import { AspectRatio } from '@/components/ui/aspect-ratio'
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
import { Label } from '@/components/ui/label'

export interface UploadedBriefMediaItem {
  objectKey: string
  fileName: string
  previewUrl: string | null
  isImage: boolean
}

export interface BriefStepMediaProps {
  roomPhotoKeys: readonly string[]
  sketchKey: string | null
  mediaMeta: Readonly<Record<string, UploadedBriefMediaItem | undefined>>
  isUploadingPhotos: boolean
  isUploadingSketch: boolean
  onUploadPhotos: (files: File[]) => Promise<void>
  onRemovePhoto: (objectKey: string) => void
  onUploadSketch: (file: File) => Promise<void>
  onRemoveSketch: () => void
}

/** Step 2: Direct R2 upload UI for >= 2 existing room photos (WebP) and optional sketch/floor plan. */
export function BriefStepMedia({
  roomPhotoKeys,
  sketchKey,
  mediaMeta,
  isUploadingPhotos,
  isUploadingSketch,
  onUploadPhotos,
  onRemovePhoto,
  onUploadSketch,
  onRemoveSketch,
}: BriefStepMediaProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const sketchInputRef = useRef<HTMLInputElement | null>(null)

  const handlePhotoFilesChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (selected.length === 0) return
    void onUploadPhotos(selected)
  }

  const handleSketchFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void onUploadSketch(file)
  }

  const sketchMeta = sketchKey ? mediaMeta[sketchKey] : undefined
  const remainingPhotoSlots = Math.max(
    0,
    MAX_BRIEF_ROOM_PHOTOS - roomPhotoKeys.length,
  )

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="brief-photos-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Label id="brief-photos-heading" htmlFor="brief-room-photos-input">
                Foto Kondisi Ruang Asli
              </Label>
              <Badge
                variant={
                  roomPhotoKeys.length >= MIN_BRIEF_ROOM_PHOTOS
                    ? 'secondary'
                    : 'outline'
                }
              >
                {roomPhotoKeys.length}/{MAX_BRIEF_ROOM_PHOTOS} foto
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Unggah minimal {MIN_BRIEF_ROOM_PHOTOS} foto dari beberapa sudut
              ruangan (JPG, PNG, WebP, atau AVIF — otomatis dikompresi ke WebP).
            </p>
          </div>

          <input
            ref={photoInputRef}
            id="brief-room-photos-input"
            type="file"
            accept="image/webp,image/jpeg,image/png,image/avif"
            multiple
            className="sr-only"
            disabled={isUploadingPhotos || remainingPhotoSlots === 0}
            onChange={handlePhotoFilesChange}
          />
          <Button
            type="button"
            variant="outline"
            disabled={isUploadingPhotos || remainingPhotoSlots === 0}
            onClick={() => photoInputRef.current?.click()}
          >
            {isUploadingPhotos ? (
              <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
            ) : (
              <ImagePlusIcon data-icon="inline-start" />
            )}
            {isUploadingPhotos ? 'Mengunggah Foto...' : 'Tambah Foto Ruang'}
          </Button>
        </div>

        {roomPhotoKeys.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {roomPhotoKeys.map((objectKey, index) => {
              const meta = mediaMeta[objectKey]
              const displayName = meta?.fileName || `Foto Ruang ${index + 1}`

              return (
                <Card key={objectKey} variant="media-top" size="sm">
                  <AspectRatio ratio={16 / 10}>
                    {meta?.previewUrl ? (
                      <img
                        src={meta.previewUrl}
                        alt={displayName}
                        className="size-full bg-muted object-cover"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center bg-muted text-muted-foreground">
                        <ImageIcon className="size-7" />
                      </div>
                    )}
                  </AspectRatio>
                  <CardHeader>
                    <CardTitle>{displayName}</CardTitle>
                    <CardDescription>
                      Tersimpan di penyimpanan privat brief
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="mt-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isUploadingPhotos}
                      onClick={() => onRemovePhoto(objectKey)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      Hapus Foto
                    </Button>
                  </CardFooter>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      <section
        aria-labelledby="brief-sketch-heading"
        className="flex flex-col gap-3 border-t border-border pt-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Label id="brief-sketch-heading" htmlFor="brief-sketch-input">
              Sketsa / Denah Ruang (Opsional)
            </Label>
            <p className="text-xs text-muted-foreground">
              Unggah foto sketsa tangan atau dokumen denah (PDF, ZIP, atau
              gambar, maksimal 25 MB).
            </p>
          </div>

          <input
            ref={sketchInputRef}
            id="brief-sketch-input"
            type="file"
            accept="image/webp,image/jpeg,image/png,image/avif,application/pdf,application/zip"
            className="sr-only"
            disabled={isUploadingSketch}
            onChange={handleSketchFileChange}
          />
          <Button
            type="button"
            variant="outline"
            disabled={isUploadingSketch}
            onClick={() => sketchInputRef.current?.click()}
          >
            {isUploadingSketch ? (
              <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
            ) : (
              <UploadIcon data-icon="inline-start" />
            )}
            {isUploadingSketch
              ? 'Mengunggah Sketsa...'
              : sketchKey
                ? 'Ganti Sketsa'
                : 'Unggah Sketsa / Denah'}
          </Button>
        </div>

        {sketchKey && (
          <Card size="sm">
            <CardContent>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <FileTextIcon className="size-5 shrink-0 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-foreground">
                      {sketchMeta?.fileName || 'Lampiran Sketsa / Denah'}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Siap dilampirkan ke Brief Card
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isUploadingSketch}
                  onClick={onRemoveSketch}
                >
                  <Trash2Icon data-icon="inline-start" />
                  Hapus Sketsa
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  )
}
