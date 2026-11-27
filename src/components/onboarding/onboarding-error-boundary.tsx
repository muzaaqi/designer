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

interface OnboardingErrorBoundaryProps {
  error: unknown
  reset?: () => void
}

/** Resilient error boundary inside `max-w-4xl` focused layout for `/onboarding`. */
export function OnboardingErrorBoundary({
  error,
  reset,
}: OnboardingErrorBoundaryProps) {
  const router = useRouter()

  if (error) {
    console.error('Onboarding route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <AppShell user={null} pathname="/onboarding" maxWidth="focused">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Halaman pemilihan peran belum bisa dimuat</AlertTitle>
        <AlertDescription>
          Ada gangguan sementara saat memeriksa sesi akunmu. Coba muat ulang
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
