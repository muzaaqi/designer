import { useState } from 'react'
import {
  AlertCircleIcon,
  LoaderCircleIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import type { AdminPortfolioRow, AdminReviewRow } from '@/lib/schema/admin'
import {
  deletePortfolioItemByAdminFn,
  deleteReviewByAdminFn,
} from '@/server/functions/admin'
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
} from '@/components/ui/alert-dialog'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'

export interface AdminModerationPanelProps {
  reviews: readonly AdminReviewRow[]
  portfolioItems: readonly AdminPortfolioRow[]
  onMutated: () => Promise<void> | void
}

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
})

function formatShortDate(iso: string): string {
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : dateFormatter.format(parsed)
}

/** Provides Admin moderation controls to inspect and remove inappropriate reviews or portfolio works. */
export function AdminModerationPanel({
  reviews,
  portfolioItems,
  onMutated,
}: AdminModerationPanelProps) {
  const [targetReview, setTargetReview] = useState<AdminReviewRow | null>(null)
  const [targetPortfolio, setTargetPortfolio] =
    useState<AdminPortfolioRow | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleConfirmDeleteReview = () => {
    if (!targetReview || isDeleting) return
    void (async () => {
      setIsDeleting(true)
      setErrorMessage(null)
      try {
        await deleteReviewByAdminFn({ data: { reviewId: targetReview.id } })
        setTargetReview(null)
        await onMutated()
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Gagal menghapus ulasan.',
        )
        setTargetReview(null)
      } finally {
        setIsDeleting(false)
      }
    })()
  }

  const handleConfirmDeletePortfolio = () => {
    if (!targetPortfolio || isDeleting) return
    void (async () => {
      setIsDeleting(true)
      setErrorMessage(null)
      try {
        await deletePortfolioItemByAdminFn({
          data: { portfolioItemId: targetPortfolio.id },
        })
        setTargetPortfolio(null)
        await onMutated()
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Gagal menghapus karya portofolio.',
        )
        setTargetPortfolio(null)
      } finally {
        setIsDeleting(false)
      }
    })()
  }

  return (
    <div className="flex flex-col gap-6">
      {errorMessage && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Aksi moderasi gagal</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Moderasi Ulasan ({reviews.length})</CardTitle>
          <CardDescription>
            Tinjau ulasan terverifikasi dari pesanan selesai dan hapus ulasan
            yang melanggar pedoman komunitas.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {reviews.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Belum ada ulasan pesanan yang masuk.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        <StarIcon className="size-3 text-terracotta" />
                        {rev.rating} / 5
                      </Badge>
                      <span className="text-xs font-medium text-foreground">
                        {rev.clientName} → {rev.designerName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {getRoomCategoryLabel(rev.roomCategory)} ·{' '}
                        {formatShortDate(rev.createdAt)}
                      </span>
                    </div>

                    <p className="text-sm text-foreground">
                      {rev.comment || 'Tanpa komentar tertulis.'}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isDeleting}
                    onClick={() => setTargetReview(rev)}
                  >
                    <Trash2Icon data-icon="inline-start" />
                    Hapus Ulasan
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Separator />

      <Card>
        <CardHeader>
          <CardTitle>Moderasi Portofolio ({portfolioItems.length})</CardTitle>
          <CardDescription>
            Tinjau karya portofolio yang tampil di halaman Explore dan hapus
            konten yang tidak sesuai. Jika karya sampul dihapus, karya
            berikutnya otomatis menjadi sampul.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {portfolioItems.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Belum ada karya portofolio yang diunggah desainer.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {portfolioItems.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
                >
                  <AspectRatio ratio={4 / 3}>
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      className="size-full object-cover"
                    />
                  </AspectRatio>
                  <div className="flex flex-1 flex-col justify-between gap-3 p-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">
                          {getRoomCategoryLabel(item.category)}
                        </Badge>
                        {item.isCover && <Badge variant="secondary">Cover</Badge>}
                      </div>
                      <h3 className="text-sm font-semibold text-foreground">
                        {item.title}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {item.designerName}
                        {item.completionYear ? ` · ${item.completionYear}` : ''}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => setTargetPortfolio(item)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      Hapus Karya
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={targetReview !== null}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setTargetReview(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus ulasan ini secara permanen?</AlertDialogTitle>
            <AlertDialogDescription>
              {targetReview
                ? `Ulasan bintang ${targetReview.rating} dari ${targetReview.clientName} untuk ${targetReview.designerName} akan dihapus dari profil desainer dan halaman Explore.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={handleConfirmDeleteReview}
            >
              {isDeleting ? (
                <LoaderCircleIcon
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : null}
              Ya, Hapus Ulasan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={targetPortfolio !== null}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setTargetPortfolio(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Hapus karya portofolio ini secara permanen?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {targetPortfolio
                ? `Karya "${targetPortfolio.title}" milik ${targetPortfolio.designerName} akan dihapus dari galeri publik dan daftar favorit klien.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={handleConfirmDeletePortfolio}
            >
              {isDeleting ? (
                <LoaderCircleIcon
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : null}
              Ya, Hapus Karya
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
