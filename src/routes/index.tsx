import { createFileRoute } from '@tanstack/react-router'
import { getLandingData } from '@/server/functions/landing'
import { DesignersSection } from '@/components/landing/designers-section'
import { HeroSection } from '@/components/landing/hero-section'
import { HowItWorksSection } from '@/components/landing/how-it-works-section'
import { LandingErrorBoundary } from '@/components/landing/landing-error-boundary'
import { LandingFooter } from '@/components/landing/landing-footer'
import { LandingNavbar } from '@/components/landing/landing-navbar'
import { LandingSkeleton } from '@/components/landing/landing-skeleton'
import { RoomsSection } from '@/components/landing/rooms-section'
import { ServicesSection } from '@/components/landing/services-section'
import { TestimonialSection } from '@/components/landing/testimonial-section'

export const Route = createFileRoute('/')({
  loader: async () => await getLandingData(),
  component: LandingPage,
  pendingComponent: LandingSkeleton,
  errorComponent: LandingErrorBoundary,
  head: () => ({
    meta: [
      {
        title: 'Ruang Desain — Marketplace Desainer Interior Terkurasi',
      },
      {
        name: 'description',
        content:
          'Temukan desainer interior independen untuk hunian dan ruang kerja Anda dengan brief ruangan presisi, penawaran transparan, pembayaran escrow, dan workspace revisi terstruktur.',
      },
      {
        property: 'og:title',
        content: 'Ruang Desain — Marketplace Desainer Interior Terkurasi',
      },
      {
        property: 'og:description',
        content:
          'Marketplace dua sisi untuk proyek desain interior: brief ruangan terstruktur, penawaran kustom desainer, escrow aman, dan manajemen versi desain.',
      },
    ],
  }),
})

function LandingPage() {
  const data = Route.useLoaderData()

  return (
    <div className="flex min-h-screen flex-col">
      <LandingNavbar />
      <main id="top" className="flex-1">
        <HeroSection />
        <RoomsSection categories={data.roomCategories} />
        <DesignersSection designers={data.featuredDesigners} />
        <HowItWorksSection />
        <TestimonialSection />
        <ServicesSection />
      </main>
      <LandingFooter />
    </div>
  )
}
