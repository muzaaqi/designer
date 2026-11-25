import { ArrowRightIcon, SparklesIcon, StarIcon } from 'lucide-react'
import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
} from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'

const HERO_IMAGE =
  'https://images.unsplash.com/photo-1663811397561-32239541a455?auto=format&fit=crop&w=1600&q=88'

const TRUST_PORTRAITS = [
  {
    src: 'https://images.unsplash.com/photo-1622626426572-c268eb006092?auto=format&fit=crop&w=240&q=82',
    fallback: 'AS',
  },
  {
    src: 'https://images.unsplash.com/photo-1600896997793-b8ed3459a17f?auto=format&fit=crop&w=240&q=82',
    fallback: 'RM',
  },
  {
    src: 'https://images.unsplash.com/photo-1638091235935-7a08f5117a6d?auto=format&fit=crop&w=240&q=82',
    fallback: 'NA',
  },
]

export function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-navy-dark text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-8 -left-60 size-150 rounded-full bg-terracotta/10 blur-xl"
      />

      <div className="relative mx-auto grid w-full max-w-295 grid-cols-1 items-center gap-10 px-4 pt-12 pb-0 sm:px-6 lg:min-h-165 lg:grid-cols-12 lg:gap-16 lg:py-0">
        <div className="relative z-10 pb-6 lg:col-span-6 lg:py-14">
          <Badge variant="editorial">
            <SparklesIcon data-icon="inline-start" />
            Marketplace desainer interior terkurasi
          </Badge>

          <h1 className="mt-5 max-w-162.5 font-serif-editorial text-4xl leading-none font-normal tracking-tight text-white sm:text-5xl lg:text-6xl">
            Temukan Desainer &amp; Inspirasi{' '}
            <em className="text-beige">Ruangan Impian</em> Anda
          </h1>

          <p className="mt-5 max-w-135 text-sm leading-relaxed text-white/70 sm:text-base">
            Mulai dari brief ruangan hingga serah terima hasil akhir. Temukan
            desainer interior profesional yang tepat untuk mewujudkan hunian
            impian Anda.
          </p>

          <div className="mt-7 flex items-center">
            <a
              href="#designers"
              className={buttonVariants({ variant: 'beige', size: 'lg' })}
            >
              Jelajahi Desainer
              <ArrowRightIcon data-icon="inline-end" />
            </a>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3 text-xs text-white/60">
            <AvatarGroup tone="dark">
              {TRUST_PORTRAITS.map((portrait) => (
                <Avatar key={portrait.fallback} size="sm">
                  <AvatarImage src={portrait.src} alt="" />
                  <AvatarFallback>{portrait.fallback}</AvatarFallback>
                </Avatar>
              ))}
            </AvatarGroup>

            <span>
              <strong className="font-bold text-white">500+</strong> desainer
              unggulan
            </span>

            <span className="inline-flex items-center gap-1 text-warning">
              {Array.from({ length: 5 }).map((_, idx) => (
                <StarIcon
                  key={idx}
                  className="size-3.5 fill-warning text-warning"
                  aria-hidden="true"
                />
              ))}
              <b className="ml-1 font-bold text-white">4.9</b>
            </span>
          </div>
        </div>

        <div className="relative h-85 sm:h-105 lg:col-span-6 lg:h-142.5 lg:self-end">
          <div className="relative h-full overflow-hidden rounded-tl-arch-sm lg:ml-5 lg:rounded-tl-arch">
            <img
              src={HERO_IMAGE}
              alt="Interior rumah modern dengan pemandangan terbuka"
              className="size-full object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="scrim-hero absolute inset-0"
            />
            <span className="absolute right-6 bottom-6 z-10 text-xs tracking-wider text-white/80 uppercase">
              Featured project · Bandung
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
