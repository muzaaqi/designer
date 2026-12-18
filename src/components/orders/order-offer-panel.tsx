import { useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  LoaderCircleIcon,
  LockIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react'
import { formatBriefCurrency } from '@/lib/schema/brief'
import type { OfferStatus } from '@/lib/schema/domain'
import {
  MAX_OFFER_DELIVERABLES,
  MAX_OFFER_DURATION_DAYS,
  MAX_OFFER_PRICE_IDR,
  MAX_OFFER_REVISIONS,
  STANDARD_FREE_REVISIONS,
  formatCountdownLabel,
  sendOfferInputSchema,
} from '@/lib/schema/orders'
import type { OrderDetailData } from '@/lib/schema/orders'
import {
  acceptOfferFn,
  cancelOrderFn,
  declineOrderFn,
  rejectOfferFn,
  sendOfferFn,
} from '@/server/functions/orders'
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
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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
import { Textarea } from '@/components/ui/textarea'

export interface OrderOfferPanelProps {
  data: OrderDetailData
  onMutated: () => void
}

const POST_ACCEPTANCE_STATUSES = new Set([
  'awaiting_payment',
  'consultation',
  'in_progress',
  'delivered',
  'revision_requested',
  'completed',
])

const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  pending: 'Menunggu Klien',
  accepted: 'Disetujui',
  declined: 'Ditolak',
  superseded: 'Digantikan',
  expired: 'Kedaluwarsa',
}

function getOfferBadgeVariant(
  status: OfferStatus,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'accepted':
      return 'default'
    case 'pending':
      return 'secondary'
    case 'declined':
      return 'destructive'
    case 'superseded':
    case 'expired':
      return 'outline'
  }
}

