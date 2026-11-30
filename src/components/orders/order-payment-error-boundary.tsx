import { useRouter } from '@tanstack/react-router'
import { AlertCircleIcon, RefreshCwIcon } from 'lucide-react'
import { AppShell } from '@/components/layout/app-shell'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

/** Resilient error boundary inside `max-w-4xl` layout for `/orders/$orderId/payment`. */
export function OrderPaymentErrorBoundary({
  error,
  reset,
}: {
  error: unknown
  reset?: () => void
}) {
  const router = useRouter()

  if (error) {
    console.error('Order payment route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/orders/payment-error" maxWidth="focused">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Halaman pembayaran belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Terjadi kendala sementara saat mengambil ringkasan tagihan atau status
          pembayaran DOKU. Coba muat ulang sebentar lagi.
        </AlertDescription>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={handleRetry}>
            <RefreshCwIcon data-icon="inline-start" />
            Coba Lagi
          </Button>
        </AlertAction>
      </Alert>
    </AppShell>
  )
}
