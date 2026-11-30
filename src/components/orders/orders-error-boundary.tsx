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

/** Resilient error boundary inside `max-w-4xl` layout for `/orders`. */
export function OrdersErrorBoundary({
  error,
  reset,
}: {
  error: unknown
  reset?: () => void
}) {
  const router = useRouter()

  if (error) {
    console.error('Orders hub route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/orders" maxWidth="focused">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Daftar pesanan belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Ada kendala sementara saat memuat ringkasan pesanan dan saldo
          transaksimu. Coba muat ulang sebentar lagi.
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
