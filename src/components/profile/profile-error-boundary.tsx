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

interface ProfileErrorBoundaryProps {
  error: unknown
  reset?: () => void
}

/** Resilient error boundary inside `max-w-4xl` layout for `/profile`. */
export function ProfileErrorBoundary({
  error,
  reset,
}: ProfileErrorBoundaryProps) {
  const router = useRouter()

  if (error) {
    console.error('Profile route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/profile" maxWidth="focused">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Halaman profil belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Ada gangguan sementara saat mengambil data profilmu. Coba muat ulang
          sebentar lagi.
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
