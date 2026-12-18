import { useEffect, useRef, useState } from 'react'
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CreditCardIcon,
  DownloadIcon,
  FileArchiveIcon,
  ImagePlusIcon,
  LoaderCircleIcon,
  LockIcon,
  MessageSquareWarningIcon,
  PlayIcon,
  PlusCircleIcon,
  RefreshCwIcon,
  SendIcon,
  Trash2Icon,
  UploadIcon,
  XCircleIcon,
  ZoomInIcon,
} from 'lucide-react'
import { formatAttachmentSizeLabel } from '@/lib/schema/chat'
import { formatBriefCurrency } from '@/lib/schema/brief'
import {
  MAX_DELIVERY_FINAL_FILES,
  MAX_DELIVERY_NOTES_LENGTH,
  MAX_DELIVERY_PREVIEW_IMAGES,
  MAX_REVISION_ADDON_NOTES_LENGTH,
  MAX_REVISION_ADDON_PRICE_IDR,
  MAX_REVISION_NOTE_LENGTH,
  extractDeliveryFileName,
  proposeExtraRevisionInputSchema,
  requestOrderRevisionInputSchema,
  resolveRevisionQuotaState,
  submitDeliveryVersionInputSchema,
} from '@/lib/schema/deliveries'
import type { OrderDeliveryItem } from '@/lib/schema/deliveries'
import { formatCountdownLabel } from '@/lib/schema/orders'
import type { OrderDetailData } from '@/lib/schema/orders'
import {
  revokeStagedPreviewUrl,
  uploadDeliveryFinalFile,
  uploadDeliveryPreviewImage,
} from '@/lib/media/delivery-upload'
import type {
  StagedDeliveryFinalFile,
  StagedDeliveryPreview,
} from '@/lib/media/delivery-upload'
import {
  approveOrderDesignFn,
  cancelOrDeclineExtraRevisionFn,
  proposeExtraRevisionFn,
  requestOrderRevisionFn,
  startOrderWorkFn,
  submitDeliveryVersionFn,
} from '@/server/functions/deliveries'
import { getPrivateAssetUrlFn } from '@/server/functions/media'
import {
  createOrReuseRevisionAddonPaymentFn,
  reconcileRevisionAddonPaymentFn,
} from '@/server/functions/payments'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'

export interface OrderDeliveriesPanelProps {
  data: OrderDetailData
  onActionSuccess?: (options?: { invalidateChat?: boolean }) => Promise<void> | void
}

type DeliveryBusyAction =
  | 'startWork'
  | 'uploadPreview'
  | 'uploadFinal'
  | 'submitDelivery'
  | 'requestRevision'
  | 'approveDesign'
  | 'refreshDownload'
  | 'proposeAddon'
  | 'cancelAddon'
  | 'payAddon'
  | 'reconcileAddon'
  | null

const ACTIVE_WORKSPACE_STATUSES = new Set([
  'consultation',
  'in_progress',
  'delivered',
  'revision_requested',
  'completed',
])

export interface RevisionModalActionParams {
  orderId: string
  revisionNote: string
  isBusy: boolean
  submitFn: (payload: {
    orderId: string
    revisionNote: string
  }) => Promise<unknown>
  setModalError: (message: string | null) => void
  onCommitted: () => Promise<void> | void
}

async function executeModalAsync(params: {
  isBusy: boolean
  fallbackError: string
  setModalError: (message: string | null) => void
  run: () => Promise<void>
  onCommitted: () => Promise<void> | void
}): Promise<boolean> {
  if (params.isBusy) {
    return false
  }
  params.setModalError(null)
  try {
    await params.run()
    await params.onCommitted()
    return true
  } catch (err) {
    params.setModalError(err instanceof Error ? err.message : params.fallbackError)
    return false
  }
}

/** Validates revision notes locally, prevents double-submission, and routes failures into modal error state. */
export async function runRevisionModalAction(
  params: RevisionModalActionParams,
): Promise<boolean> {
  if (params.isBusy) {
    return false
  }
  const parsed = requestOrderRevisionInputSchema.safeParse({
    orderId: params.orderId,
    revisionNote: params.revisionNote,
  })
  if (!parsed.success) {
    params.setModalError(
      parsed.error.issues[0]?.message ||
        'Tulis catatan revisi yang jelas terlebih dahulu.',
    )
    return false
  }

  return executeModalAsync({
    isBusy: params.isBusy,
    fallbackError: 'Gagal mengirim catatan revisi.',
    setModalError: params.setModalError,
    run: async () => {
      await params.submitFn(parsed.data)
    },
    onCommitted: params.onCommitted,
  })
}

export interface ApproveModalActionParams {
  orderId: string
  deliveryId?: string
  isBusy: boolean
  submitFn: (payload: {
    orderId: string
    deliveryId?: string
  }) => Promise<unknown>
  setModalError: (message: string | null) => void
  onCommitted: () => Promise<void> | void
}

/** Prevents double-approval and displays server rejections visibly inside the approval modal. */
export async function runApproveModalAction(
  params: ApproveModalActionParams,
): Promise<boolean> {
  return executeModalAsync({
    isBusy: params.isBusy,
    fallbackError: 'Gagal menyetujui hasil desain.',
    setModalError: params.setModalError,
    run: async () => {
      await params.submitFn({
        orderId: params.orderId,
        deliveryId: params.deliveryId,
      })
    },
    onCommitted: params.onCommitted,
  })
}

