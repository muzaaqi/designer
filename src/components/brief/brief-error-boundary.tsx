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

/** Resilient error boundary inside `max-w-4xl` focused layout for `/apply/$designerId`. */
export function BriefErrorBoundary({
  error,
  reset,
}: {
  error: unknown
  reset?: () => void
}) {
  const router = useRouter()

  if (error) {
    console.error('Spatial brief route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/apply/error" maxWidth="focused">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Formulir brief belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Terjadi gangguan sementara saat memuat profil desainer atau daftar
          favoritmu. Coba muat ulang sebentar lagi.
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
