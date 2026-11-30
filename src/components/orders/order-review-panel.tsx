import { useEffect, useState } from 'react'
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  LoaderCircleIcon,
  StarIcon,
} from 'lucide-react'
import {
  submitOrderReviewInputSchema,
} from '@/lib/schema/deliveries'
import type { OrderReviewItem } from '@/lib/schema/deliveries'
import type { OrderStatus } from '@/lib/schema/domain'
import { submitOrderReviewFn } from '@/server/functions/deliveries'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export interface OrderReviewPanelProps {
  orderId: string
  status: OrderStatus
  isDesigner: boolean
  review: OrderReviewItem | null
  onReviewSubmitted?: () => Promise<void> | void
}

const STAR_OPTIONS = [1, 2, 3, 4, 5] as const

const reviewDateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
})

function formatReviewDate(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return reviewDateFormatter.format(parsed)
}

/**
 * Completed-order verified review card & 1–5 star rating submission panel
 * inside `/orders/$orderId` (`FR-18b`).
 */
export function OrderReviewPanel({
  orderId,
  status,
  isDesigner,
  review,
  onReviewSubmitted,
}: OrderReviewPanelProps) {
  const [rating, setRating] = useState<number>(5)
  const [comment, setComment] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    setRating(5)
    setComment('')
    setErrorMessage(null)
  }, [orderId])

  if (status !== 'completed') {
    return null
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = submitOrderReviewInputSchema.safeParse({
      orderId,
      rating,
      comment: comment.trim() || undefined,
    })

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message || 'Isian ulasan belum valid.',
      )
      return
    }

    void (async () => {
      setIsSubmitting(true)
      setErrorMessage(null)
      try {
        await submitOrderReviewFn({ data: parsed.data })
        await onReviewSubmitted?.()
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Gagal mengirim ulasan pesanan.',
        )
      } finally {
        setIsSubmitting(false)
      }
    })()
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Ulasan &amp; Rating Pesanan</CardTitle>
          {review && (
            <Badge variant="outline">
              <CheckCircle2Icon className="size-3.5 text-success" />
              Ulasan Terverifikasi
            </Badge>
          )}
        </div>
        <CardDescription>
          {review
            ? 'Penilaian klien untuk hasil akhir pesanan ini tampil di profil dan direktori desainer.'
            : isDesigner
              ? 'Ulasan dari klien setelah proyek selesai akan tampil di profil publik Anda.'
              : 'Bagikan penilaian bintang 1–5 dan pengalaman bekerja dengan desainer ini.'}
        </CardDescription>
      </CardHeader>

      <CardContent>
        {review ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div
                  className="flex items-center gap-0.5"
                  aria-label={`${review.rating} dari 5 bintang`}
                >
                  {STAR_OPTIONS.map((star) => (
                    <StarIcon
                      key={star}
                      className={
                        star <= review.rating
                          ? 'size-4 fill-warning text-warning'
                          : 'size-4 text-muted-foreground'
                      }
                    />
                  ))}
                </div>
                <span className="text-sm font-medium text-foreground tabular-nums">
                  {review.rating} dari 5 bintang
                </span>
              </div>
              <time className="text-xs text-muted-foreground">
                {formatReviewDate(review.createdAt)}
              </time>
            </div>

            {review.comment && (
              <p className="text-sm whitespace-pre-line text-foreground">
                {review.comment}
              </p>
            )}
          </div>
        ) : isDesigner ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            Menunggu ulasan dari klien untuk pesanan yang telah selesai.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {errorMessage && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertTitle>Ulasan belum dapat dikirim</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-2">
              <Label>Penilaian Bintang (1–5)</Label>
              <div
                role="radiogroup"
                aria-label="Pilih rating 1 hingga 5 bintang"
                className="flex flex-wrap items-center gap-2"
              >
                {STAR_OPTIONS.map((star) => {
                  const selected = star <= rating
                  return (
                    <button
                      key={star}
                      type="button"
                      role="radio"
                      aria-checked={star === rating}
                      aria-label={`Beri ${star} bintang`}
                      disabled={isSubmitting}
                      onClick={() => setRating(star)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <StarIcon
                        className={
                          selected
                            ? 'size-4 fill-warning text-warning'
                            : 'size-4 text-muted-foreground'
                        }
                      />
                      <span className="tabular-nums">{star}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-review-comment">
                Komentar Ulasan (Opsional)
              </Label>
              <Textarea
                id="order-review-comment"
                rows={3}
                maxLength={1000}
                value={comment}
                disabled={isSubmitting}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Ceritakan kualitas desain, ketepatan waktu, atau komunikasi desainer."
              />
            </div>

            <div>
              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? (
                  <LoaderCircleIcon
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <StarIcon data-icon="inline-start" />
                )}
                Kirim Ulasan
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
