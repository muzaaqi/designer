import { useEffect, useRef, useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CompassIcon,
  LoaderCircleIcon,
  MapPinIcon,
  SendIcon,
} from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import {
  MAX_BRIEF_INSPIRATIONS,
  MAX_BRIEF_ROOM_PHOTOS,
  validateBriefStep,
} from '@/lib/schema/brief'
import type {
  BriefBuilderInitData,
  BriefFormValues,
} from '@/lib/schema/brief'
import {
  compressImageToWebp,
  uploadFileToPresignedPutUrl,
} from '@/lib/media/image-compress'
import {
  MAX_DOC_UPLOAD_BYTES,
  MEDIA_ALLOWED_DOC_MIMES,
  MEDIA_ALLOWED_IMAGE_MIMES,
  normalizeUploadedDocumentMime,
} from '@/lib/schema/media'
import { requestUploadUrlFn } from '@/server/functions/media'
import { submitBriefApplicationFn } from '@/server/functions/brief'
import { AppShell } from '@/components/layout/app-shell'
import { BriefCardPreview } from '@/components/brief/brief-card-preview'
import { BriefStepMedia } from '@/components/brief/brief-step-media'
import type { UploadedBriefMediaItem } from '@/components/brief/brief-step-media'
import { BriefStepPreferences } from '@/components/brief/brief-step-preferences'
import { BriefStepRoom } from '@/components/brief/brief-step-room'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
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
import { cn } from '@/lib/utils'

export interface BriefBuilderViewProps {
  designerId: string
  viewer: SessionUser
  data: BriefBuilderInitData
}

const BRIEF_STEPS: readonly { step: 1 | 2 | 3; label: string }[] = [
  { step: 1, label: '1. Ruangan & Ukuran' },
  { step: 2, label: '2. Foto & Sketsa' },
  { step: 3, label: '3. Preferensi & Kirim' },
]

function getDesignerInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** 3-step Spatial Brief Builder mounted in `max-w-4xl` focus mode without bottom navigation or designer pricing. */
export function BriefBuilderView({
  designerId,
  viewer,
  data,
}: BriefBuilderViewProps) {
  const router = useRouter()
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1)
  const [stepError, setStepError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false)
  const [isUploadingSketch, setIsUploadingSketch] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [mediaMeta, setMediaMeta] = useState<
    Record<string, UploadedBriefMediaItem | undefined>
  >({})

  const objectUrlsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const urls = objectUrlsRef.current
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url)
      }
      urls.clear()
    }
  }, [])

  const defaultValues: BriefFormValues = {
    roomCategory: data.designer?.roomTypes[0] ?? 'bedroom',
    lengthM: 3.5,
    widthM: 4.0,
    ceilingHeightM: 3.0,
    roomPhotoKeys: [],
    sketchKey: null,
    stylePreference: data.designer?.styles[0] ?? 'Minimalist',
    budgetMin: null,
    budgetMax: null,
    constraintsNotes: null,
    inspirationUrls: [],
  }

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      if (isSubmitting || isUploadingPhotos || isUploadingSketch) {
        return
      }
      for (const stepNum of [1, 2, 3] as const) {
        const invalidMsg = validateBriefStep(stepNum, value)
        if (invalidMsg) {
          setCurrentStep(stepNum)
          setStepError(invalidMsg)
          return
        }
      }

      setStepError(null)
      setSubmitError(null)
      setIsSubmitting(true)
      try {
        const result = await submitBriefApplicationFn({
          data: {
            designerId,
            ...value,
          },
        })
        await router.navigate({ href: `/orders/${result.orderId}` })
      } catch (err) {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Gagal mengirim brief ke desainer. Coba ulangi sebentar lagi.',
        )
      } finally {
        setIsSubmitting(false)
      }
    },
  })

  const values = useStore(form.store, (state) => state.values)

  const revokeMediaPreview = (objectKey: string) => {
    const existing = mediaMeta[objectKey]?.previewUrl
    if (existing && existing.startsWith('blob:')) {
      URL.revokeObjectURL(existing)
      objectUrlsRef.current.delete(existing)
    }
    setMediaMeta((prev) => {
      const next = { ...prev }
      delete next[objectKey]
      return next
    })
  }

  const handleUploadPhotos = async (files: File[]) => {
    if (isUploadingPhotos) return
    const currentKeys = form.state.values.roomPhotoKeys
    const availableSlots = MAX_BRIEF_ROOM_PHOTOS - currentKeys.length
    if (availableSlots <= 0) {
      setStepError(
        `Maksimal ${MAX_BRIEF_ROOM_PHOTOS} foto ruangan dalam satu brief.`,
      )
      return
    }

    const candidates = files.slice(0, availableSlots)
    const allowedImages: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES

    setStepError(null)
    setIsUploadingPhotos(true)
    try {
      const uploadedEntries: UploadedBriefMediaItem[] = []
      for (const file of candidates) {
        if (!allowedImages.includes(file.type.trim().toLowerCase())) {
          throw new Error(
            'Semua foto ruang harus berformat WebP, JPG, PNG, atau AVIF.',
          )
        }
        const compressed = await compressImageToWebp(file, {
          maxDimension: 1600,
          quality: 0.85,
        })
        const signed = await requestUploadUrlFn({
          data: {
            purpose: 'brief_photo',
            fileName: compressed.file.name,
            mimeType: compressed.mimeType,
            sizeBytes: compressed.blob.size,
          },
        })
        await uploadFileToPresignedPutUrl({
          uploadUrl: signed.uploadUrl,
          blob: compressed.blob,
          mimeType: compressed.mimeType,
        })
        const previewUrl = URL.createObjectURL(compressed.blob)
        objectUrlsRef.current.add(previewUrl)
        uploadedEntries.push({
          objectKey: signed.objectKey,
          fileName: compressed.file.name,
          previewUrl,
          isImage: true,
        })
      }

      setMediaMeta((prev) => {
        const next = { ...prev }
        for (const item of uploadedEntries) {
          next[item.objectKey] = item
        }
        return next
      })
      form.setFieldValue('roomPhotoKeys', [
        ...form.state.values.roomPhotoKeys,
        ...uploadedEntries.map((entry) => entry.objectKey),
      ])
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah foto kondisi ruangan ke R2.',
      )
    } finally {
      setIsUploadingPhotos(false)
    }
  }

  const handleRemovePhoto = (objectKey: string) => {
    form.setFieldValue(
      'roomPhotoKeys',
      form.state.values.roomPhotoKeys.filter((key) => key !== objectKey),
    )
    revokeMediaPreview(objectKey)
  }

  const handleUploadSketch = async (file: File) => {
    if (isUploadingSketch) return
    const mime = normalizeUploadedDocumentMime(file.name, file.type)
    const allowedImages: readonly string[] = MEDIA_ALLOWED_IMAGE_MIMES
    const allowedDocs: readonly string[] = MEDIA_ALLOWED_DOC_MIMES
    if (!allowedDocs.includes(mime)) {
      setStepError(
        'File sketsa harus berupa gambar (WebP/JPG/PNG/AVIF), PDF, atau ZIP.',
      )
      return
    }
    if (file.size <= 0 || file.size > MAX_DOC_UPLOAD_BYTES) {
      setStepError('Ukuran file sketsa maksimal 25 MB.')
      return
    }

    setStepError(null)
    setIsUploadingSketch(true)
    try {
      const isImage = allowedImages.includes(mime)
      const uploadBlob: Blob = isImage
        ? (
            await compressImageToWebp(file, {
              maxDimension: 1800,
              quality: 0.85,
            })
          ).blob
        : file
      const uploadName = isImage ? `${file.name}.webp` : file.name
      const uploadMime = isImage ? 'image/webp' : mime

      const signed = await requestUploadUrlFn({
        data: {
          purpose: 'brief_sketch',
          fileName: uploadName,
          mimeType: uploadMime,
          sizeBytes: uploadBlob.size,
        },
      })
      await uploadFileToPresignedPutUrl({
        uploadUrl: signed.uploadUrl,
        blob: uploadBlob,
        mimeType: uploadMime,
      })

      const previousSketch = form.state.values.sketchKey
      if (previousSketch) {
        revokeMediaPreview(previousSketch)
      }

      const previewUrl = isImage ? URL.createObjectURL(uploadBlob) : null
      if (previewUrl) {
        objectUrlsRef.current.add(previewUrl)
      }

      setMediaMeta((prev) => ({
        ...prev,
        [signed.objectKey]: {
          objectKey: signed.objectKey,
          fileName: file.name,
          previewUrl,
          isImage,
        },
      }))
      form.setFieldValue('sketchKey', signed.objectKey)
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah lampiran sketsa atau denah.',
      )
    } finally {
      setIsUploadingSketch(false)
    }
  }

  const handleRemoveSketch = () => {
    const previous = form.state.values.sketchKey
    form.setFieldValue('sketchKey', null)
    if (previous) {
      revokeMediaPreview(previous)
    }
  }

  const handleToggleInspirationUrl = (imageUrl: string) => {
    const current = form.state.values.inspirationUrls
    if (current.includes(imageUrl)) {
      form.setFieldValue(
        'inspirationUrls',
        current.filter((url) => url !== imageUrl),
      )
      return
    }
    if (current.length >= MAX_BRIEF_INSPIRATIONS) {
      return
    }
    form.setFieldValue('inspirationUrls', [...current, imageUrl])
  }

  const handleNextStep = () => {
    const error = validateBriefStep(currentStep, form.state.values)
    if (error) {
      setStepError(error)
      return
    }
    setStepError(null)
    setCurrentStep((prev) => (prev < 3 ? ((prev + 1) as 1 | 2 | 3) : 3))
  }

  const handlePrevStep = () => {
    setStepError(null)
    setCurrentStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : 1))
  }

  if (!data.designer) {
    return (
      <AppShell
        user={viewer}
        pathname={`/apply/${designerId}`}
        maxWidth="focused"
      >
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CompassIcon />
            </EmptyMedia>
            <EmptyTitle>Desainer tidak ditemukan</EmptyTitle>
            <EmptyDescription>
              Profil desainer yang ingin kamu kirimi brief tidak tersedia atau
              sudah dihapus.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <a href="/explore" className={buttonVariants({ variant: 'outline' })}>
              Kembali ke Cari Desainer
            </a>
          </EmptyContent>
        </Empty>
      </AppShell>
    )
  }

  const targetDesigner = data.designer

  return (
    <AppShell
      user={viewer}
      pathname={`/apply/${designerId}`}
      maxWidth="focused"
    >
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="font-serif-editorial text-3xl font-normal tracking-tight text-foreground">
            Ajukan Brief Desain Ruangan
          </h1>
          <p className="text-sm text-muted-foreground">
            Lengkapi ukuran, kondisi ruang, dan referensi gayamu agar desainer
            dapat menyusun penawaran harga dan jadwal kerja yang tepat.
          </p>
        </header>

        <Card size="sm">
          <CardContent>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar size="default">
                  {targetDesigner.avatarUrl && (
                    <AvatarImage
                      src={targetDesigner.avatarUrl}
                      alt={targetDesigner.name}
                    />
                  )}
                  <AvatarFallback>
                    {getDesignerInitials(targetDesigner.name)}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-medium text-foreground">
                    {targetDesigner.name}
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPinIcon className="size-3.5 shrink-0" />
                    {targetDesigner.city || 'Indonesia'}
                  </p>
                </div>
              </div>
              <a
                href={`/designers/${targetDesigner.id}`}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                Lihat Profil Desainer
              </a>
            </div>
          </CardContent>
        </Card>

        <nav
          aria-label="Langkah pengisian brief"
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          {BRIEF_STEPS.map((item) => {
            const isActive = currentStep === item.step
            const isCompleted = currentStep > item.step
            return (
              <div
                key={item.step}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                  isActive
                    ? 'border-primary bg-primary text-primary-foreground'
                    : isCompleted
                      ? 'border-border bg-muted text-foreground'
                      : 'border-border bg-card text-muted-foreground',
                )}
              >
                {item.label}
              </div>
            )
          })}
        </nav>

        {(stepError || submitError) && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Periksa isian brief ruangan</AlertTitle>
            <AlertDescription>{submitError ?? stepError}</AlertDescription>
          </Alert>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (currentStep < 3) {
              handleNextStep()
              return
            }
            void form.handleSubmit()
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle>
                {currentStep === 1 && 'Langkah 1: Kategori & Ukuran Ruangan'}
                {currentStep === 2 && 'Langkah 2: Foto Ruang & Sketsa Opsional'}
                {currentStep === 3 &&
                  'Langkah 3: Gaya, Preferensi & Tinjau Brief Card'}
              </CardTitle>
            </CardHeader>

            <CardContent>
              {currentStep === 1 && (
                <BriefStepRoom
                  roomCategory={values.roomCategory}
                  lengthM={values.lengthM}
                  widthM={values.widthM}
                  ceilingHeightM={values.ceilingHeightM}
                  onChangeRoomCategory={(category) =>
                    form.setFieldValue('roomCategory', category)
                  }
                  onChangeDimension={(field, numValue) =>
                    form.setFieldValue(field, numValue)
                  }
                />
              )}

              {currentStep === 2 && (
                <BriefStepMedia
                  roomPhotoKeys={values.roomPhotoKeys}
                  sketchKey={values.sketchKey}
                  mediaMeta={mediaMeta}
                  isUploadingPhotos={isUploadingPhotos}
                  isUploadingSketch={isUploadingSketch}
                  onUploadPhotos={handleUploadPhotos}
                  onRemovePhoto={handleRemovePhoto}
                  onUploadSketch={handleUploadSketch}
                  onRemoveSketch={handleRemoveSketch}
                />
              )}

              {currentStep === 3 && (
                <div className="flex flex-col gap-6">
                  <BriefStepPreferences
                    values={values}
                    savedFavorites={data.savedFavorites}
                    onChangeStylePreference={(style) =>
                      form.setFieldValue('stylePreference', style)
                    }
                    onChangeBudgetMin={(min) =>
                      form.setFieldValue('budgetMin', min)
                    }
                    onChangeBudgetMax={(max) =>
                      form.setFieldValue('budgetMax', max)
                    }
                    onChangeConstraintsNotes={(notes) =>
                      form.setFieldValue('constraintsNotes', notes)
                    }
                    onToggleInspirationUrl={handleToggleInspirationUrl}
                  />
                  <BriefCardPreview
                    designerName={targetDesigner.name}
                    values={values}
                  />
                </div>
              )}
            </CardContent>

            <CardFooter>
              <div className="flex w-full items-center justify-between gap-3">
                {currentStep > 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={handlePrevStep}
                  >
                    <ArrowLeftIcon data-icon="inline-start" />
                    Sebelumnya
                  </Button>
                ) : (
                  <span />
                )}

                {currentStep < 3 ? (
                  <Button
                    key="brief-next-btn"
                    type="button"
                    disabled={isUploadingPhotos || isUploadingSketch}
                    onClick={handleNextStep}
                  >
                    Lanjut
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                ) : (
                  <Button
                    key="brief-submit-btn"
                    type="submit"
                    disabled={
                      isSubmitting || isUploadingPhotos || isUploadingSketch
                    }
                  >
                    {isSubmitting ? (
                      <LoaderCircleIcon
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    ) : (
                      <SendIcon data-icon="inline-start" />
                    )}
                    {isSubmitting
                      ? 'Mengirim Brief...'
                      : 'Kirim Brief ke Desainer'}
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
        </form>
      </div>
    </AppShell>
  )
}
