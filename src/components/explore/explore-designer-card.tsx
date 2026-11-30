import { useRouter } from '@tanstack/react-router'
import {
  ArrowRightIcon,
  CompassIcon,
  MapPinIcon,
  StarIcon,
} from 'lucide-react'
import { formatStartingPrice } from '@/lib/schema/landing'
import type { ExploreDesignerCard as ExploreDesignerCardData } from '@/lib/schema/explore'
import { formatLastSeenLabel, isDesignerOnline } from '@/lib/schema/profile'
import {
  getExploreInitials,
  navigateExploreHref,
} from '@/components/explore/explore-nav'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface ExploreDesignerCardProps {
  card: ExploreDesignerCardData
}

/** Gallery card displaying a verified designer profile, presence status, pricing, and unobstructed cover photo. */
export function ExploreDesignerCard({ card }: ExploreDesignerCardProps) {
  const router = useRouter()
  const isOnline = isDesignerOnline(card.lastSeenAt)
  const presenceLabel = isOnline
    ? 'Online'
    : formatLastSeenLabel(card.lastSeenAt)
  const visibleStyles = card.styles.slice(0, 3)
  const extraStylesCount = Math.max(0, card.styles.length - visibleStyles.length)

  return (
    <Card variant="media-top" interactive>
      <AspectRatio ratio={16 / 10}>
        {card.coverUrl ? (
          <img
            src={card.coverUrl}
            alt={`Portofolio ${card.name}`}
            className="size-full bg-muted object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-muted text-muted-foreground">
            <CompassIcon className="size-8" />
          </div>
        )}
      </AspectRatio>

      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar size="default">
              {card.avatarUrl && (
                <AvatarImage src={card.avatarUrl} alt={card.name} />
              )}
              <AvatarFallback>{getExploreInitials(card.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <CardTitle>{card.name}</CardTitle>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <MapPinIcon className="size-3.5 shrink-0" />
                  {card.city || 'Indonesia'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2 rounded-full',
                      isOnline ? 'bg-success' : 'bg-muted-foreground/40',
                    )}
                  />
                  {presenceLabel}
                </span>
              </div>
            </div>
          </div>

          {card.reviewCount > 0 && card.averageRating !== null ? (
            <Badge variant="secondary">
              <StarIcon className="fill-warning text-warning" />
              {card.averageRating.toFixed(1)} ({card.reviewCount})
            </Badge>
          ) : (
            <Badge variant="outline">Belum ada ulasan</Badge>
          )}
        </div>

        {card.bio && (
          <CardDescription>
            <span className="line-clamp-2">{card.bio}</span>
          </CardDescription>
        )}
      </CardHeader>

      <CardContent>
        {visibleStyles.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {visibleStyles.map((style) => (
              <Badge key={style} variant="secondary">
                {style}
              </Badge>
            ))}
            {extraStylesCount > 0 && (
              <Badge variant="outline">+{extraStylesCount}</Badge>
            )}
          </div>
        )}

        <p className="text-sm font-medium text-foreground tabular-nums">
          {formatStartingPrice(card.startingPrice)}
        </p>
      </CardContent>

      <CardFooter className="mt-auto">
        <div className="flex w-full justify-end">
          <Button
            variant="outline"
            render={
              <a
                href={`/designers/${card.id}`}
                onClick={(event) =>
                  navigateExploreHref(router, event, `/designers/${card.id}`)
                }
              />
            }
          >
            Lihat Profil
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}
