import {
  ArrowRightIcon,
  BoxIcon,
  PencilRulerIcon,
  RefreshCwIcon,
} from 'lucide-react'
import { Separator } from '@/components/ui/separator'

export const LANDING_DELIVERABLES = [
  {
    icon: BoxIcon,
    title: 'Visual 2D/3D',
    description:
      'Lihat tata letak denah 2D dan gambaran 3D ruangan sebelum pengerjaan fisik dimulai.',
  },
  {
    icon: PencilRulerIcon,
    title: 'Gambar Kerja Teknis',
    description:
      'Ukuran dan detail teknis yang jelas supaya tukang atau kontraktor tinggal mengikuti gambar.',
  },
  {
    icon: RefreshCwIcon,
    title: 'Revisi Terstruktur',
    description:
      'Setiap versi desain (v1, v2, sampai Final) tersimpan rapi lengkap dengan catatan revisimu.',
  },
] as const

export function ServicesSection() {
  return (
    <section id="services" className="bg-background py-20 lg:py-24">
      <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
        <div className="mb-12 grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
          <p className="text-xs font-bold tracking-widest text-terracotta uppercase lg:col-span-2">
            Hasil desain
          </p>
          <h2 className="font-serif-editorial text-3xl leading-tight font-normal tracking-tight text-foreground sm:text-4xl lg:col-span-6 lg:text-5xl">
            Semua Kebutuhan Proyek dalam Satu Halaman.
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground lg:col-span-4 lg:mt-2">
            Dari gambaran awal sampai file siap pakai untuk tukang, semuanya
            rapi tersimpan di halaman pesananmu.
          </p>
        </div>

        <Separator />

        <div className="grid grid-cols-1 lg:grid-cols-3">
          {LANDING_DELIVERABLES.map((item, index) => {
            const ServiceIcon = item.icon

            return (
              <article
                key={item.title}
                className="relative border-b border-border py-9 last:border-b-0 lg:border-r lg:border-b-0 lg:px-8 lg:first:pl-0 lg:last:border-r-0"
              >
                <span
                  aria-hidden="true"
                  className="absolute top-9 right-6 font-serif-editorial text-2xl text-muted-foreground/35"
                >
                  0{index + 1}
                </span>

                <ServiceIcon className="mb-6 size-7 text-terracotta" />

                <h3 className="font-serif-editorial text-2xl font-normal text-foreground">
                  {item.title}
                </h3>
                <p className="mt-3 mb-5 min-h-13 text-xs leading-relaxed text-muted-foreground">
                  {item.description}
                </p>

                <a
                  href="#designers"
                  className="inline-flex items-center gap-2 text-xs font-bold text-foreground transition-opacity hover:opacity-75"
                >
                  Lihat daftar desainer
                  <ArrowRightIcon className="size-4" />
                </a>
              </article>
            )
          })}
        </div>

        <Separator />
      </div>
    </section>
  )
}
