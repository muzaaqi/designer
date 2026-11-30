import type { MouseEvent } from 'react'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  ClockIcon,
  CreditCardIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
} from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import { formatBriefCurrency } from '@/lib/schema/brief'
import { formatCountdownLabel } from '@/lib/schema/orders'
import { ROOM_CATEGORY_LABELS } from '@/lib/schema/profile'
import {
  ORDER_PAYMENT_MAX_POLL_MS,
  ORDER_PAYMENT_POLL_INTERVAL_MS,
} from '@/lib/schema/payments'
import type { OrderPaymentSummary } from '@/lib/schema/payments'
import {
  createOrReuseOrderPaymentFn,
  getOrderPaymentSummaryFn,
  reconcileOrderPaymentFn,
} from '@/server/functions/payments'
import { AppShell } from '@/components/layout/app-shell'
import { OrderStatusBadge } from '@/components/orders/order-status-badge'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Separator } from '@/components/ui/separator'

export interface OrderPaymentViewProps {
  orderId: string
  viewer: SessionUser
  initialSummary: OrderPaymentSummary | null
  returnedFromDoku: boolean
}

function getSafeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message
  }
  return fallback
}

/** Focused payment & DOKU return-polling workspace (`/orders/$orderId/payment`, `max-w-4xl`, no bottom nav). */
export function OrderPaymentView({
  orderId,
  viewer,
  initialSummary,
  returnedFromDoku,
}: OrderPaymentViewProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [actionError, setActionError] = useState<string | null>(null)
  const [isRedirecting, setIsRedirecting] = useState(false)
  const [isCheckingStatus, setIsCheckingStatus] = useState(false)
  const [pollTimedOut, setPollTimedOut] = useState(false)

  const paymentQueryKey = ['order-payment', orderId] as const
  const orderHref = `/orders/${orderId}`

  const handleNavigateOrder = (event: MouseEvent<HTMLAnchorElement>) => {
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
    void router.navigate({ href: orderHref })
  }

  const { data: summary } = useQuery({
    queryKey: paymentQueryKey,
    initialData: initialSummary,
    queryFn: async () =>
      getOrderPaymentSummaryFn({
        data: {
          orderId,
          reconcile: returnedFromDoku || Boolean(initialSummary?.payment),
        },
      }),
    refetchInterval: (query) => {
      const current = query.state.data
      if (!current || current.effectiveStatus !== 'awaiting_payment') {
        return false
      }
      if (pollTimedOut) {
        return false
      }
      const hasPendingInvoice = current.payment?.status === 'pending'
      if (!returnedFromDoku && !hasPendingInvoice) {
        return false
      }
      return ORDER_PAYMENT_POLL_INTERVAL_MS
    },
  })

  const shouldTrackPollTimeout =
    summary?.effectiveStatus === 'awaiting_payment' &&
    (returnedFromDoku || summary.payment?.status === 'pending') &&
    !pollTimedOut

  useEffect(() => {
    if (!shouldTrackPollTimeout) {
      return
    }
    const timer = window.setTimeout(() => {
      setPollTimedOut(true)
    }, ORDER_PAYMENT_MAX_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [shouldTrackPollTimeout])

  const isPaid = summary?.isPaid ?? false
  useEffect(() => {
    if (isPaid && returnedFromDoku) {
      void router.invalidate()
    }
  }, [isPaid, returnedFromDoku, router])

  if (!summary) {
    return (
      <AppShell
        user={viewer}
        pathname={`/orders/${orderId}/payment`}
        maxWidth="focused"
      >
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CreditCardIcon />
            </EmptyMedia>
            <EmptyTitle>Tagihan tidak ditemukan</EmptyTitle>
            <EmptyDescription>
              Pesanan belum memiliki penawaran yang disetujui atau kamu tidak
              terdaftar sebagai Client pada pesanan ini.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              render={<a href={orderHref} onClick={handleNavigateOrder} />}
            >
              <ArrowLeftIcon data-icon="inline-start" />
              Kembali ke Detail Pesanan
            </Button>
          </EmptyContent>
        </Empty>
      </AppShell>
    )
  }

  const deadlineCountdown = formatCountdownLabel(summary.paymentExpiresAt)
  const isPollingActive =
    summary.effectiveStatus === 'awaiting_payment' &&
    (returnedFromDoku || summary.payment?.status === 'pending') &&
    !pollTimedOut

  const handlePayWithDoku = async () => {
    setActionError(null)
    setIsRedirecting(true)
    try {
      const result = await createOrReuseOrderPaymentFn({ data: { orderId } })
      window.location.assign(result.paymentUrl)
    } catch (err) {
      setIsRedirecting(false)
      setActionError(
        getSafeErrorMessage(
          err,
          'Gagal membuat tautan pembayaran DOKU. Silakan coba lagi.',
        ),
      )
    }
  }

  const handleCheckStatus = async () => {
    setActionError(null)
    setIsCheckingStatus(true)
    try {
      const updated = await reconcileOrderPaymentFn({ data: { orderId } })
      if (updated) {
        queryClient.setQueryData(paymentQueryKey, updated)
        if (updated.isPaid || updated.isExpired) {
          void router.invalidate()
        }
      }
      setPollTimedOut(false)
    } catch (err) {
      setActionError(
        getSafeErrorMessage(
          err,
          'Gagal memeriksa status pembayaran. Coba beberapa saat lagi.',
        ),
      )
    } finally {
      setIsCheckingStatus(false)
    }
  }

  return (
    <AppShell
      user={viewer}
      pathname={`/orders/${orderId}/payment`}
      maxWidth="focused"
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            render={<a href={orderHref} onClick={handleNavigateOrder} />}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Kembali ke Detail Pesanan
          </Button>
          <OrderStatusBadge status={summary.effectiveStatus} />
        </div>

        <header className="flex flex-col gap-1">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
            Pembayaran Escrow Pesanan
          </h1>
          <p className="text-sm text-muted-foreground">
            Pembayaran penuh diproses melalui DOKU Checkout dan ditahan aman
            hingga kamu menyetujui hasil desain akhir.
          </p>
        </header>

        {actionError && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Pembayaran belum berhasil diproses</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}

        {summary.isPaid && (
          <Alert>
            <CheckCircle2Icon />
            <AlertTitle>Pembayaran Diterima &amp; Masuk Escrow</AlertTitle>
            <AlertDescription>
              Dana sebesar {formatBriefCurrency(summary.offer.price)} telah
              terverifikasi
              {summary.payment?.paymentMethod
                ? ` melalui ${summary.payment.paymentMethod}`
                : ''}{' '}
              dan ditahan di escrow. Desainer siap berkonsultasi sebelum mulai
              mengerjakan proyek.
            </AlertDescription>
            <AlertAction>
              <Button
                render={<a href={orderHref} onClick={handleNavigateOrder} />}
              >
                Buka Workspace
              </Button>
            </AlertAction>
          </Alert>
        )}

        {summary.isExpired && (
          <Alert variant="destructive">
            <ClockIcon />
            <AlertTitle>Waktu Bayar Habis</AlertTitle>
            <AlertDescription>
              Batas waktu pembayaran 24 jam telah berakhir sehingga pesanan ini
              ditutup otomatis. Kamu dapat mengajukan Brief baru kapan saja.
            </AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                render={<a href={orderHref} onClick={handleNavigateOrder} />}
              >
                Lihat Pesanan
              </Button>
            </AlertAction>
          </Alert>
        )}

        {summary.effectiveStatus === 'cancelled' && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>Pesanan Dibatalkan</AlertTitle>
            <AlertDescription>
              Pesanan ini telah dibatalkan sebelum pembayaran diselesaikan.
            </AlertDescription>
          </Alert>
        )}

        {isPollingActive && (
          <Alert>
            <LoaderCircleIcon className="animate-spin" />
            <AlertTitle>Menunggu Konfirmasi Pembayaran DOKU</AlertTitle>
            <AlertDescription>
              Halaman ini otomatis memeriksa status transaksi setiap beberapa
              detik hingga pembayaran terkonfirmasi dan pesanan masuk tahap
              konsultasi.
            </AlertDescription>
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCheckingStatus}
                onClick={handleCheckStatus}
              >
                <RefreshCwIcon data-icon="inline-start" />
                Periksa Status
              </Button>
            </AlertAction>
          </Alert>
        )}

        {pollTimedOut && summary.effectiveStatus === 'awaiting_payment' && (
          <Alert>
            <ClockIcon />
            <AlertTitle>Belum menerima notifikasi selesai dari DOKU</AlertTitle>
            <AlertDescription>
              Jika kamu sudah menyelesaikan transfer atau QRIS di DOKU, klik
              tombol di samping untuk memeriksa ulang status transaksi.
            </AlertDescription>
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCheckingStatus}
                onClick={handleCheckStatus}
              >
                <RefreshCwIcon data-icon="inline-start" />
                Periksa Status Sekarang
              </Button>
            </AlertAction>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <CardTitle>{summary.designerName}</CardTitle>
                <CardDescription>
                  Kategori ruang: {ROOM_CATEGORY_LABELS[summary.roomCategory]}
                </CardDescription>
              </div>
              {summary.payment?.invoiceNumber && (
                <Badge variant="outline">
                  Invoice: {summary.payment.invoiceNumber}
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent>
            <div className="flex flex-col gap-5">
              <div className="grid gap-4 text-sm sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Estimasi Durasi</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {summary.offer.durationDays} hari kerja
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Kuota Revisi</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {summary.offer.maxRevisions === null
                      ? 'Sesuai diskusi paket'
                      : `${summary.offer.maxRevisions} kali revisi`}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground">
                    Batas Pembayaran (24 jam)
                  </span>
                  <span className="font-medium text-foreground tabular-nums">
                    {summary.isPaid
                      ? 'Lunas'
                      : summary.isExpired
                        ? 'Waktu habis'
                        : (deadlineCountdown ?? 'Aktif 24 jam')}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-foreground">
                  Lingkup Deliverables Terkunci
                </span>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
                  {summary.offer.deliverables.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <Separator />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm text-muted-foreground">
                    Total Tagihan (Pembayaran Penuh)
                  </span>
                  <span className="text-2xl font-semibold text-foreground tabular-nums">
                    {formatBriefCurrency(summary.offer.price)}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ShieldCheckIcon className="size-4 shrink-0" />
                  <span>
                    Escrow terlindungi — harga &amp; lingkup terkunci penuh
                  </span>
                </div>
              </div>
            </div>
          </CardContent>

          {summary.canPay && (
            <CardFooter>
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    size="lg"
                    disabled={isRedirecting || isCheckingStatus}
                    onClick={handlePayWithDoku}
                  >
                    {isRedirecting ? (
                      <LoaderCircleIcon
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    ) : (
                      <CreditCardIcon data-icon="inline-start" />
                    )}
                    Bayar via DOKU
                  </Button>

                  {summary.payment?.dokuPaymentUrl && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isRedirecting || isCheckingStatus}
                      onClick={handleCheckStatus}
                    >
                      <RefreshCwIcon data-icon="inline-start" />
                      Periksa Status Pembayaran
                    </Button>
                  )}
                </div>

                <span className="text-xs text-muted-foreground">
                  QRIS, Virtual Account, e-Wallet &amp; Kartu Kredit via DOKU
                  Checkout
                </span>
              </div>
            </CardFooter>
          )}
        </Card>
      </div>
    </AppShell>
  )
}
