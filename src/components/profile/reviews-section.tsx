import { StarIcon } from 'lucide-react'
import type { VerifiedReviewItem } from '@/lib/schema/profile'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { cn } from '@/lib/utils'

interface ReviewsSectionProps {
  reviews: readonly VerifiedReviewItem[]
  averageRating: number | null
  reviewCount: number
}

function getClientInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'CL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
})

/** Displays strictly verified completed-order client reviews without fabricated ratings. */
export function ReviewsSection({
  reviews,
  averageRating,
  reviewCount,
}: ReviewsSectionProps) {
  return (
    <section
      aria-labelledby="reviews-section-heading"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="reviews-section-heading"
            className="font-serif-editorial text-2xl font-normal text-foreground"
          >
            Ulasan Klien
          </h2>
          <p className="text-sm text-muted-foreground">
            Ulasan berasal langsung dari pesanan yang telah selesai disetujui.
          </p>
        </div>

        {reviewCount > 0 && averageRating !== null ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium tabular-nums">
            <StarIcon className="size-4 fill-warning text-warning" />
            <span>{averageRating.toFixed(1)} / 5.0</span>
            <span className="text-muted-foreground">
              ({reviewCount} ulasan)
            </span>
          </div>
        ) : (
          <Badge variant="outline">Belum ada ulasan</Badge>
        )}
      </div>

      {reviews.length === 0 ? (
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <StarIcon />
            </EmptyMedia>
            <EmptyTitle>Belum ada ulasan</EmptyTitle>
            <EmptyDescription>
              Ulasan klien akan tampil setelah ada pesanan desain yang selesai
              hingga persetujuan akhir.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {reviews.map((review) => (
            <Card key={review.id} size="sm">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar size="sm">
                      {review.clientAvatarUrl && (
                        <AvatarImage
                          src={review.clientAvatarUrl}
                          alt={review.clientName}
                        />
                      )}
                      <AvatarFallback>
                        {getClientInitials(review.clientName)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <CardTitle>{review.clientName}</CardTitle>
                      <CardDescription>
                        {dateFormatter.format(new Date(review.createdAt))}
                      </CardDescription>
                    </div>
                  </div>

                  {review.roomCategory && (
                    <Badge variant="secondary">
                      {getRoomCategoryLabel(review.roomCategory)}
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent>
                <div
                  className="flex items-center gap-1"
                  aria-label={`Rating ${review.rating} dari 5 bintang`}
                >
                  {Array.from({ length: 5 }).map((_, index) => {
                    const filled = index < review.rating
                    return (
                      <StarIcon
                        key={index}
                        className={cn(
                          'size-4',
                          filled
                            ? 'fill-warning text-warning'
                            : 'text-muted-foreground/30',
                        )}
                      />
                    )
                  })}
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {review.comment?.trim() || 'Klien memberikan rating tanpa catatan tambahan.'}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  )
}
