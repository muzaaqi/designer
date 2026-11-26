import { useRouter } from '@tanstack/react-router'
import { AlertCircleIcon, RefreshCwIcon } from 'lucide-react'
import { LandingBottomNav } from '@/components/landing/landing-bottom-nav'
import { LandingFooter } from '@/components/landing/landing-footer'
import { LandingNavbar } from '@/components/landing/landing-navbar'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface LandingErrorBoundaryProps {
  error: unknown
  reset?: () => void
}

export function LandingErrorBoundary({
  error,
  reset,
}: LandingErrorBoundaryProps) {
  const router = useRouter()

  if (error) {
    console.error('Landing page route error:', error)
  }

  const handleRetry = () => {
    reset?.()
    void router.invalidate()
  }

  return (
    <div className="flex min-h-screen flex-col">
      <LandingNavbar />
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-center px-4 py-16 sm:px-6">
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Halaman beranda belum bisa dimuat</AlertTitle>
          <AlertDescription>
            Ada gangguan sementara saat mengambil daftar desainer dan inspirasi
            ruang. Coba muat ulang sebentar lagi.
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={handleRetry}>
              <RefreshCwIcon data-icon="inline-start" />
              Coba Lagi
            </Button>
          </AlertAction>
        </Alert>
      </main>
      <LandingFooter />
      <LandingBottomNav />
    </div>
  )
}
