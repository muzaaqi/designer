import {
  BriefcaseIcon,
  CheckIcon,
  ChevronRightIcon,
  FileTextIcon,
  ShieldCheckIcon,
} from 'lucide-react'
import { SectionHead } from '@/components/landing/section-head'
import { Card } from '@/components/ui/card'

const WORKFLOW_STEPS = [
  {
    icon: BriefcaseIcon,
    title: 'Brief Ruangan',
    text: 'Ceritakan kebutuhan, dimensi ruangan, foto asli, gaya, dan kisaran anggaran ideal Anda.',
  },
  {
    icon: FileTextIcon,
    title: 'Estimasi & Penawaran',
    text: 'Desainer meninjau brief lalu mengajukan harga final, durasi hari kerja, dan kuota revisi.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Konsultasi & Escrow',
    text: 'Pembayaran disimpan aman melalui DOKU Checkout hingga desain akhir Anda disetujui.',
  },
  {
    icon: CheckIcon,
    title: 'Serah Terima & Revisi',
    text: 'Pantau versi desain (v1, v2, Final), ajukan catatan revisi, dan unduh berkas asli.',
  },
] as const

export function HowItWorksSection() {
  return (
    <section id="how" className="bg-surface-warm py-20 lg:py-24">
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <SectionHead
          eyebrow="Proses yang transparan"
          title="Dari Ide Menjadi Ruang Nyata"
          description="Alur sederhana dan aman, dengan dukungan terstruktur di setiap tahap proyek Anda."
          centered
        />

        <Card variant="matrix">
          <div className="grid grid-cols-1 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((step, index) => {
              const StepIcon = step.icon
              const isLast = index === WORKFLOW_STEPS.length - 1

              return (
                <article
                  key={step.title}
                  className="relative border-b border-border p-7 last:border-b-0 lg:min-h-[235px] lg:border-r lg:border-b-0 lg:last:border-r-0"
                >
                  <span
                    aria-hidden="true"
                    className="absolute top-4 right-5 font-serif-editorial text-[27px] text-border"
                  >
                    0{index + 1}
                  </span>

                  <div className="mb-5 flex size-12 items-center justify-center rounded-full bg-beige-light text-terracotta">
                    <StepIcon className="size-5" />
                  </div>

                  <h3 className="font-sans text-sm font-semibold text-foreground">
                    {step.title}
                  </h3>
                  <p className="mt-2.5 text-xs leading-[1.7] text-muted-foreground">
                    {step.text}
                  </p>

                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-3 left-11 z-10 flex size-6 rotate-90 items-center justify-center rounded-full bg-terracotta text-terracotta-foreground lg:top-12 lg:right-0 lg:bottom-auto lg:left-auto lg:translate-x-1/2 lg:rotate-0"
                    >
                      <ChevronRightIcon className="size-4" />
                    </span>
                  )}
                </article>
              )
            })}
          </div>
        </Card>
      </div>
    </section>
  )
}
