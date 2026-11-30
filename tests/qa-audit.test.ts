import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterContextProvider,
  createMemoryHistory,
} from '@tanstack/react-router'
import { describe, expect, it } from 'bun:test'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/components/theme-provider'
import { AppShell } from '@/components/layout/app-shell'
import { LandingNavbar } from '@/components/landing/landing-navbar'
import { HeroSection } from '@/components/landing/hero-section'
import { ExploreView } from '@/components/explore/explore-view'
import { PublicDesignerProfileView } from '@/components/profile/public-designer-profile-view'
import { DesignerProfileView } from '@/components/profile/designer-profile-view'
import { ClientProfileView } from '@/components/profile/client-profile-view'
import { BriefBuilderView } from '@/components/brief/brief-builder-view'
import { RoleOnboardingView } from '@/components/onboarding/role-onboarding-view'
import { OrdersHubView } from '@/components/orders/orders-hub-view'
import { OrderDetailView } from '@/components/orders/order-detail-view'
import { OrderPaymentView } from '@/components/orders/order-payment-view'
import type { SessionUser } from '@/lib/schema/auth'

type OklchTuple = readonly [number, number, number]

function parseOklchVariables(blockText: string): Record<string, OklchTuple> {
  const vars: Record<string, OklchTuple> = {}
  const regex =
    /--([a-z0-9-]+)\s*:\s*oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)/gi
  for (const match of blockText.matchAll(regex)) {
    const name = match[1]
    const l = Number(match[2])
    const c = Number(match[3])
    const h = Number(match[4])
    if (name && Number.isFinite(l) && Number.isFinite(c) && Number.isFinite(h)) {
      vars[name] = [l, c, h]
    }
  }
  return vars
}

