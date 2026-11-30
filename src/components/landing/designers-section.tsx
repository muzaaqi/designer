import { Link } from '@tanstack/react-router'
import { ArrowRightIcon, CompassIcon } from 'lucide-react'
import { formatStartingPrice } from '@/lib/schema/landing'
import type { FeaturedDesigner } from '@/lib/schema/landing'
import { SectionHead } from '@/components/landing/section-head'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { cn } from 'cn'

interface DesignersSectionProps {
  designers: FeaturedDesigner[]
}

function getDesignerInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

export function DesignersSection({ designers }: DesignersSectionProps) {
  return (
    <section id="designers" className="bg-card py-20 lg:py-24">
      <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
        <SectionHead
          eyebrow="Desainer pilihan"
          title="Pilih Desainer Sesuai Gayamu"
          description="Lihat profil, hasil karya asli, dan kisaran biaya sebelum kamu mengirim detail ruangan."
          actionLabel="Lihat cara kerja"
          actionHref="#how"
        />

        {designers.length === 0 ? (
          <Empty variant="outline">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CompassIcon />
              </EmptyMedia>
              <EmptyTitle>Belum ada profil desainer</EmptyTitle>
              <EmptyDescription>
                Profil dan hasil karya desainer akan tampil di sini setelah
                mereka selesai melengkapi akun.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <a
                href="#how"
                className={buttonVariants({ variant: 'navy-outline' })}
              >
                Lihat cara kerja
                <ArrowRightIcon data-icon="inline-end" />
              </a>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {designers.map((designer) => {
              const visibleStyles = designer.styles.slice(0, 3)
              const extraStyleCount = Math.max(0, designer.styles.length - 3)

              return (
                <Card key={designer.id} variant="media-top" interactive>
                  <AspectRatio ratio={16 / 10}>
                    {designer.coverUrl ? (
                      <img
                        src={designer.coverUrl}
                        alt={`Karya interior oleh ${designer.name}`}
                        className="size-full bg-muted object-cover"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center bg-surface-warm text-muted-foreground">
                        <CompassIcon className="size-8 opacity-40" />
                      </div>
                    )}
                  </AspectRatio>

                  <CardHeader>
                    <div className="flex items-start gap-3">
                      <Avatar size="lg">
                        {designer.avatarUrl && (
                          <AvatarImage
                            src={designer.avatarUrl}
                            alt={`Foto profil ${designer.name}`}
                          />
                        )}
                        <AvatarFallback>
                          {getDesignerInitials(designer.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <CardTitle>
                          <span className="block truncate font-sans text-base font-semibold text-foreground">
                            {designer.name}
                          </span>
                        </CardTitle>
                        <CardDescription>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed">
                            {designer.bio ||
                              'Desainer interior untuk rumah dan ruang kerja.'}
                          </p>
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent>
                    {visibleStyles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleStyles.map((styleTag) => (
                          <Badge key={styleTag} variant="secondary">
                            {styleTag}
                          </Badge>
                        ))}
                        {extraStyleCount > 0 && (
                          <Badge variant="outline">+{extraStyleCount}</Badge>
                        )}
                      </div>
                    )}
                    <p className="text-xs font-semibold text-foreground tabular-nums">
                      {formatStartingPrice(designer.startingPrice)}
                    </p>
                  </CardContent>

                  <CardFooter className="mt-auto">
                    <Link
                      to="/designers/$designerId"
                      params={{ designerId: designer.id }}
                      className={cn(
                        buttonVariants({ variant: 'navy-outline' }),
                        'w-full',
                      )}
                    >
                      Lihat Profil
                      <ArrowRightIcon data-icon="inline-end" />
                    </Link>
                  </CardFooter>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
