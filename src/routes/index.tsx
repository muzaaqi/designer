import { createFileRoute } from '@tanstack/react-router'
import { redirectIfUnonboardedBeforeLoad } from '@/lib/auth-guards'
import { shouldShowBottomNavigation } from '@/lib/schema/auth'
import { getLandingData } from '@/server/functions/landing'
import { AppBottomNavigation } from '@/components/layout/app-shell'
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
  beforeLoad: async ({ location }) => redirectIfUnonboardedBeforeLoad({ location }),
  loader: async () => await getLandingData(),
  component: LandingPage,
  pendingComponent: LandingSkeleton,
  errorComponent: LandingErrorBoundary,
  head: () => ({
    meta: [
      {
        title: 'Ruang Desain — Jasa Desain Interior Online dari Desainer Pilihan',
      },
      {
        name: 'description',
        content:
          'Cari desainer interior sesuai gaya ruanganmu. Kirim ukuran dan foto ruang, dapatkan penawaran harga yang jelas, dan pantau revisi hingga desain siap dikerjakan.',
      },
      {
        property: 'og:title',
        content:
          'Ruang Desain — Jasa Desain Interior Online dari Desainer Pilihan',
      },
      {
        property: 'og:description',
        content:
          'Platform desain interior dari ukuran ruang hingga file jadi: penawaran desainer transparan, konsultasi langsung, dan revisi rapi per versi.',
      },
    ],
  }),
})

function LandingPage() {
  const data = Route.useLoaderData()
  const { user } = Route.useRouteContext()
  const role = user?.role ?? null
  const showBottomNav = shouldShowBottomNavigation('/', role)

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
      {showBottomNav && <div aria-hidden="true" className="h-16 md:hidden" />}
      <AppBottomNavigation role={role} pathname="/" />
    </div>
  )
}
