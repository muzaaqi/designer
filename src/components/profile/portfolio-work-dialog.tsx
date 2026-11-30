import { useEffect, useState } from 'react'
import { AlertCircleIcon, ImagePlusIcon, LoaderCircleIcon } from 'lucide-react'
import {
  compressImageToWebp,
  uploadFileToPresignedPutUrl,
} from '@/lib/media/image-compress'
import { MEDIA_ALLOWED_IMAGE_MIMES } from '@/lib/schema/media'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import type { RoomCategory } from '@/lib/schema/domain'
import type { PortfolioWorkItem } from '@/lib/schema/profile'
import {
  getRoomCategoryLabel,
  portfolioWorkCreateSchema,
} from '@/lib/schema/profile'
import { requestUploadUrlFn } from '@/server/functions/media'
import {
  createPortfolioItemFn,
  updatePortfolioItemFn,
} from '@/server/functions/profile'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { Textarea } from '@/components/ui/textarea'

export interface PortfolioWorkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingItem: PortfolioWorkItem | null
  hasAnyExistingWork: boolean
  onSaved: (item: PortfolioWorkItem, mode: 'create' | 'edit') => void
  onUploadImage?: (file: File) => Promise<string>
}

async function defaultUploadPortfolioImage(file: File): Promise<string> {
  const compressed = await compressImageToWebp(file, {
    maxDimension: 1600,
    quality: 0.85,
  })
  const uploadResult = await requestUploadUrlFn({
    data: {
      purpose: 'portfolio',
      fileName: compressed.file.name,
      mimeType: compressed.mimeType,
      sizeBytes: compressed.blob.size,
    },
  })

  await uploadFileToPresignedPutUrl({
    uploadUrl: uploadResult.uploadUrl,
    blob: compressed.blob,
    mimeType: compressed.mimeType,
  })

  if (!uploadResult.publicUrl) {
    throw new Error(
      'R2_PUBLIC_URL belum aktif di server sehingga tautan gambar publik belum dapat dibuat.',
    )
  }

  return uploadResult.publicUrl
}