/** Handles Designer offer quoting/superseding/declining, Client decisions, and post-acceptance scope lock. */
export function OrderOfferPanel({ data, onMutated }: OrderOfferPanelProps) {
  const router = useRouter()
  const isDesigner = data.role === 'designer'
  const status = data.effectiveStatus
  const activeOffer = data.activeOffer
  const canDesignerQuote = status === 'applied' || status === 'offered'
  const isScopeLocked =
    POST_ACCEPTANCE_STATUSES.has(status) && activeOffer !== null

  const [priceText, setPriceText] = useState(
    activeOffer ? String(activeOffer.price) : '',
  )
  const [durationText, setDurationText] = useState(
    activeOffer ? String(activeOffer.durationDays) : '14',
  )
  const [deliverables, setDeliverables] = useState<string[]>(
    activeOffer && activeOffer.deliverables.length > 0
      ? [...activeOffer.deliverables]
      : ['Denah Layout 2D', 'Render 3D Utama'],
  )
  const [maxRevisionsText, setMaxRevisionsText] = useState(
    activeOffer
      ? activeOffer.maxRevisions !== null
        ? String(activeOffer.maxRevisions)
        : ''
      : String(STANDARD_FREE_REVISIONS),
  )
  const [declineOpen, setDeclineOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [declineReason, setDeclineReason] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    setPriceText(activeOffer ? String(activeOffer.price) : '')
    setDurationText(activeOffer ? String(activeOffer.durationDays) : '14')
    setDeliverables(
      activeOffer && activeOffer.deliverables.length > 0
        ? [...activeOffer.deliverables]
        : ['Denah Layout 2D', 'Render 3D Utama'],
    )
    setMaxRevisionsText(
      activeOffer
        ? activeOffer.maxRevisions !== null
          ? String(activeOffer.maxRevisions)
          : ''
        : String(STANDARD_FREE_REVISIONS),
    )
    setDeclineReason('')
    setActionError(null)
    setDeclineOpen(false)
    setRejectOpen(false)
    setCancelOpen(false)
  }, [data.order.id, activeOffer])

  const runAction = async (label: string, fn: () => Promise<void>) => {
    if (busyAction) return
    setActionError(null)
    setBusyAction(label)
    try {
      await fn()
      onMutated()
    } catch (err) {
      setDeclineOpen(false)
      setRejectOpen(false)
      setCancelOpen(false)
      setActionError(
        err instanceof Error
          ? err.message
          : 'Permintaan belum berhasil diproses. Coba lagi sebentar lagi.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleDeliverableChange = (index: number, value: string) => {
    setDeliverables((prev) =>
      prev.map((item, idx) => (idx === index ? value : item)),
    )
  }

  const handleAddDeliverable = () => {
    if (deliverables.length >= MAX_OFFER_DELIVERABLES) return
    setDeliverables((prev) => [...prev, ''])
  }

  const handleRemoveDeliverable = (index: number) => {
    if (deliverables.length <= 1) return
    setDeliverables((prev) => prev.filter((_, idx) => idx !== index))
  }

  const handleSendOfferSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const rawPrice = Number(priceText.trim())
    const rawDuration = Number(durationText.trim())
    const trimmedMaxRev = maxRevisionsText.trim()
    const rawMaxRevisions =
      trimmedMaxRev === '' ? null : Number(trimmedMaxRev)

    const validated = sendOfferInputSchema.safeParse({
      orderId: data.order.id,
      price: Number.isFinite(rawPrice) ? rawPrice : -1,
      durationDays: Number.isFinite(rawDuration) ? rawDuration : -1,
      deliverables,
      maxRevisions:
        rawMaxRevisions === null || Number.isFinite(rawMaxRevisions)
          ? rawMaxRevisions
          : -1,
    })

    if (!validated.success) {
      setActionError(
        validated.error.issues[0]?.message || 'Isian penawaran belum valid.',
      )
      return
    }

    void runAction('sendOffer', async () => {
      await sendOfferFn({ data: validated.data })
    })
  }

  const handleDeclineBrief = () => {
    void runAction('declineOrder', async () => {
      await declineOrderFn({
        data: {
          orderId: data.order.id,
          declineReason: declineReason.trim() || null,
        },
      })
      setDeclineOpen(false)
    })
  }

  const handleAcceptOffer = () => {
    if (!activeOffer) return
    void runAction('acceptOffer', async () => {
      await acceptOfferFn({
        data: { orderId: data.order.id, offerId: activeOffer.id },
      })
    })
  }

  const handleRejectOffer = () => {
    if (!activeOffer) return
    void runAction('rejectOffer', async () => {
      await rejectOfferFn({
        data: { orderId: data.order.id, offerId: activeOffer.id },
      })
      setRejectOpen(false)
    })
  }

  const handleCancelOrder = () => {
    void runAction('cancelOrder', async () => {
      await cancelOrderFn({ data: { orderId: data.order.id } })
      setCancelOpen(false)
    })
  }

  const canClientCancel =
    !isDesigner &&
    (status === 'applied' ||
      status === 'offered' ||
      status === 'awaiting_payment')

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Penawaran &amp; Keputusan</CardTitle>
          {isScopeLocked && (
            <Badge variant="secondary">
              <LockIcon />
              Harga &amp; lingkup terkunci
            </Badge>
          )}
        </div>
        <CardDescription>
          {isDesigner
            ? 'Tentukan harga final, estimasi durasi pengerjaan, daftar deliverables, dan batas revisi opsional.'
            : 'Tinjau penawaran desainer sebelum menyetujui dan melanjutkan pembayaran escrow.'}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-5">
          {actionError && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Aksi tidak dapat diproses</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}

          {isScopeLocked && (
            <Alert>
              <LockIcon />
              <AlertTitle>Harga &amp; lingkup terkunci</AlertTitle>
              <AlertDescription>
                Penawaran final sebesar{' '}
                <span className="font-semibold tabular-nums">
                  {formatBriefCurrency(activeOffer.price)}
                </span>{' '}
                ({activeOffer.durationDays} hari kerja) sudah disetujui dan
                tidak dapat diubah pada pesanan ini.
              </AlertDescription>
            </Alert>
          )}

          {activeOffer && (
            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-xs text-muted-foreground">
                    {status === 'offered'
                      ? 'Penawaran Aktif'
                      : 'Penawaran Disetujui / Terakhir'}
                  </span>
                  <p className="mt-0.5 text-2xl font-semibold text-foreground tabular-nums">
                    {formatBriefCurrency(activeOffer.price)}
                  </p>
                </div>
                <Badge variant={getOfferBadgeVariant(activeOffer.status)}>
                  {OFFER_STATUS_LABELS[activeOffer.status]}
                </Badge>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <span className="text-xs text-muted-foreground">
                    Estimasi Durasi
                  </span>
                  <p className="font-medium text-foreground tabular-nums">
                    {activeOffer.durationDays} hari (dihitung saat Mulai Kerja)
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    Batas Revisi
                  </span>
                  <p className="font-medium text-foreground tabular-nums">
                    {activeOffer.maxRevisions !== null
                      ? `Maksimal ${activeOffer.maxRevisions} kali`
                      : 'Fleksibel (sesuai diskusi)'}
                  </p>
                </div>
                {status === 'offered' && (
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Batas Berlaku
                    </span>
                    <p className="font-medium text-foreground tabular-nums">
                      {formatCountdownLabel(activeOffer.expiresAt) ||
                        'Batas waktu berakhir'}
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-3 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">
                  Deliverables yang Disertakan
                </span>
                <ul className="mt-1.5 flex flex-col gap-1 text-sm text-foreground">
                  {activeOffer.deliverables.map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <CheckCircle2Icon className="size-3.5 shrink-0 text-success" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {!isDesigner && status === 'applied' && (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              Desainer sedang meninjau Brief Card kamu. Penawaran harga dan
              jadwal kerja akan muncul di bagian ini setelah dikirim (maksimal
              48 jam).
            </p>
          )}

          {!isDesigner &&
            status === 'offered' &&
            activeOffer?.status === 'pending' && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="lg"
                  disabled={busyAction !== null}
                  onClick={handleAcceptOffer}
                >
                  {busyAction === 'acceptOffer' ? (
                    <LoaderCircleIcon
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <CheckCircle2Icon data-icon="inline-start" />
                  )}
                  Terima &amp; Bayar
                </Button>

                <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
                  <AlertDialogTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyAction !== null}
                      >
                        <XCircleIcon data-icon="inline-start" />
                        Tolak Penawaran
                      </Button>
                    }
                  />
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Tolak penawaran ini?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Menolak penawaran akan menutup pesanan secara permanen.
                        Jika hanya ingin mengubah harga atau lingkup, diskusikan
                        di Chat terlebih dahulu agar desainer dapat mengirim
                        penawaran baru.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={busyAction !== null}>
                        Kembali
                      </AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        disabled={busyAction !== null}
                        onClick={handleRejectOffer}
                      >
                        {busyAction === 'rejectOffer' ? (
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : null}
                        Ya, Tolak Penawaran
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}

          {!isDesigner && status === 'awaiting_payment' && (
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={`/orders/${data.order.id}/payment`}
                onClick={(event) => {
                  if (
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.shiftKey
                  ) {
                    return
                  }
                  event.preventDefault()
                  void router.navigate({
                    href: `/orders/${data.order.id}/payment`,
                  })
                }}
                className={buttonVariants({ size: 'lg' })}
              >
                Lanjut ke Pembayaran DOKU
              </a>
            </div>
          )}

          {status === 'consultation' && (
            <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
              {isDesigner
                ? 'Dana klien sudah masuk escrow. Lanjutkan koordinasi melalui Chat dan mulai pengerjaan melalui panel Hasil Desain & Persetujuan.'
                : 'Dana Anda aman di escrow. Diskusikan detail awal lewat Chat sambil menunggu desainer memulai pengerjaan di panel Hasil Desain & Persetujuan.'}
            </p>
          )}

          {canClientCancel && (
            <div className="flex justify-end border-t border-border pt-3">
              <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
                <AlertDialogTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyAction !== null}
                    >
                      Batalkan Pesanan
                    </Button>
                  }
                />
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Batalkan pesanan ini?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Pesanan belum dibayar sehingga masih dapat dibatalkan.
                      Tindakan ini bersifat final dan tidak dapat diurungkan.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={busyAction !== null}>
                      Batal
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={busyAction !== null}
                      onClick={handleCancelOrder}
                    >
                      {busyAction === 'cancelOrder' ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : null}
                      Ya, Batalkan Pesanan
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}

          {isDesigner && canDesignerQuote && (
            <div className="flex flex-col gap-4 border-t border-border pt-4">
              {status === 'offered' && (
                <Alert>
                  <AlertTitle>Kirim penawaran pengganti (supersede)</AlertTitle>
                  <AlertDescription>
                    Penawaran sebelumnya sedang aktif menunggu keputusan klien.
                    Mengirim penawaran baru di bawah ini otomatis akan
                    menggantikan penawaran sebelumnya dengan masa berlaku 24 jam
                    baru.
                  </AlertDescription>
                </Alert>
              )}

              <form
                onSubmit={handleSendOfferSubmit}
                className="flex flex-col gap-4"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="offer-price-input">
                      Harga Penawaran (Rp)
                    </Label>
                    <Input
                      id="offer-price-input"
                      name="price"
                      type="number"
                      min={1}
                      max={MAX_OFFER_PRICE_IDR}
                      step={1}
                      value={priceText}
                      onChange={(event) => setPriceText(event.target.value)}
                      placeholder="4500000"
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="offer-duration-input">
                      Estimasi Durasi (Hari)
                    </Label>
                    <Input
                      id="offer-duration-input"
                      name="durationDays"
                      type="number"
                      min={1}
                      max={MAX_OFFER_DURATION_DAYS}
                      value={durationText}
                      onChange={(event) => setDurationText(event.target.value)}
                      placeholder="14"
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="offer-revisions-input">
                      Batas Revisi Gratis (Standar {STANDARD_FREE_REVISIONS}x)
                    </Label>
                    <Input
                      id="offer-revisions-input"
                      name="maxRevisions"
                      type="number"
                      min={0}
                      max={MAX_OFFER_REVISIONS}
                      value={maxRevisionsText}
                      onChange={(event) =>
                        setMaxRevisionsText(event.target.value)
                      }
                      placeholder="Standar 2 (kosongkan jika fleksibel)"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label>Daftar Deliverables Pekerjaan</Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={
                        deliverables.length >= MAX_OFFER_DELIVERABLES ||
                        busyAction !== null
                      }
                      onClick={handleAddDeliverable}
                    >
                      <PlusIcon data-icon="inline-start" />
                      Tambah Item
                    </Button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {deliverables.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          type="text"
                          value={item}
                          maxLength={120}
                          onChange={(event) =>
                            handleDeliverableChange(idx, event.target.value)
                          }
                          placeholder={`Contoh deliverables ${idx + 1}`}
                          required
                        />
                        {deliverables.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus deliverable ${idx + 1}`}
                            onClick={() => handleRemoveDeliverable(idx)}
                          >
                            <Trash2Icon />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  {status === 'applied' ? (
                    <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
                      <DialogTrigger
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyAction !== null}
                          >
                            Tolak Brief
                          </Button>
                        }
                      />
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Tolak brief ini?</DialogTitle>
                          <DialogDescription>
                            Opsional sertakan alasan singkat agar klien memahami
                            kondisi jadwal atau kecocokan proyek.
                          </DialogDescription>
                        </DialogHeader>

                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="decline-reason-input">
                            Alasan Penolakan (Opsional)
                          </Label>
                          <Textarea
                            id="decline-reason-input"
                            rows={3}
                            maxLength={500}
                            value={declineReason}
                            onChange={(event) =>
                              setDeclineReason(event.target.value)
                            }
                            placeholder="Contoh: Jadwal pengerjaan bulan ini sudah penuh."
                          />
                        </div>

                        <DialogFooter>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDeclineOpen(false)}
                          >
                            Batal
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={busyAction !== null}
                            onClick={handleDeclineBrief}
                          >
                            Kirim Penolakan
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  ) : (
                    <span />
                  )}

                  <Button type="submit" disabled={busyAction !== null}>
                    {busyAction === 'sendOffer' ? (
                      <LoaderCircleIcon
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    ) : (
                      <SendIcon data-icon="inline-start" />
                    )}
                    {status === 'offered'
                      ? 'Kirim Penawaran Baru'
                      : 'Kirim Penawaran'}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {data.offers.length > 1 && (
            <section
              aria-labelledby="offer-history-heading"
              className="flex flex-col gap-2 border-t border-border pt-4"
            >
              <h3
                id="offer-history-heading"
                className="text-xs font-medium text-muted-foreground uppercase"
              >
                Riwayat Penawaran ({data.offers.length})
              </h3>
              <div className="flex flex-col gap-2">
                {data.offers.map((offer) => (
                  <div
                    key={offer.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-foreground tabular-nums">
                      {formatBriefCurrency(offer.price)} · {offer.durationDays}{' '}
                      hari
                    </span>
                    <Badge variant={getOfferBadgeVariant(offer.status)}>
                      {OFFER_STATUS_LABELS[offer.status]}
                    </Badge>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
