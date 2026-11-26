import {
  ChevronRightIcon,
  FileTextIcon,
  FolderCheckIcon,
  MessageSquareIcon,
  RulerIcon,
} from 'lucide-react'
import { SectionHead } from '@/components/landing/section-head'
import { Card } from '@/components/ui/card'

const WORKFLOW_STEPS = [
  {
    icon: RulerIcon,
    title: 'Kirim Detail Ruangan',
    text: 'Isi ukuran panjang, lebar, dan tinggi ruangan, unggah minimal 2 foto asli, lalu pilih gaya yang kamu suka.',
  },
  {
    icon: FileTextIcon,
    title: 'Terima Penawaran Harga',
    text: 'Desainer mengecek foto dan ukuran ruanganmu, lalu mengirim harga final, lama pengerjaan, dan batas revisi.',
  },
  {
    icon: MessageSquareIcon,
    title: 'Mulai Konsultasi',
    text: 'Setelah penawaran cocok, pembayaran disimpan aman selama proses pengerjaan sampai desain selesai dan kamu setujui.',
  },
  {
    icon: FolderCheckIcon,
    title: 'Pantau Revisi & Unduh',
    text: 'Cek progres dari versi v1, v2, sampai Final, tulis catatan revisi jika perlu, lalu unduh file desain aslinya.',
  },
] as const

export function HowItWorksSection() {
  return (
    <section id="how" className="bg-surface-warm py-20 lg:py-24">
      <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
        <SectionHead
          eyebrow="Alur kerja"
          title="Empat Langkah Sampai Desain Jadi"
          description="Setiap tahap punya harga dan tenggat yang jelas sejak awal, tanpa biaya tersembunyi."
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
                  className="relative border-b border-border p-7 last:border-b-0 lg:min-h-58.75 lg:border-r lg:border-b-0 lg:last:border-r-0"
                >
                  <span
                    aria-hidden="true"
                    className="absolute top-4 right-5 font-serif-editorial text-3xl text-border"
                  >
                    0{index + 1}
                  </span>

                  <div className="mb-5 flex size-12 items-center justify-center rounded-full bg-beige-light text-terracotta">
                    <StepIcon className="size-5" />
                  </div>

                  <h3 className="font-sans text-sm font-semibold text-foreground">
                    {step.title}
                  </h3>
                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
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