function oklchToLinearSrgb(tuple: OklchTuple): readonly [number, number, number] {
  const [L, C, hDeg] = tuple
  const h = (hDeg * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bOut = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return [
    Math.max(0, Math.min(1, r)),
    Math.max(0, Math.min(1, g)),
    Math.max(0, Math.min(1, bOut)),
  ]
}

function contrastRatio(fg: OklchTuple, bg: OklchTuple): number {
  const relLum = (c: OklchTuple) => {
    const [r, g, b] = oklchToLinearSrgb(c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const l1 = relLum(fg)
  const l2 = relLum(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function renderWithAppProviders(node: ReturnType<typeof createElement>): string {
  const router = getRouter()
  router.update({
    ...router.options,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return renderToStaticMarkup(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterContextProvider, {
        router,
        children: createElement(ThemeProvider, {
          defaultTheme: 'light',
          storageKey: 'ruang-desain-theme',
          children: createElement(TooltipProvider, {
            children: node,
          }),
        }),
      }),
    }),
  )
}

describe('Task 1: Light & Dark Mode Contrast Audit & Cross-Route Responsive Geometry', () => {
  it('enforces WCAG AA (>= 4.5:1) contrast across Light (:root) and Dark (.dark) OKLCH tokens in src/styles.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
    const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/)
    const darkMatch = css.match(/\.dark\s*\{([\s\S]*?)\n\}/)
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    const light = parseOklchVariables(rootMatch?.[1] ?? '')
    const dark = parseOklchVariables(darkMatch?.[1] ?? '')

    const pairsToVerify: Array<[string, OklchTuple | undefined, OklchTuple | undefined]> = [
      ['Light foreground on background', light.foreground, light.background],
      ['Light foreground on card', light.foreground, light.card],
      ['Light foreground on muted', light.foreground, light.muted],
      ['Light muted-foreground on background', light['muted-foreground'], light.background],
      ['Light muted-foreground on card', light['muted-foreground'], light.card],
      ['Light muted-foreground on muted', light['muted-foreground'], light.muted],
      ['Light terracotta on background', light.terracotta, light.background],
      ['Light terracotta on card', light.terracotta, light.card],
      ['Light terracotta on muted', light.terracotta, light.muted],
      ['Light destructive on card', light.destructive, light.card],
      ['Light primary-foreground on primary', light['primary-foreground'], light.primary],
      ['Dark foreground on background', dark.foreground, dark.background],
      ['Dark foreground on card', dark.foreground, dark.card],
      ['Dark muted-foreground on background', dark['muted-foreground'], dark.background],
      ['Dark muted-foreground on card', dark['muted-foreground'], dark.card],
      ['Dark muted-foreground on muted', dark['muted-foreground'], dark.muted],
      ['Dark terracotta on background', dark.terracotta, dark.background],
      ['Dark terracotta on card', dark.terracotta, dark.card],
      ['Dark terracotta on muted', dark.terracotta, dark.muted],
      ['Dark destructive on card', dark.destructive, dark.card],
      ['Dark primary-foreground on primary', dark['primary-foreground'], dark.primary],
    ]

    for (const [label, fg, bg] of pairsToVerify) {
      expect(fg, `${label}: missing foreground token`).toBeDefined()
      expect(bg, `${label}: missing background token`).toBeDefined()
      const ratio = contrastRatio(fg as OklchTuple, bg as OklchTuple)
      expect(ratio, `${label} ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('uses high-contrast inactive TabsTrigger labels and wraps mobile 360px explore TabsList cleanly', () => {
    const tabsSource = readFileSync(
      resolve(process.cwd(), 'src/components/ui/tabs.tsx'),
      'utf8',
    )
    expect(tabsSource).not.toContain('text-foreground/60')
    expect(tabsSource).toContain('text-muted-foreground')

    const filterBarSource = readFileSync(
      resolve(process.cwd(), 'src/components/explore/explore-filter-bar.tsx'),
      'utf8',
    )
    expect(filterBarSource).toContain('overflow-x-auto')
  })

  it('renders all primary marketplace pages with valid desktop/mobile container geometry, strict nav rules, zero asChild, and zero emojis', () => {
    const clientUser: SessionUser = {
      id: 'cli-1',
      name: 'Sinta Wijaya',
      email: 'sinta@ruangdesain.id',
      image: null,
      role: 'client',
    }
    const designerUser: SessionUser = {
      id: 'des-1',
      name: 'Arunika Studio',
      email: 'arunika@ruangdesain.id',
      image: null,
      role: 'designer',
    }

    const landingHtml = renderWithAppProviders(
      createElement('div', null, [
        createElement(LandingNavbar, { key: 'nav' }),
        createElement(HeroSection, { key: 'hero' }),
      ]),
    )
    expect(landingHtml).not.toContain('data-slot="bottom-navigation"')
    expect(landingHtml).not.toContain('asChild')
    expect(landingHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const exploreHtml = renderWithAppProviders(
      createElement(ExploreView, {
        viewer: clientUser,
        onUpdateSearch: () => {},
        data: {
          tab: 'designers',
          filters: {},
          designers: [],
          inspirations: [],
          favorites: [],
          availableCities: ['Jakarta'],
          availableStyles: ['Japandi'],
          favoritesRequiresAuth: false,
        },
      }),
    )
    expect(exploreHtml).toContain('max-w-7xl')
    expect(exploreHtml).toContain('data-slot="bottom-navigation"')
    expect(exploreHtml).toContain('Cari')
    expect(exploreHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const publicProfileHtml = renderWithAppProviders(
      createElement(PublicDesignerProfileView, {
        designerId: 'prof-1',
        viewer: clientUser,
        data: {
          profile: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            bio: 'Studio arsitektur & interior tropis.',
            city: 'Jakarta',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            startingPrice: 3_500_000,
            lastSeenAt: null,
          },
          portfolioItems: [],
          reviews: [],
          averageRating: null,
          reviewCount: 0,
        },
      }),
    )
    expect(publicProfileHtml).toContain('max-w-7xl')
    expect(publicProfileHtml).not.toContain('data-slot="bottom-navigation"')

    const onboardingHtml = renderWithAppProviders(
      createElement(AppShell, {
        user: { ...clientUser, role: null },
        pathname: '/onboarding',
        maxWidth: 'focused',
        children: createElement(RoleOnboardingView, {
          user: { ...clientUser, role: null },
          initialIntent: null,
        }),
      }),
    )
    expect(onboardingHtml).toContain('max-w-4xl')
    expect(onboardingHtml).not.toContain('data-slot="bottom-navigation"')

    const briefHtml = renderWithAppProviders(
      createElement(BriefBuilderView, {
        designerId: 'prof-1',
        viewer: clientUser,
        data: {
          designer: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            city: 'Jakarta',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            lastSeenAt: null,
          },
          savedFavorites: [],
        },
      }),
    )
    expect(briefHtml).toContain('max-w-4xl')
    expect(briefHtml).not.toContain('data-slot="bottom-navigation"')

    const designerOrdersHtml = renderWithAppProviders(
      createElement(OrdersHubView, {
        viewer: designerUser,
        data: {
          role: 'designer',
          items: [],
          ledger: { inEscrowBalance: 0, availableBalance: 0 },
        },
      }),
    )
    expect(designerOrdersHtml).toContain('max-w-4xl')
    expect(designerOrdersHtml).toContain('data-slot="bottom-navigation"')
    const navMatch = designerOrdersHtml.match(
      /aria-label="Navigasi utama"[\s\S]*?<\/div>/,
    )
    expect(navMatch?.[0] ?? '').not.toContain('>Cari<')
    expect(navMatch?.[0] ?? '').not.toContain('Favorit')

    const designerProfileHtml = renderWithAppProviders(
      createElement(DesignerProfileView, {
        data: {
          role: 'designer',
          user: designerUser,
          profile: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            bio: 'Interior minimalis.',
            city: 'Bandung',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            startingPrice: 3_500_000,
            lastSeenAt: null,
          },
          portfolioItems: [],
          reviews: [],
          averageRating: null,
          reviewCount: 0,
        },
      }),
    )
    expect(designerProfileHtml).toContain('max-w-4xl')
    expect(designerProfileHtml).toContain('data-slot="bottom-navigation"')

    const clientProfileHtml = renderWithAppProviders(
      createElement(ClientProfileView, {
        data: {
          role: 'client',
          user: clientUser,
          favoritesCount: 3,
        },
      }),
    )
    expect(clientProfileHtml).toContain('max-w-4xl')
    expect(clientProfileHtml).toContain('data-slot="bottom-navigation"')

    const detailHtml = renderWithAppProviders(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: null,
      }),
    )
    expect(detailHtml).toContain('max-w-4xl')
    expect(detailHtml).not.toContain('data-slot="bottom-navigation"')

    const paymentHtml = renderWithAppProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: null,
        returnedFromDoku: false,
      }),
    )
    expect(paymentHtml).toContain('max-w-4xl')
    expect(paymentHtml).not.toContain('data-slot="bottom-navigation"')
  })
})
