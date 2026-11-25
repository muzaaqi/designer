import { ArrowRightIcon, BoxIcon, LayersIcon, RefreshCwIcon } from 'lucide-react'
import { Separator } from '@/components/ui/separator'

export const LANDING_DELIVERABLES = [
  {
    icon: BoxIcon,
    title: 'Visual 2D/3D',
    description:
      'Lihat tata letak 2D dan render 3D ruangan secara realistis sebelum pengerjaan fisik dimulai.',
  },
  {
    icon: LayersIcon,
    title: 'Gambar Kerja Teknis',
    description:
      'Dokumen dimensi detail siap pakai agar eksekusi tukang atau kontraktor lebih terukur dan presisi.',
  },
  {
    icon: RefreshCwIcon,
    title: 'Revisi Terstruktur',
    description:
      'Pantau setiap versi pengiriman (v1, v2, hingga Final) dengan catatan revisi terpusat di workspace.',
  },
] as const

export function ServicesSection() {
  return (
    <section id="services" className="bg-background py-20 lg:py-24">
      <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
        <div className="mb-12 grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
          <p className="text-xs font-bold tracking-widest text-terracotta uppercase lg:col-span-2">
            Layanan unggulan
          </p>
          <h2 className="font-serif-editorial text-3xl leading-tight font-normal tracking-tight text-foreground sm:text-4xl lg:col-span-6 lg:text-5xl">
            Semua yang Anda Butuhkan, dalam Satu Platform.
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground lg:col-span-4 lg:mt-2">
            Dari konsep awal hingga berkas gambar teknis terverifikasi, setiap
            detail dikerjakan bersama desainer independen pilihan.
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
                  Pelajari layanan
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
