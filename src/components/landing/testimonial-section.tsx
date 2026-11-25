import { useEffect, useState } from 'react'
import { HeartIcon, StarIcon } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel'
import type { CarouselApi } from '@/components/ui/carousel'

export interface TestimonialStory {
  quote: string
  clientName: string
  clientInitials: string
  clientAvatar: string
  projectLocation: string
}

export const TESTIMONIAL_STORIES: ReadonlyArray<TestimonialStory> = [
  {
    quote:
      'Prosesnya jauh lebih mudah dari yang saya bayangkan. Desainer memahami gaya kami, komunikasinya nyaman, dan hasil akhirnya membuat rumah terasa benar-benar seperti milik kami.',
    clientName: 'Dimas Pratama',
    clientInitials: 'DP',
    clientAvatar:
      'https://images.unsplash.com/photo-1638091235935-7a08f5117a6d?auto=format&fit=crop&w=240&q=82',
    projectLocation: 'Renovasi Apartemen · Jakarta',
  },
  {
    quote:
      'Brief ruangan dengan dimensi presisi membantu desainer langsung memahami batas ruang dapur kami sejak hari pertama tanpa miskomunikasi.',
    clientName: 'Nadia Kusuma',
    clientInitials: 'NK',
    clientAvatar:
      'https://images.unsplash.com/photo-1622626426572-c268eb006092?auto=format&fit=crop&w=240&q=82',
    projectLocation: 'Desain Dapur & Ruang Makan · Bandung',
  },
  {
    quote:
      'Sistem penawaran harga yang jelas dan pembayaran lewat escrow membuat kami merasa aman selama proses revisi hingga berkas kerja siap dieksekusi.',
    clientName: 'Arya Wijaya',
    clientInitials: 'AW',
    clientAvatar:
      'https://images.unsplash.com/photo-1600896997793-b8ed3459a17f?auto=format&fit=crop&w=240&q=82',
    projectLocation: 'Ruang Kerja Rumah · Surabaya',
  },
  {
    quote:
      'Setiap versi desain tersimpan rapi di workspace. Memberikan catatan revisi pada v1 hingga final sangat cepat dan transparan.',
    clientName: 'Sinta Larasati',
    clientInitials: 'SL',
    clientAvatar:
      'https://images.unsplash.com/photo-1622626426572-c268eb006092?auto=format&fit=crop&w=240&q=82',
    projectLocation: 'Kamar Tidur Utama · Yogyakarta',
  },
]

const SPOTLIGHT_IMAGE =
  'https://images.unsplash.com/photo-1663811397200-c2de7bbc5110?auto=format&fit=crop&w=1000&q=84'

export function TestimonialSection() {
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(1)
  const [count, setCount] = useState(TESTIMONIAL_STORIES.length)

  useEffect(() => {
    if (!api) return

    setCount(api.scrollSnapList().length)
    setCurrent(api.selectedScrollSnap() + 1)

    const handleSelect = () => {
      setCurrent(api.selectedScrollSnap() + 1)
    }

    api.on('select', handleSelect)
    return () => {
      api.off('select', handleSelect)
    }
  }, [api])

  const formattedCurrent = String(current).padStart(2, '0')
  const formattedCount = String(count).padStart(2, '0')

  return (
    <section className="bg-navy text-white">
      <div className="mx-auto grid w-full max-w-295 grid-cols-1 lg:min-h-135 lg:grid-cols-12">
        <div className="relative h-85 sm:h-100 lg:col-span-6 lg:h-auto">
          <img
            src={SPOTLIGHT_IMAGE}
            alt="Ruang keluarga hasil kolaborasi melalui Ruang Desain"
            className="size-full object-cover"
          />

          <Card
            tone="beige"
            size="sm"
            className="absolute right-4 -bottom-5 z-10 w-46.25 lg:-right-7 lg:bottom-11"
          >
            <CardContent>
              <div className="flex items-center gap-3">
                <HeartIcon className="size-5 shrink-0" />
                <div className="flex flex-col">
                  <b className="font-serif-editorial text-xl font-normal">98%</b>
                  <small className="text-xs tracking-wider uppercase opacity-80">
                    rekomendasi
                  </small>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col px-4 pt-14 pb-12 sm:px-6 lg:col-span-6 lg:py-16 lg:pr-0 lg:pl-16">
          <p className="mb-2.5 text-xs font-bold tracking-widest text-terracotta uppercase">
            Cerita dari klien
          </p>
          <h2 className="font-serif-editorial text-3xl leading-tight font-normal tracking-tight text-white sm:text-4xl lg:text-5xl">
            Ruang Baru, Cerita Baru.
          </h2>

          <Carousel
            setApi={setApi}
            opts={{ loop: true }}
            className="mt-8 flex flex-1 flex-col"
          >
            <CarouselContent>
              {TESTIMONIAL_STORIES.map((story) => (
                <CarouselItem key={story.clientName}>
                  <div className="font-serif-editorial text-6xl leading-none text-beige">
                    “
                  </div>
                  <blockquote className="mt-3 font-serif-editorial text-lg leading-relaxed text-white/85 sm:text-xl">
                    {story.quote}
                  </blockquote>

                  <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <Avatar>
                        <AvatarImage
                          src={story.clientAvatar}
                          alt={story.clientName}
                        />
                        <AvatarFallback>{story.clientInitials}</AvatarFallback>
                      </Avatar>
                      <div>
                        <strong className="block text-xs font-semibold text-white">
                          {story.clientName}
                        </strong>
                        <span className="block text-xs text-white/55">
                          {story.projectLocation}
                        </span>
                      </div>
                    </div>

                    <div
                      className="inline-flex items-center gap-1"
                      aria-label="5 dari 5 bintang"
                    >
                      {Array.from({ length: 5 }).map((_, idx) => (
                        <StarIcon
                          key={idx}
                          className="size-3.5 fill-warning text-warning"
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                  </div>
                </CarouselItem>
              ))}
            </CarouselContent>

            <div className="mt-8 flex items-center justify-end gap-3">
              <CarouselPrevious placement="inline" variant="outline-dark" />
              <span className="text-xs text-white/55 tabular-nums">
                <b className="text-white">{formattedCurrent}</b> /{' '}
                {formattedCount}
              </span>
              <CarouselNext placement="inline" variant="outline-dark" />
            </div>
          </Carousel>
        </div>
      </div>
    </section>
  )
}
