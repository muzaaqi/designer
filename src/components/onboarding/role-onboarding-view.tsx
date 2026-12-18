import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckIcon,
  CompassIcon,
  HomeIcon,
  LoaderCircleIcon,
} from 'lucide-react'
import { authClient } from '#/lib/auth-client'
import type {
  OnboardingResult,
  OnboardingRole,
  SessionUser,
} from '@/lib/schema/auth'
import { completeOnboardingFn } from '@/server/functions/auth'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface RoleOptionConfig {
  role: OnboardingRole
  title: string
  subtitle: string
  description: string
  highlights: readonly string[]
}

const ROLE_OPTIONS: readonly RoleOptionConfig[] = [
  {
    role: 'client',
    title: 'Client',
    subtitle: 'Untuk pemilik rumah atau penyewa ruang',
    description:
      'Cari desainer interior sesuai gaya ruang, kirim ukuran serta foto kondisi ruang asli, tinjau penawaran harga, dan pantau revisi hingga desain siap pakai.',
    highlights: [
      'Cari desainer & simpan inspirasi Favorit',
      'Kirim brief 3 langkah beserta foto ruang',
      'Terima penawaran harga tetap & pantau revisi',
    ],
  },
  {
    role: 'designer',
    title: 'Desainer',
    subtitle: 'Untuk desainer interior lepas',
    description:
      'Kelola profil terpadu beserta galeri karya, tinjau brief ruang terstruktur dari klien, ajukan penawaran harga kustom, dan kirim hasil desain per versi.',
    highlights: [
      'Profil publik terpadu dengan seksi karya',
      'Terima brief lengkap ukuran & foto ruangan',
      'Ajukan harga kustom & unggah versi desain',
    ],
  },
]

export interface RoleOnboardingViewProps {
  user: SessionUser
  initialIntent: OnboardingRole | null
  redirectTo?: string | null
  onSubmitRole?: (
    role: OnboardingRole,
    redirectTo?: string | null,
  ) => Promise<OnboardingResult>
}

function renderRoleIcon(role: OnboardingRole) {
  return role === 'client' ? (
    <HomeIcon className="size-5" />
  ) : (
    <CompassIcon className="size-5" />
  )
}

/** Submits the chosen role, refreshes client session nanostore best-effort, and navigates away. */
export async function submitOnboardingChoice(params: {
  role: OnboardingRole
  redirectTo?: string | null
  submitRole: (
    role: OnboardingRole,
    redirectTo?: string | null,
  ) => Promise<OnboardingResult>
  refreshSession?: () => Promise<unknown>
  navigateTo: (href: string) => Promise<unknown>
}): Promise<OnboardingResult> {
  const result = await params.submitRole(params.role, params.redirectTo)

  if (params.refreshSession) {
    try {
      await params.refreshSession()
    } catch {
      // Role is already committed; avoid bouncing an onboarded user back into ROLE_ALREADY_SET.
    }
  }

  await params.navigateTo(result.redirectTo)
  return result
}

/** Focused onboarding role picker enforcing one permanent role per account. */
export function RoleOnboardingView({
  user,
  initialIntent,
  redirectTo = null,
  onSubmitRole,
}: RoleOnboardingViewProps) {
  const router = useRouter()
  const { refetch: refetchSession } = authClient.useSession()
  const [selectedRole, setSelectedRole] = useState<OnboardingRole | null>(
    initialIntent,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const handleConfirmRole = async () => {
    if (!selectedRole || isSubmitting) {
      return
    }

    setSubmitError(null)
    setIsSubmitting(true)

    try {
      await submitOnboardingChoice({
        role: selectedRole,
        redirectTo,
        submitRole:
          onSubmitRole ??
          ((role, target) =>
            completeOnboardingFn({
              data: { role, redirectTo: target },
            })),
        refreshSession: refetchSession,
        navigateTo: (href) =>
          router.navigate({
            href,
            replace: true,
          }),
      })
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan peran akun. Periksa koneksi lalu coba lagi.',
      )
      setIsSubmitting(false)
    }
  }

  const submitLabel =
    selectedRole === 'client'
      ? 'Lanjutkan sebagai Client'
      : selectedRole === 'designer'
        ? 'Lanjutkan sebagai Desainer'
        : 'Pilih peran akun terlebih dahulu'

  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-3 border-b border-border pb-6">
        <span className="text-xs font-bold tracking-widest text-terracotta uppercase">
          Langkah Pertama
        </span>
        <h1 className="font-serif-editorial text-3xl font-normal tracking-tight text-foreground sm:text-4xl">
          Pilih Peran Akunmu
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Selamat datang,{' '}
          <span className="font-medium text-foreground">
            {user.name || user.email}
          </span>
          . Satu akun hanya dapat memiliki satu peran permanen agar alur brief,
          penawaran, dan ruang kerja pesanan tetap jelas dan teratur.
        </p>
      </div>

      {submitError && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Peran belum bisa disimpan</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      )}

      <div
        role="group"
        aria-label="Pilihan peran akun"
        className="grid grid-cols-1 gap-5 md:grid-cols-2"
      >
        {ROLE_OPTIONS.map((option) => {
          const isSelected = selectedRole === option.role

          return (
            <button
              key={option.role}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                setSelectedRole(option.role)
                setSubmitError(null)
              }}
              className={cn(
                'flex h-full cursor-pointer flex-col justify-between gap-6 rounded-xl border p-6 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                isSelected
                  ? 'border-primary bg-secondary/45 shadow-sm'
                  : 'border-border bg-card hover:bg-muted/50',
              )}
            >
              <div className="flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={cn(
                      'inline-flex size-11 items-center justify-center rounded-lg border',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted text-foreground',
                    )}
                  >
                    {renderRoleIcon(option.role)}
                  </span>

                  {isSelected && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground">
                      <CheckIcon className="size-3.5" />
                      Dipilih
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-serif-editorial text-2xl font-normal text-foreground">
                    {option.title}
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                    {option.subtitle}
                  </p>
                </div>

                <p className="text-sm leading-relaxed text-muted-foreground">
                  {option.description}
                </p>
              </div>

              <ul className="flex flex-col gap-2 border-t border-border pt-4 text-xs text-foreground">
                {option.highlights.map((highlight) => (
                  <li key={highlight} className="flex items-start gap-2">
                    <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-terracotta" />
                    <span>{highlight}</span>
                  </li>
                ))}
              </ul>
            </button>
          )
        })}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          Pilihan peran bersifat tetap untuk akun ini dan akan menentukan menu
          aplikasi serta alur pesananmu.
        </p>

        <Button
          size="lg"
          disabled={!selectedRole || isSubmitting}
          onClick={() => {
            void handleConfirmRole()
          }}
        >
          {isSubmitting ? (
            <>
              <LoaderCircleIcon
                data-icon="inline-start"
                className="animate-spin"
              />
              Menyimpan peran...
            </>
          ) : (
            <>
              {submitLabel}
              {selectedRole && <ArrowRightIcon data-icon="inline-end" />}
            </>
          )}
        </Button>
      </div>
    </section>
  )
}
