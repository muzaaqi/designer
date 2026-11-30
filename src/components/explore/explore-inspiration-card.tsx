import { useRouter } from '@tanstack/react-router'
import { BookmarkIcon, MapPinIcon } from 'lucide-react'
import type { SessionUser } from '@/lib/schema/auth'
import type { ExploreInspirationCard as ExploreInspirationCardData } from '@/lib/schema/explore'
import { getRoomCategoryLabel } from '@/lib/schema/profile'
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
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export interface ExploreInspirationCardProps {
  card: ExploreInspirationCardData
  viewer: SessionUser | null
  isFavorited: boolean
  isBusy: boolean
  onToggleFavorite: (portfolioItemId: string) => void
}

/** Inspiration portfolio work card keeping 16/10 photography clean without overlay controls. */
export function ExploreInspirationCard({
  card,
  viewer,
  isFavorited,
  isBusy,
  onToggleFavorite,
}: ExploreInspirationCardProps) {
  const router = useRouter()
  const isDesignerViewer = viewer?.role === 'designer'

  return (
    <Card variant="media-top" interactive>
      <AspectRatio ratio={16 / 10}>
        <img
          src={card.imageUrl}
          alt={card.title}
          className="size-full bg-muted object-cover"
        />
      </AspectRatio>

      <CardHeader>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">
            {getRoomCategoryLabel(card.category)}
          </Badge>
          {card.completionYear && (
            <Badge variant="outline">{card.completionYear}</Badge>
          )}
        </div>

        <CardTitle>{card.title}</CardTitle>

        {card.description && (
          <CardDescription>
            <span className="line-clamp-2">{card.description}</span>
          </CardDescription>
        )}

        <a
          href={`/designers/${card.designerId}`}
          onClick={(event) =>
            navigateExploreHref(router, event, `/designers/${card.designerId}`)
          }
          className="mt-1 inline-flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <Avatar size="sm">
            {card.designerAvatarUrl && (
              <AvatarImage
                src={card.designerAvatarUrl}
                alt={card.designerName}
              />
            )}
            <AvatarFallback>{getExploreInitials(card.designerName)}</AvatarFallback>
          </Avatar>
          <span className="font-medium text-foreground">
            {card.designerName}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPinIcon className="size-3 shrink-0" />
            {card.designerCity || 'Indonesia'}
          </span>
        </a>
      </CardHeader>

      {!isDesignerViewer && (
        <CardFooter className="mt-auto">
          {viewer?.role === 'client' ? (
            <Button
              type="button"
              size="sm"
              variant={isFavorited ? 'default' : 'outline'}
              disabled={isBusy}
              aria-pressed={isFavorited}
              onClick={() => onToggleFavorite(card.id)}
            >
              <BookmarkIcon data-icon="inline-start" />
              {isFavorited ? 'Tersimpan' : 'Simpan Favorit'}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              render={
                <a
                  href="/"
                  onClick={(event) => navigateExploreHref(router, event, '/')}
                />
              }
            >
              <BookmarkIcon data-icon="inline-start" />
              Masuk untuk simpan
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  )
}
