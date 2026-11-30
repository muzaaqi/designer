import { Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import type { RoomCategoryItem } from '@/lib/schema/landing'
import { SectionHead } from '@/components/landing/section-head'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel'
import { cn } from 'cn'

interface RoomsSectionProps {
  categories: RoomCategoryItem[]
}

export function RoomsSection({ categories }: RoomsSectionProps) {
  return (
    <section id="rooms" className="bg-background py-20 lg:py-24">
      <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
        <SectionHead
          eyebrow="Inspirasi ruang"
          title="Pilih Kategori Ruanganmu"
          description="Lihat contoh penataan kamar tidur, kamar mandi, hingga dapur sesuai gaya yang kamu suka."
          actionLabel="Cari desainer"
          actionHref="/explore"
        />

        <Carousel opts={{ align: 'start' }}>
          <div className="mb-4 flex justify-end gap-2 lg:hidden">
            <CarouselPrevious placement="inline" />
            <CarouselNext placement="inline" />
          </div>

          <CarouselContent>
            {categories.map((category) => (
              <CarouselItem
                key={category.slug}
                className="basis-4/5 sm:basis-1/2 lg:basis-1/3"
              >
                <Card variant="flush" className="group relative">
                  <AspectRatio ratio={3 / 4}>
                    <img
                      src={category.imageUrl}
                      alt={category.imageAlt}
                      className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  </AspectRatio>

                  <div
                    aria-hidden="true"
                    className="scrim-card-bottom pointer-events-none absolute inset-0"
                  />

                  <div className="absolute right-16 bottom-6 left-6 text-white">
                    <span className="text-xs tracking-wider text-white/75 uppercase">
                      {category.subtitle}
                    </span>
                    <h3 className="mt-1 font-serif-editorial text-2xl font-normal text-white">
                      {category.title}
                    </h3>
                  </div>

                  <Link
                    to="/explore"
                    search={{ tab: 'inspirations', room: category.slug }}
                    aria-label={`Lihat inspirasi ${category.title}`}
                    className={cn(
                      buttonVariants({
                        variant: 'outline-dark',
                        size: 'icon',
                        shape: 'pill',
                      }),
                      'absolute right-5 bottom-5',
                    )}
                  >
                    <ArrowRightIcon />
                  </Link>
                </Card>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      </div>
    </section>
  )
}