export interface RevisionRequestDialogBodyProps {
  summaryLabel: string
  revisionNote: string
  onRevisionNoteChange: (value: string) => void
  errorMessage: string | null
  isSubmitting: boolean
  onCancel: () => void
  onSubmit: () => void
}

/** Renders the revision note composer and inline modal error alert inside `<DialogContent>`. */
export function RevisionRequestDialogBody({
  summaryLabel,
  revisionNote,
  onRevisionNoteChange,
  errorMessage,
  isSubmitting,
  onCancel,
  onSubmit,
}: RevisionRequestDialogBodyProps) {
  return (
    <div className="flex flex-col gap-4">
      {errorMessage && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Catatan revisi belum dapat dikirim</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="revision-note-textarea">
          Catatan Revisi untuk Desainer
        </Label>
        <p className="text-xs text-muted-foreground">{summaryLabel}</p>
        <Textarea
          id="revision-note-textarea"
          rows={4}
          maxLength={MAX_REVISION_NOTE_LENGTH}
          value={revisionNote}
          disabled={isSubmitting}
          onChange={(event) => onRevisionNoteChange(event.target.value)}
          placeholder="Sebutkan detail bagian desain yang perlu disesuaikan..."
        />
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          Batal
        </Button>
        <Button type="button" disabled={isSubmitting} onClick={onSubmit}>
          {isSubmitting ? (
            <LoaderCircleIcon
              data-icon="inline-start"
              className="animate-spin"
            />
          ) : null}
          Kirim Catatan Revisi
        </Button>
      </DialogFooter>
    </div>
  )
}

export interface ApproveDesignDialogBodyProps {
  offerPrice: number | null
  baseOfferPrice?: number
  paidRevisionAddonsTotal?: number
  errorMessage: string | null
  isSubmitting: boolean
}

/** Renders escrow release summary and inline error alert inside `<AlertDialogContent>`. */
export function ApproveDesignDialogBody({
  offerPrice,
  baseOfferPrice,
  paidRevisionAddonsTotal = 0,
  errorMessage,
  isSubmitting,
}: ApproveDesignDialogBodyProps) {
  return (
    <div className="flex flex-col gap-3">
      {errorMessage && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Persetujuan belum berhasil</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}
      {offerPrice !== null && (
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-foreground">
          <p>
            Nilai dana escrow yang dilepas:{' '}
            <span className="font-semibold tabular-nums">
              {formatBriefCurrency(offerPrice)}
            </span>
            {isSubmitting ? ' (sedang diproses...)' : ''}
          </p>
          {paidRevisionAddonsTotal > 0 && baseOfferPrice !== undefined && (
            <p className="mt-1 text-muted-foreground tabular-nums">
              Rincian: Penawaran awal {formatBriefCurrency(baseOfferPrice)} +{' '}
              Revisi tambahan {formatBriefCurrency(paidRevisionAddonsTotal)}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

const deliveryDateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatDeliveryDate(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return deliveryDateFormatter.format(parsed)
}

/**
 * Post-escrow workspace section inside `/orders/$orderId`: handles Start Work,
 * R2 preview/final version uploads (`v1`, `v2`, `Final`), client revision loop,
 * atomic escrow approval, and gated full-resolution downloads (`FR-15`–`FR-18`).
 */
export function OrderDeliveriesPanel({
  data,
  onActionSuccess,
}: OrderDeliveriesPanelProps) {
  const status = data.effectiveStatus
  const isDesigner = data.role === 'designer'
  const deliveries = data.deliveries ?? []
  const orderedNewestFirst: readonly OrderDeliveryItem[] = [
    ...deliveries,
  ].reverse()
  const latestDelivery: OrderDeliveryItem | undefined =
    orderedNewestFirst.at(0)

  const [busyAction, setBusyAction] = useState<DeliveryBusyAction>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [stagedPreviews, setStagedPreviews] = useState<StagedDeliveryPreview[]>(
    [],
  )
  const [stagedFinals, setStagedFinals] = useState<StagedDeliveryFinalFile[]>(
    [],
  )
  const [designerNotes, setDesignerNotes] = useState('')
  const [markAsFinal, setMarkAsFinal] = useState(false)

  const [revisionOpen, setRevisionOpen] = useState(false)
  const [revisionNote, setRevisionNote] = useState('')
  const [revisionError, setRevisionError] = useState<string | null>(null)
  const [approveOpen, setApproveOpen] = useState(false)
  const [approveError, setApproveError] = useState<string | null>(null)
  const [extraAddonOpen, setExtraAddonOpen] = useState(false)
  const [extraAddonPriceText, setExtraAddonPriceText] = useState('150000')
  const [extraAddonNotes, setExtraAddonNotes] = useState('')
  const [extraAddonError, setExtraAddonError] = useState<string | null>(null)
  const [zoomedPreview, setZoomedPreview] = useState<{
    url: string
    label: string
  } | null>(null)

  const previewInputRef = useRef<HTMLInputElement | null>(null)
  const finalInputRef = useRef<HTMLInputElement | null>(null)
  const stagedPreviewUrlsRef = useRef<string[]>([])

  stagedPreviewUrlsRef.current = stagedPreviews
    .map((item) => item.localPreviewUrl)
    .filter((url): url is string => Boolean(url))

  useEffect(() => {
    setActionError(null)
    setDesignerNotes('')
    setMarkAsFinal(false)
    setRevisionOpen(false)
    setRevisionNote('')
    setRevisionError(null)
    setApproveOpen(false)
    setApproveError(null)
    setExtraAddonOpen(false)
    setExtraAddonError(null)
    setStagedPreviews((prev) => {
      for (const item of prev) revokeStagedPreviewUrl(item.localPreviewUrl)
      return []
    })
    setStagedFinals([])
  }, [data.order.id, data.order.status, deliveries.length])

  const activeRevisionAddon = data.activeRevisionAddon ?? null

  useEffect(() => {
    if (
      isDesigner ||
      status !== 'delivered' ||
      !activeRevisionAddon ||
      activeRevisionAddon.status !== 'pending' ||
      !activeRevisionAddon.pendingPaymentInvoiceNumber
    ) {
      return
    }

    let cancelled = false
    const checkNow = async () => {
      try {
        const res = await reconcileRevisionAddonPaymentFn({
          data: {
            orderId: data.order.id,
            addonId: activeRevisionAddon.id,
          },
        })
        if (!cancelled && (res.settled || res.status !== 'pending')) {
          await onActionSuccess?.({ invalidateChat: false })
        }
      } catch {
        // Non-fatal during automatic reconcile polling
      }
    }

    void checkNow()
    const timer = setInterval(() => {
      void checkNow()
    }, 5000)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [
    isDesigner,
    status,
    data.order.id,
    activeRevisionAddon,
    onActionSuccess,
  ])

  useEffect(() => {
    return () => {
      for (const url of stagedPreviewUrlsRef.current) {
        revokeStagedPreviewUrl(url)
      }
    }
  }, [])

  if (!ACTIVE_WORKSPACE_STATUSES.has(status)) {
    return null
  }

  const revisionQuota = resolveRevisionQuotaState({
    revisionsUsed: data.order.revisionsUsed,
    maxRevisions: data.activeOffer?.maxRevisions ?? null,
    paidRevisionsGranted: data.order.extraRevisionsGranted ?? 0,
  })

  const baseOfferPrice = data.activeOffer?.price ?? 0
  const paidRevisionAddonsTotal = data.paidRevisionAddonsTotal ?? 0
  const totalEscrowAmount = data.activeOffer
    ? baseOfferPrice + paidRevisionAddonsTotal
    : null
  const paidAddons = (data.revisionAddons ?? []).filter(
    (addon) => addon.status === 'paid',
  )

  const canUploadDelivery =
    isDesigner && (status === 'in_progress' || status === 'revision_requested')
  const canClientDecide = !isDesigner && status === 'delivered'
  const canDownloadFinal = isDesigner || status === 'completed'

  const runMutation = async (
    action: DeliveryBusyAction,
    fn: () => Promise<void>,
    options?: { invalidateChat?: boolean },
  ) => {
    if (busyAction !== null) return
    setBusyAction(action)
    setActionError(null)
    try {
      await fn()
      await onActionSuccess?.(options)
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Operasi pengiriman desain belum berhasil diproses.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleStartWork = () => {
    void runMutation('startWork', async () => {
      await startOrderWorkFn({ data: { orderId: data.order.id } })
    })
  }

  const handleSelectPreviewFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const selected = Array.from(files)
    const remainingSlots = MAX_DELIVERY_PREVIEW_IMAGES - stagedPreviews.length
    if (remainingSlots <= 0) {
      setActionError(
        `Maksimal ${MAX_DELIVERY_PREVIEW_IMAGES} gambar preview per versi.`,
      )
      return
    }
    const batch = selected.slice(0, remainingSlots)

    void (async () => {
      setBusyAction('uploadPreview')
      setActionError(null)
      try {
        const uploaded: StagedDeliveryPreview[] = []
        for (const file of batch) {
          const res = await uploadDeliveryPreviewImage({
            orderId: data.order.id,
            file,
          })
          uploaded.push(res)
        }
        setStagedPreviews((prev) => [...prev, ...uploaded])
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah preview desain ke R2.',
        )
      } finally {
        setBusyAction(null)
        if (previewInputRef.current) {
          previewInputRef.current.value = ''
        }
      }
    })()
  }

  const handleSelectFinalFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const selected = Array.from(files)
    const remainingSlots = MAX_DELIVERY_FINAL_FILES - stagedFinals.length
    if (remainingSlots <= 0) {
      setActionError(
        `Maksimal ${MAX_DELIVERY_FINAL_FILES} file final per versi.`,
      )
      return
    }
    const batch = selected.slice(0, remainingSlots)

    void (async () => {
      setBusyAction('uploadFinal')
      setActionError(null)
      try {
        const uploaded: StagedDeliveryFinalFile[] = []
        for (const file of batch) {
          const res = await uploadDeliveryFinalFile({
            orderId: data.order.id,
            file,
          })
          uploaded.push(res)
        }
        setStagedFinals((prev) => [...prev, ...uploaded])
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah file final resolusi penuh ke R2.',
        )
      } finally {
        setBusyAction(null)
        if (finalInputRef.current) {
          finalInputRef.current.value = ''
        }
      }
    })()
  }

  const handleRemovePreview = (objectKey: string) => {
    setStagedPreviews((prev) => {
      const target = prev.find((item) => item.objectKey === objectKey)
      revokeStagedPreviewUrl(target?.localPreviewUrl)
      return prev.filter((item) => item.objectKey !== objectKey)
    })
  }

  const handleRemoveFinal = (objectKey: string) => {
    setStagedFinals((prev) =>
      prev.filter((item) => item.objectKey !== objectKey),
    )
  }

  const handleSubmitDelivery = (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = submitDeliveryVersionInputSchema.safeParse({
      orderId: data.order.id,
      previewKeys: stagedPreviews.map((p) => p.objectKey),
      finalFileKeys: stagedFinals.map((f) => f.objectKey),
      designerNotes: designerNotes.trim() || null,
      markAsFinal,
    })

    if (!parsed.success) {
      setActionError(
        parsed.error.issues[0]?.message ||
          'Lengkapi minimal 1 gambar preview dan 1 file final sebelum mengirim.',
      )
      return
    }

    void runMutation('submitDelivery', async () => {
      await submitDeliveryVersionFn({ data: parsed.data })
      for (const item of stagedPreviews) {
        revokeStagedPreviewUrl(item.localPreviewUrl)
      }
      setStagedPreviews([])
      setStagedFinals([])
      setDesignerNotes('')
      setMarkAsFinal(false)
    })
  }

  const handleSubmitRevision = () => {
    void (async () => {
      if (busyAction !== null) return
      setBusyAction('requestRevision')
      try {
        await runRevisionModalAction({
          orderId: data.order.id,
          revisionNote,
          isBusy: false,
          submitFn: (payload) => requestOrderRevisionFn({ data: payload }),
          setModalError: setRevisionError,
          onCommitted: async () => {
            setRevisionOpen(false)
            setRevisionNote('')
            setRevisionError(null)
            await onActionSuccess?.({ invalidateChat: true })
          },
        })
      } finally {
        setBusyAction(null)
      }
    })()
  }

  const handleApproveDesign = () => {
    void (async () => {
      if (busyAction !== null) return
      setBusyAction('approveDesign')
      try {
        await runApproveModalAction({
          orderId: data.order.id,
          deliveryId: latestDelivery?.id,
          isBusy: false,
          submitFn: (payload) => approveOrderDesignFn({ data: payload }),
          setModalError: setApproveError,
          onCommitted: async () => {
            setApproveOpen(false)
            setApproveError(null)
            await onActionSuccess?.({ invalidateChat: false })
          },
        })
      } finally {
        setBusyAction(null)
      }
    })()
  }

  const handleOnDemandFinalDownload = (objectKey: string) => {
    void (async () => {
      setBusyAction('refreshDownload')
      setActionError(null)
      try {
        const res = await getPrivateAssetUrlFn({
          data: { objectKey, orderId: data.order.id },
        })
        if (typeof window !== 'undefined') {
          window.open(res.url, '_blank', 'noopener,noreferrer')
        }
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Gagal menyiapkan tautan unduhan file final.',
        )
      } finally {
        setBusyAction(null)
      }
    })()
  }

  const handleProposeExtraAddon = (event: React.FormEvent) => {
    event.preventDefault()
    const rawPrice = Number(extraAddonPriceText.trim())
    const parsed = proposeExtraRevisionInputSchema.safeParse({
      orderId: data.order.id,
      price: Number.isFinite(rawPrice) ? rawPrice : -1,
      notes: extraAddonNotes.trim() || null,
    })
    if (!parsed.success) {
      setExtraAddonError(
        parsed.error.issues[0]?.message ||
          'Nominal biaya revisi tambahan belum valid.',
      )
      return
    }

    void (async () => {
      if (busyAction !== null) return
      setBusyAction('proposeAddon')
      setExtraAddonError(null)
      try {
        await proposeExtraRevisionFn({ data: parsed.data })
        setExtraAddonOpen(false)
        setExtraAddonNotes('')
        setExtraAddonError(null)
        await onActionSuccess?.({ invalidateChat: false })
      } catch (err) {
        setExtraAddonError(
          err instanceof Error
            ? err.message
            : 'Gagal mengirim penawaran biaya revisi tambahan.',
        )
      } finally {
        setBusyAction(null)
      }
    })()
  }

  const handleCancelOrDeclineAddon = (addonId: string) => {
    void runMutation('cancelAddon', async () => {
      await cancelOrDeclineExtraRevisionFn({
        data: { orderId: data.order.id, addonId },
      })
    })
  }

  const handlePayRevisionAddon = (addonId: string) => {
    void (async () => {
      if (busyAction !== null) return
      setBusyAction('payAddon')
      setActionError(null)
      try {
        const res = await createOrReuseRevisionAddonPaymentFn({
          data: { orderId: data.order.id, addonId },
        })
        if (typeof window !== 'undefined') {
          window.location.assign(res.paymentUrl)
        }
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Gagal membuat tautan pembayaran revisi tambahan DOKU.',
        )
        setBusyAction(null)
      }
    })()
  }

  const handleReconcileRevisionAddon = (addonId: string) => {
    void runMutation('reconcileAddon', async () => {
      await reconcileRevisionAddonPaymentFn({
        data: { orderId: data.order.id, addonId },
      })
    })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Hasil Desain &amp; Persetujuan</CardTitle>
          <Badge variant="outline">{revisionQuota.summaryLabel}</Badge>
        </div>
        <CardDescription>
          {isDesigner
            ? 'Mulai pengerjaan, unggah versi preview WebP beserta file final beresolusi penuh, dan pantau permintaan revisi.'
            : 'Tinjau versi desain yang dikirim desainer, ajukan revisi terstruktur, atau setujui hasil akhir untuk melepas dana escrow.'}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-5">
          {actionError && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Operasi belum dapat diproses</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}

          {status === 'consultation' && (
            <div className="flex flex-col gap-4 rounded-lg border border-border bg-muted/30 p-4">
              {isDesigner ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-foreground">
                      Dana escrow klien sudah terverifikasi
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {data.activeOffer
                        ? `Menghitung mundur estimasi ${data.activeOffer.durationDays} hari kerja sejak tombol ditekan.`
                        : 'Diskusikan kebutuhan awal melalui Chat sebelum menekan tombol Mulai Kerjakan.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    disabled={busyAction !== null}
                    onClick={handleStartWork}
                  >
                    {busyAction === 'startWork' ? (
                      <LoaderCircleIcon
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    ) : (
                      <PlayIcon data-icon="inline-start" />
                    )}
                    Mulai Kerjakan
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-foreground">
                    Dana aman tersimpan di escrow
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Saat ini pesanan berada pada tahap konsultasi awal. Anda
                    dapat berdiskusi melalui Chat sambil menunggu desainer
                    memulai pengerjaan pesanan ini.
                  </p>
                </div>
              )}
            </div>
          )}

          {canUploadDelivery && (
            <form
              onSubmit={handleSubmitDelivery}
              className="flex flex-col gap-4 rounded-lg border border-border bg-muted/20 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {deliveries.length === 0
                    ? 'Unggah Versi Desain Pertama (v1)'
                    : `Unggah Versi Desain Berikutnya (v${deliveries.length + 1})`}
                </h3>
                <span className="text-xs text-muted-foreground">
                  Preview dikompresi ke WebP, file final diunggah utuh ke R2
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      1. Preview Desain (WebP)
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {stagedPreviews.length}/{MAX_DELIVERY_PREVIEW_IMAGES}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    JPG/PNG/WebP/AVIF otomatis dikonversi ke WebP untuk tinjauan
                    cepat.
                  </p>
                  <input
                    ref={previewInputRef}
                    type="file"
                    accept="image/webp,image/jpeg,image/png,image/avif"
                    multiple
                    className="sr-only"
                    onChange={(event) =>
                      handleSelectPreviewFiles(event.target.files)
                    }
                  />
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        busyAction !== null ||
                        stagedPreviews.length >= MAX_DELIVERY_PREVIEW_IMAGES
                      }
                      onClick={() => previewInputRef.current?.click()}
                    >
                      {busyAction === 'uploadPreview' ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <ImagePlusIcon data-icon="inline-start" />
                      )}
                      Pilih Preview WebP
                    </Button>
                  </div>

                  {stagedPreviews.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {stagedPreviews.map((item) => (
                        <div
                          key={item.objectKey}
                          className="relative overflow-hidden rounded-md border border-border bg-muted"
                        >
                          <AspectRatio ratio={4 / 3}>
                            {item.localPreviewUrl ? (
                              <img
                                src={item.localPreviewUrl}
                                alt={item.fileName}
                                className="size-full object-cover"
                              />
                            ) : (
                              <div className="flex size-full items-center justify-center p-2 text-xs text-muted-foreground">
                                {item.fileName}
                              </div>
                            )}
                          </AspectRatio>
                          <button
                            type="button"
                            aria-label={`Hapus preview ${item.fileName}`}
                            onClick={() => handleRemovePreview(item.objectKey)}
                            className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      2. File Final Resolusi Penuh
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {stagedFinals.length}/{MAX_DELIVERY_FINAL_FILES}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    PDF, ZIP, atau gambar penuh tanpa kompresi. Terkunci dari
                    klien hingga disetujui.
                  </p>
                  <input
                    ref={finalInputRef}
                    type="file"
                    accept="application/pdf,application/zip,application/x-zip-compressed,image/webp,image/jpeg,image/png,image/avif"
                    multiple
                    className="sr-only"
                    onChange={(event) =>
                      handleSelectFinalFiles(event.target.files)
                    }
                  />
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        busyAction !== null ||
                        stagedFinals.length >= MAX_DELIVERY_FINAL_FILES
                      }
                      onClick={() => finalInputRef.current?.click()}
                    >
                      {busyAction === 'uploadFinal' ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <UploadIcon data-icon="inline-start" />
                      )}
                      Pilih File Final (PDF / ZIP / HD)
                    </Button>
                  </div>

                  {stagedFinals.length > 0 && (
                    <ul className="flex flex-col gap-1.5 pt-1">
                      {stagedFinals.map((file) => (
                        <li
                          key={file.objectKey}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-foreground">
                              {file.fileName}
                            </span>
                            <span className="ml-1.5 text-muted-foreground tabular-nums">
                              ({formatAttachmentSizeLabel(file.sizeBytes)})
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Hapus file final ${file.fileName}`}
                            onClick={() => handleRemoveFinal(file.objectKey)}
                            className="shrink-0 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="delivery-designer-notes">
                  Catatan Versi Desainer (Opsional)
                </Label>
                <Textarea
                  id="delivery-designer-notes"
                  rows={2}
                  maxLength={MAX_DELIVERY_NOTES_LENGTH}
                  value={designerNotes}
                  onChange={(event) => setDesignerNotes(event.target.value)}
                  placeholder="Jelaskan pembaruan pada versi ini agar klien mudah meninjau."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="mark-as-final-checkbox"
                    checked={markAsFinal}
                    onCheckedChange={(checked) =>
                      setMarkAsFinal(Boolean(checked))
                    }
                    disabled={busyAction !== null}
                  />
                  <Label htmlFor="mark-as-final-checkbox">
                    Tandai sebagai versi Final
                  </Label>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  disabled={
                    busyAction !== null ||
                    stagedPreviews.length === 0 ||
                    stagedFinals.length === 0
                  }
                >
                  {busyAction === 'submitDelivery' ? (
                    <LoaderCircleIcon
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <SendIcon data-icon="inline-start" />
                  )}
                  Kirim Versi Desain
                </Button>
              </div>
            </form>
          )}

          {isDesigner &&
            status === 'delivered' &&
            revisionQuota.isExhausted && (
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
                {activeRevisionAddon ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            Penawaran Revisi Tambahan Menunggu Klien
                          </span>
                          <Badge variant="secondary">
                            {formatBriefCurrency(activeRevisionAddon.price)}
                          </Badge>
                        </div>
                        {activeRevisionAddon.notes && (
                          <p className="text-xs text-muted-foreground">
                            {activeRevisionAddon.notes}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {formatCountdownLabel(activeRevisionAddon.expiresAt) ||
                            'Menunggu pembayaran klien'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyAction !== null}
                        onClick={() =>
                          handleCancelOrDeclineAddon(activeRevisionAddon.id)
                        }
                      >
                        <XCircleIcon data-icon="inline-start" />
                        Batalkan Penawaran Revisi
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-medium text-foreground">
                        Kuota revisi pesanan telah terpakai penuh
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {revisionQuota.summaryLabel}. Jika klien membutuhkan
                        revisi tambahan, ajukan biaya per 1x revisi agar dibayar
                        aman melalui escrow DOKU.
                      </p>
                    </div>

                    <Dialog
                      open={extraAddonOpen}
                      onOpenChange={(open) => {
                        setExtraAddonOpen(open)
                        if (!open) setExtraAddonError(null)
                      }}
                    >
                      <DialogTrigger
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyAction !== null}
                          >
                            <PlusCircleIcon data-icon="inline-start" />
                            Ajukan Biaya Revisi Tambahan
                          </Button>
                        }
                      />
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>
                            Ajukan Biaya Revisi Tambahan (+1 Kuota)
                          </DialogTitle>
                          <DialogDescription>
                            Setelah klien membayar tagihan DOKU, dana masuk ke
                            escrow dan kuota revisi bertambah +1 kali.
                          </DialogDescription>
                        </DialogHeader>

                        <form
                          onSubmit={handleProposeExtraAddon}
                          className="flex flex-col gap-4"
                        >
                          {extraAddonError && (
                            <Alert variant="destructive">
                              <AlertCircleIcon />
                              <AlertTitle>
                                Penawaran revisi belum dapat dikirim
                              </AlertTitle>
                              <AlertDescription>
                                {extraAddonError}
                              </AlertDescription>
                            </Alert>
                          )}

                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="extra-addon-price-input">
                              Biaya Revisi Tambahan (Rp)
                            </Label>
                            <Input
                              id="extra-addon-price-input"
                              type="number"
                              min={1}
                              max={MAX_REVISION_ADDON_PRICE_IDR}
                              step={1}
                              value={extraAddonPriceText}
                              disabled={busyAction === 'proposeAddon'}
                              onChange={(event) => {
                                setExtraAddonPriceText(event.target.value)
                                if (extraAddonError) setExtraAddonError(null)
                              }}
                              required
                            />
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="extra-addon-notes-input">
                              Cakupan Revisi Tambahan (Opsional)
                            </Label>
                            <Textarea
                              id="extra-addon-notes-input"
                              rows={3}
                              maxLength={MAX_REVISION_ADDON_NOTES_LENGTH}
                              value={extraAddonNotes}
                              disabled={busyAction === 'proposeAddon'}
                              onChange={(event) =>
                                setExtraAddonNotes(event.target.value)
                              }
                              placeholder="Contoh: Penyesuaian material kabinet dan 2 sudut render baru."
                            />
                          </div>

                          <DialogFooter>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={busyAction === 'proposeAddon'}
                              onClick={() => {
                                setExtraAddonOpen(false)
                                setExtraAddonError(null)
                              }}
                            >
                              Batal
                            </Button>
                            <Button
                              type="submit"
                              disabled={busyAction === 'proposeAddon'}
                            >
                              {busyAction === 'proposeAddon' ? (
                                <LoaderCircleIcon
                                  data-icon="inline-start"
                                  className="animate-spin"
                                />
                              ) : null}
                              Kirim Tagihan Revisi
                            </Button>
                          </DialogFooter>
                        </form>
                      </DialogContent>
                    </Dialog>
                  </div>
                )}
              </div>
            )}

          {canClientDecide && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
              {activeRevisionAddon ? (
                <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          Penawaran Revisi Tambahan (+1 Kuota)
                        </span>
                        <Badge variant="default">
                          {formatBriefCurrency(activeRevisionAddon.price)}
                        </Badge>
                      </div>
                      {activeRevisionAddon.notes && (
                        <p className="text-xs text-muted-foreground">
                          {activeRevisionAddon.notes}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {formatCountdownLabel(activeRevisionAddon.expiresAt) ||
                          'Berlaku 24 jam'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={() =>
                        handlePayRevisionAddon(activeRevisionAddon.id)
                      }
                    >
                      {busyAction === 'payAddon' ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <CreditCardIcon data-icon="inline-start" />
                      )}
                      Bayar Revisi Tambahan
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={() =>
                        handleReconcileRevisionAddon(activeRevisionAddon.id)
                      }
                    >
                      {busyAction === 'reconcileAddon' ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <RefreshCwIcon data-icon="inline-start" />
                      )}
                      Cek Status Pembayaran
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={() =>
                        handleCancelOrDeclineAddon(activeRevisionAddon.id)
                      }
                    >
                      Tolak
                    </Button>
                  </div>
                </div>
              ) : (
                revisionQuota.isExhausted && (
                  <Alert>
                    <MessageSquareWarningIcon />
                    <AlertTitle>Kuota revisi habis</AlertTitle>
                    <AlertDescription>
                      Batas revisi ({revisionQuota.maxRevisions} kali) telah
                      tercapai. Jika masih memerlukan revisi, diskusikan lewat
                      Chat agar desainer mengajukan biaya revisi tambahan, atau
                      langsung setujui desain untuk membuka file final.
                    </AlertDescription>
                  </Alert>
                )
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <p className="text-sm font-medium text-foreground">
                    Versi terbaru siap ditinjau
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {revisionQuota.summaryLabel}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {revisionQuota.isExhausted ? (
                    <Button type="button" variant="outline" disabled>
                      Minta Revisi
                    </Button>
                  ) : (
                    <Dialog
                      open={revisionOpen}
                      onOpenChange={(open) => {
                        setRevisionOpen(open)
                        if (!open) setRevisionError(null)
                      }}
                    >
                      <DialogTrigger
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyAction !== null}
                          >
                            Minta Revisi
                          </Button>
                        }
                      />
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Ajukan Permintaan Revisi</DialogTitle>
                          <DialogDescription>
                            Catatan revisi wajib diisi dan akan tersimpan
                            langsung ke ruang Chat pesanan sebagai catatan
                            terstruktur ({revisionQuota.summaryLabel}).
                          </DialogDescription>
                        </DialogHeader>

                        <RevisionRequestDialogBody
                          summaryLabel={revisionQuota.summaryLabel}
                          revisionNote={revisionNote}
                          onRevisionNoteChange={(nextValue) => {
                            setRevisionNote(nextValue)
                            if (revisionError) setRevisionError(null)
                          }}
                          errorMessage={revisionError}
                          isSubmitting={busyAction === 'requestRevision'}
                          onCancel={() => {
                            setRevisionOpen(false)
                            setRevisionError(null)
                          }}
                          onSubmit={handleSubmitRevision}
                        />
                      </DialogContent>
                    </Dialog>
                  )}

                  <AlertDialog
                    open={approveOpen}
                    onOpenChange={(open) => {
                      setApproveOpen(open)
                      if (!open) setApproveError(null)
                    }}
                  >
                    <AlertDialogTrigger
                      render={
                        <Button type="button" disabled={busyAction !== null}>
                          <CheckCircle2Icon data-icon="inline-start" />
                          Setujui Desain
                        </Button>
                      }
                    />
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Setujui hasil desain sekarang?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {totalEscrowAmount !== null
                            ? `Menyetujui desain akan menyelesaikan pesanan, melepaskan total dana escrow sebesar ${formatBriefCurrency(totalEscrowAmount)} ke saldo desainer, dan membuka unduhan file resolusi penuh secara permanen.`
                            : 'Menyetujui desain akan menyelesaikan pesanan, melepaskan dana escrow ke desainer, dan membuka unduhan file resolusi penuh.'}
                        </AlertDialogDescription>
                      </AlertDialogHeader>

                      <ApproveDesignDialogBody
                        offerPrice={totalEscrowAmount}
                        baseOfferPrice={baseOfferPrice}
                        paidRevisionAddonsTotal={paidRevisionAddonsTotal}
                        errorMessage={approveError}
                        isSubmitting={busyAction === 'approveDesign'}
                      />

                      <AlertDialogFooter>
                        <AlertDialogCancel
                          disabled={busyAction !== null}
                          onClick={() => setApproveError(null)}
                        >
                          Periksa Ulang
                        </AlertDialogCancel>
                        <AlertDialogAction
                          disabled={busyAction !== null}
                          onClick={handleApproveDesign}
                        >
                          {busyAction === 'approveDesign' ? (
                            <LoaderCircleIcon
                              data-icon="inline-start"
                              className="animate-spin"
                            />
                          ) : null}
                          Ya, Setujui &amp; Lepas Escrow
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </div>
          )}

          {paidAddons.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              <span>
                Revisi tambahan berbayar terverifikasi: {paidAddons.length}x
              </span>
              <span className="font-medium text-foreground tabular-nums">
                Total addon escrow: {formatBriefCurrency(paidRevisionAddonsTotal)}
              </span>
            </div>
          )}

          <Separator />

          {orderedNewestFirst.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              {status === 'consultation'
                ? 'Versi hasil desain akan tampil di sini setelah pengerjaan dimulai dan desainer mengunggah kiriman pertama.'
                : 'Belum ada versi desain yang dikirim oleh desainer.'}
            </p>
          ) : (
            <div className="flex flex-col gap-5">
              {orderedNewestFirst.map((delivery) => (
                <article
                  key={delivery.id}
                  className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          delivery.isFinalApproved ? 'default' : 'secondary'
                        }
                      >
                        {delivery.versionLabel}
                      </Badge>
                      {delivery.isFinalApproved && (
                        <Badge variant="outline">
                          <CheckCircle2Icon className="size-3.5 text-success" />
                          Disetujui sebagai Final
                        </Badge>
                      )}
                    </div>
                    <time className="text-xs text-muted-foreground">
                      {formatDeliveryDate(delivery.createdAt)}
                    </time>
                  </div>

                  {delivery.designerNotes && (
                    <p className="text-sm whitespace-pre-line text-foreground">
                      {delivery.designerNotes}
                    </p>
                  )}

                  {delivery.previewKeys.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-xs font-medium text-muted-foreground">
                        Preview Desain ({delivery.previewKeys.length})
                      </h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {delivery.previewKeys.map((key, idx) => {
                          const signedUrl = delivery.signedPreviewUrls[idx]
                          const label = `${delivery.versionLabel} - Preview ${idx + 1}`
                          return (
                            <div
                              key={key}
                              className="overflow-hidden rounded-md border border-border bg-muted"
                            >
                              <AspectRatio ratio={4 / 3}>
                                {signedUrl ? (
                                  <button
                                    type="button"
                                    aria-label={`Perbesar ${label}`}
                                    onClick={() =>
                                      setZoomedPreview({ url: signedUrl, label })
                                    }
                                    className="group relative block size-full"
                                  >
                                    <img
                                      src={signedUrl}
                                      alt={label}
                                      className="size-full object-cover"
                                    />
                                    <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-background/85 px-2 py-1 text-xs text-foreground shadow-sm">
                                      <ZoomInIcon className="size-3.5" />
                                      Perbesar
                                    </span>
                                  </button>
                                ) : (
                                  <div className="flex size-full items-center justify-center p-3 text-xs text-muted-foreground">
                                    {extractDeliveryFileName(key)}
                                  </div>
                                )}
                              </AspectRatio>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-medium text-foreground">
                        File resolusi penuh ({delivery.finalFileKeys.length})
                      </h4>
                      {!canDownloadFinal && (
                        <Badge variant="outline">
                          <LockIcon className="size-3" />
                          Terkunci hingga desain disetujui
                        </Badge>
                      )}
                    </div>

                    <ul className="flex flex-col gap-2">
                      {delivery.finalFileKeys.map((key, idx) => {
                        const fileName = extractDeliveryFileName(key)
                        const signedUrl = delivery.signedFinalUrls[idx]
                        return (
                          <li
                            key={key}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {canDownloadFinal ? (
                                <FileArchiveIcon className="size-4 shrink-0 text-foreground" />
                              ) : (
                                <LockIcon className="size-4 shrink-0 text-muted-foreground" />
                              )}
                              <span className="truncate font-medium text-foreground">
                                {fileName}
                              </span>
                            </div>

                            {canDownloadFinal ? (
                              signedUrl ? (
                                <a
                                  href={signedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download={fileName}
                                  className={buttonVariants({
                                    variant: 'outline',
                                    size: 'sm',
                                  })}
                                >
                                  <DownloadIcon data-icon="inline-start" />
                                  Unduh File
                                </a>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={busyAction !== null}
                                  onClick={() => handleOnDemandFinalDownload(key)}
                                >
                                  <DownloadIcon data-icon="inline-start" />
                                  Unduh File
                                </Button>
                              )
                            ) : (
                              <span className="text-muted-foreground">
                                Terbuka otomatis setelah persetujuan akhir
                              </span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <Dialog
          open={zoomedPreview !== null}
          onOpenChange={(open) => {
            if (!open) setZoomedPreview(null)
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {zoomedPreview?.label ?? 'Preview Desain'}
              </DialogTitle>
            </DialogHeader>
            {zoomedPreview && (
              <div className="overflow-hidden rounded-md border border-border bg-muted">
                <img
                  src={zoomedPreview.url}
                  alt={zoomedPreview.label}
                  className="max-h-96 w-full object-contain"
                />
              </div>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