/** Modal dialog for adding or editing portfolio works with browser WebP compression and direct R2 PUT upload. */
export function PortfolioWorkDialog({
  open,
  onOpenChange,
  editingItem,
  hasAnyExistingWork,
  onSaved,
  onUploadImage,
}: PortfolioWorkDialogProps) {
  const isEditing = editingItem !== null
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<RoomCategory>('bedroom')
  const [completionYear, setCompletionYear] = useState('')
  const [description, setDescription] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [isCover, setIsCover] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    if (editingItem) {
      setTitle(editingItem.title)
      setCategory(editingItem.category)
      setCompletionYear(
        editingItem.completionYear ? String(editingItem.completionYear) : '',
      )
      setDescription(editingItem.description ?? '')
      setImageUrl(editingItem.imageUrl)
      setIsCover(editingItem.isCover)
    } else {
      setTitle('')
      setCategory('bedroom')
      setCompletionYear(String(new Date().getUTCFullYear()))
      setDescription('')
      setImageUrl('')
      setIsCover(!hasAnyExistingWork)
    }
    setErrorMessage(null)
  }, [open, editingItem, hasAnyExistingWork])

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    if (!file) return

    const allowed: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES
    if (!allowed.includes(file.type.toLowerCase())) {
      setErrorMessage('Pilih file gambar berformat WebP, JPG, PNG, atau AVIF.')
      return
    }

    setErrorMessage(null)
    setIsUploading(true)
    try {
      const uploader = onUploadImage ?? defaultUploadPortfolioImage
      const uploadedUrl = await uploader(file)
      setImageUrl(uploadedUrl)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah foto karya ke penyimpanan R2.',
      )
    } finally {
      setIsUploading(false)
      event.target.value = ''
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isUploading || isSaving) return

    setErrorMessage(null)

    const yearTrimmed = completionYear.trim()
    let parsedYear: number | null = null
    if (yearTrimmed) {
      const num = Number(yearTrimmed)
      if (!Number.isInteger(num)) {
        setErrorMessage('Tahun pengerjaan harus berupa angka tahun yang valid.')
        return
      }
      parsedYear = num
    }

    const validation = portfolioWorkCreateSchema.safeParse({
      title: title.trim(),
      description: description.trim() || null,
      imageUrl: imageUrl.trim(),
      category,
      completionYear: parsedYear,
      isCover,
      sortOrder: editingItem?.sortOrder ?? 0,
    })

    if (!validation.success) {
      const issue = validation.error.issues[0]?.message
      setErrorMessage(
        imageUrl.trim()
          ? issue || 'Periksa kembali detail karya sebelum menyimpan.'
          : 'Unggah foto karya terlebih dahulu sebelum menyimpan.',
      )
      return
    }

    setIsSaving(true)
    try {
      if (editingItem) {
        const updated = await updatePortfolioItemFn({
          data: {
            portfolioItemId: editingItem.id,
            ...validation.data,
          },
        })
        onSaved(updated, 'edit')
      } else {
        const created = await createPortfolioItemFn({
          data: validation.data,
        })
        onSaved(created, 'create')
      }
      onOpenChange(false)
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan karya portofolio.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEditing ? 'Edit Karya Portofolio' : 'Tambah Karya Baru'}
          </DialogTitle>
          <DialogDescription>
            Foto akan dikompresi otomatis ke WebP dan diunggah langsung ke
            Cloudflare R2.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            void handleSubmit(event)
          }}
          className="flex flex-col gap-4"
        >
          {errorMessage && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Karya belum tersimpan</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="work-photo-input">
              Foto Karya (WebP / JPG / PNG)
            </Label>
            {imageUrl ? (
              <div className="overflow-hidden rounded-lg border border-border">
                <AspectRatio ratio={16 / 10}>
                  <img
                    src={imageUrl}
                    alt={title || 'Pratinjau foto karya'}
                    className="size-full bg-muted object-cover"
                  />
                </AspectRatio>
              </div>
            ) : (
              <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 text-xs text-muted-foreground">
                <ImagePlusIcon className="size-6 opacity-60" />
                <span>Belum ada foto diunggah</span>
              </div>
            )}

            <Input
              id="work-photo-input"
              name="photo"
              type="file"
              accept="image/webp,image/jpeg,image/png,image/avif"
              disabled={isUploading || isSaving}
              onChange={(event) => {
                void handleFileSelected(event)
              }}
            />
            {isUploading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <LoaderCircleIcon className="size-3.5 animate-spin" />
                Mengompresi WebP &amp; mengunggah ke R2...
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="work-title-input">Judul Karya</Label>
            <Input
              id="work-title-input"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Contoh: Kamar Tidur Japandi Dago"
              maxLength={150}
              required
              aria-invalid={errorMessage !== null && !title.trim()}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="work-category-select">Kategori Ruangan</Label>
              <Select
                name="category"
                value={category}
                items={ROOM_CATEGORIES.map((room) => ({
                  value: room,
                  label: getRoomCategoryLabel(room),
                }))}
                onValueChange={(value) => {
                  if (value) {
                    setCategory(value)
                  }
                }}
              >
                <SelectTrigger id="work-category-select" className="w-full">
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

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="work-year-input">Tahun Pengerjaan</Label>
              <Input
                id="work-year-input"
                name="completionYear"
                type="number"
                inputMode="numeric"
                min={1980}
                max={new Date().getUTCFullYear() + 1}
                value={completionYear}
                onChange={(event) => setCompletionYear(event.target.value)}
                placeholder="2025"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="work-description-input">
              Deskripsi Singkat (Opsional)
            </Label>
            <Textarea
              id="work-description-input"
              name="description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Ceritakan konsep material, tata letak, atau tantangan ruangan ini."
              maxLength={1000}
            />
          </div>

          <div className="flex items-center gap-2.5">
            <Checkbox
              id="work-cover-checkbox"
              name="isCover"
              checked={isCover}
              disabled={editingItem?.isCover === true}
              onCheckedChange={(checked) => setIsCover(checked)}
            />
            <Label htmlFor="work-cover-checkbox">
              {editingItem?.isCover
                ? 'Karya ini sedang menjadi foto cover utama profil'
                : 'Jadikan foto cover utama di profil'}
            </Label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => onOpenChange(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={isUploading || isSaving}>
              {isSaving ? (
                <>
                  <LoaderCircleIcon
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                  Menyimpan...
                </>
              ) : isEditing ? (
                'Simpan Perubahan'
              ) : (
                'Tambahkan Karya'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
