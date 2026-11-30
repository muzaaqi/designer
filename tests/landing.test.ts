import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { buttonVariants } from '@/components/ui/button'
import { badgeVariants } from '@/components/ui/badge'
import { ThemeProvider, getThemeScript, useTheme } from '@/components/theme-provider'
import {
  featuredDesignerSchema,
  landingDataSchema,
  formatStartingPrice,
} from '@/lib/schema/landing'
import {
  getLandingDataLogic,
  isDatabaseConfigured,
} from '@/server/services/landing'
import { buildSocialProviders } from '@/server/auth'
import {
  AuthErrorBanner,
  LANDING_NAV_ITEMS,
  ThemeToggleIcon,
} from '@/components/landing/landing-navbar'
import {
  BottomNavigation,
  BottomNavigationList,
} from '@/components/ui/bottom-navigation'
import { BrandLogo } from '@/components/landing/brand-logo'
import { SectionHead } from '@/components/landing/section-head'
import { LANDING_DELIVERABLES } from '@/components/landing/services-section'
import { TESTIMONIAL_STORIES } from '@/components/landing/testimonial-section'

describe('Task 1: Design System Primitives & ThemeProvider', () => {
  it('buttonVariants exposes beige and navy-outline brand variants', () => {
    const beigeClasses = buttonVariants({ variant: 'beige', size: 'lg' })
    expect(beigeClasses).toContain('bg-beige')
    expect(beigeClasses).toContain('text-beige-foreground')

    const navyOutlineClasses = buttonVariants({ variant: 'navy-outline' })
    expect(navyOutlineClasses).toContain('border-primary')
    expect(navyOutlineClasses).toContain('text-primary')
  })

  it('badgeVariants exposes editorial variant for hero kicker', () => {
    const editorialClasses = badgeVariants({ variant: 'editorial' })
    expect(editorialClasses).toContain('text-beige')
  })

  it('getThemeScript safely serializes storage key and escapes closing script tags', () => {
    const script = getThemeScript('ruang-desain-theme</script>', 'system')
    expect(script).not.toContain('</script>')
    expect(script).toContain('prefers-color-scheme: dark')
  })
})

describe('Task 2: Landing Schemas & Server Data Layer', () => {
  it('featuredDesignerSchema validates valid designer with nullable price and cover', () => {
    const valid = featuredDesignerSchema.safeParse({
      id: 'des-1',
      name: 'Arunika Studio',
      bio: 'Desain hunian modern berkarakter tropis.',
      avatarUrl: null,
      coverUrl: null,
      startingPrice: null,
      styles: ['Modern', 'Japandi'],
      roomTypes: ['living_room', 'bedroom'],
    })
    expect(valid.success).toBe(true)

    const negativePrice = featuredDesignerSchema.safeParse({
      id: 'des-2',
      name: 'Invalid Price Studio',
      bio: null,
      avatarUrl: null,
      coverUrl: null,
      startingPrice: -100,
      styles: [],
      roomTypes: [],
    })
    expect(negativePrice.success).toBe(false)
  })

  it('formatStartingPrice formats IDR currency and handles null or non-positive values', () => {
    expect(formatStartingPrice(3500000)).toBe('Mulai dari Rp 3.500.000')
    expect(formatStartingPrice(null)).toBe('Harga sesuai penawaran')
    expect(formatStartingPrice(0)).toBe('Harga sesuai penawaran')
  })

  it('getLandingDataLogic returns default room categories when catalog is empty', async () => {
    const data = await getLandingDataLogic({
      fetchDesigners: async () => [],
    })
    const parsed = landingDataSchema.safeParse(data)
    expect(parsed.success).toBe(true)
    expect(data.featuredDesigners).toEqual([])
    expect(data.roomCategories.map((c) => c.title)).toEqual([
      'Kamar Tidur',
      'Kamar Mandi',
      'Dapur',
    ])
  })

  it('getLandingDataLogic caps style tags cleanly and bubbles database failures', async () => {
    const data = await getLandingDataLogic({
      fetchDesigners: async () => [
        {
          id: 'des-1',
          name: 'Nara Atelier',
          bio: 'Interior modern kontemporer.',
          avatarUrl: null,
          coverUrl: null,
          startingPrice: 2500000,
          styles: ['Modern', 'Japandi', 'Scandinavian', 'Industrial'],
          roomTypes: ['bedroom'],
        },
      ],
    })
    expect(data.featuredDesigners[0]?.styles.length).toBeLessThanOrEqual(4)

    await expect(
      getLandingDataLogic({
        fetchDesigners: async () => {
          throw new Error('DB connection failed')
        },
      }),
    ).rejects.toThrow('DB connection failed')
  })
})

describe('Task 3: Navbar, BrandLogo & SectionHead', () => {
  it('LANDING_NAV_ITEMS exposes expected section anchors and human-centered labels', () => {
    expect(LANDING_NAV_ITEMS.map((item) => item.href)).toEqual([
      '#top',
      '#rooms',
      '#designers',
      '#how',
      '#about',
    ])
    expect(LANDING_NAV_ITEMS.every((item) => item.label.trim().length > 0)).toBe(
      true,
    )
    expect(LANDING_NAV_ITEMS.map((item) => item.label)).toEqual([
      'Beranda',
      'Ruang',
      'Desainer',
      'Cara Kerja',
      'Tentang',
    ])
  })

  it('BrandLogo and SectionHead components are exported', () => {
    expect(typeof BrandLogo).toBe('function')
    expect(typeof SectionHead).toBe('function')
  })
})

describe('Task 5: Deliverables & Testimonial Spotlight Data', () => {
  it('LANDING_DELIVERABLES matches PRD scope without out-of-scope BoQ/RAB calculator', () => {
    const titles = LANDING_DELIVERABLES.map((item) => item.title)
    expect(titles).toEqual([
      'Visual 2D/3D',
      'Gambar Kerja Teknis',
      'Revisi Terstruktur',
    ])
    expect(titles.join(' ')).not.toContain('RAB')
    expect(titles.join(' ')).not.toContain('BoQ')
  })

  it('TESTIMONIAL_STORIES contains 4 complete client spotlight entries', () => {
    expect(TESTIMONIAL_STORIES.length).toBe(4)
    for (const story of TESTIMONIAL_STORIES) {
      expect(story.quote.trim().length).toBeGreaterThan(20)
      expect(story.clientName.trim().length).toBeGreaterThan(0)
      expect(story.projectLocation.trim().length).toBeGreaterThan(0)
    }
  })
})

describe('Final Review Fixes (Critical & Important)', () => {
  it('keeps server-only db/env/schema imports out of src/server/functions/landing.ts', async () => {
    const fnSource = readFileSync(
      join(process.cwd(), 'src/server/functions/landing.ts'),
      'utf8',
    )
    expect(fnSource).not.toContain('@/server/db')
    expect(fnSource).not.toContain('@/server/env')
    expect(fnSource).not.toContain('drizzle-orm')
    expect(fnSource).not.toContain('export async function getLandingDataLogic')
    const fnModule = await import('@/server/functions/landing')
    expect(Object.keys(fnModule)).toEqual(['getLandingData'])
  })

  it('isDatabaseConfigured allows dummy URL only outside production', () => {
    const dummyUrl = 'postgresql://username:password@localhost:5432/mydb'
    expect(isDatabaseConfigured(dummyUrl, 'development')).toBe(false)
    expect(isDatabaseConfigured(dummyUrl, 'test')).toBe(false)
    expect(isDatabaseConfigured(dummyUrl, 'production')).toBe(true)
    expect(
      isDatabaseConfigured(
        'postgresql://user:pass@ep-pooler.neon.tech/neondb',
        'production',
      ),
    ).toBe(true)
  })

  it('buildSocialProviders omits google provider when OAuth credentials are empty', () => {
    expect(
      buildSocialProviders({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' }),
    ).toEqual({})
    expect(
      buildSocialProviders({
        GOOGLE_CLIENT_ID: 'client-123',
        GOOGLE_CLIENT_SECRET: undefined,
      }),
    ).toEqual({})
    expect(
      buildSocialProviders({
        GOOGLE_CLIENT_ID: 'client-123',
        GOOGLE_CLIENT_SECRET: 'secret-456',
      }),
    ).toEqual({
      google: {
        clientId: 'client-123',
        clientSecret: 'secret-456',
      },
    })
  })

  it('LandingNavbar keeps tablet-and-up links without hamburger Sheet and landing page renders AppBottomNavigation only for authenticated users', () => {
    const html = renderToStaticMarkup(
      AuthErrorBanner({
        message: 'OAuth belum dikonfigurasi',
        onDismiss: () => {},
      }),
    )
    expect(html).toContain('OAuth belum dikonfigurasi')
    expect(html).toContain('Tutup pesan autentikasi')

    const navbarSource = readFileSync(
      join(process.cwd(), 'src/components/landing/landing-navbar.tsx'),
      'utf8',
    )
    expect(navbarSource).toContain('AuthErrorBanner')
    expect(navbarSource).not.toContain('SheetContent')
    expect(navbarSource).not.toContain('MenuIcon')
    expect(navbarSource).toContain('md:flex')
    expect(navbarSource).toContain('md:hidden')

    const indexSource = readFileSync(
      join(process.cwd(), 'src/routes/index.tsx'),
      'utf8',
    )
    expect(indexSource).toContain('AppBottomNavigation')
    expect(indexSource).toContain('shouldShowBottomNavigation')
    expect(indexSource).not.toContain('LandingBottomNav')
  })

  it('BottomNavigation primitive exports UI building blocks for top-level app routes', () => {
    expect(typeof BottomNavigation).toBe('function')
    expect(typeof BottomNavigationList).toBe('function')
  })

  it('ThemeProvider initializes deterministically on SSR and ThemeToggleIcon avoids hydration flash', () => {
    function ThemeProbe() {
      const { theme, resolvedTheme } = useTheme()
      return createElement('span', null, `${theme}:${resolvedTheme}`)
    }

    const html = renderToStaticMarkup(
      createElement(RouterContextProvider, {
        router: getRouter(),
        children: createElement(ThemeProvider, {
          defaultTheme: 'light',
          children: createElement(ThemeProbe),
        }),
      }),
    )
    expect(html).toContain('light:light')

    const toggleHtml = renderToStaticMarkup(createElement(ThemeToggleIcon))
    expect(toggleHtml).toContain('dark:hidden')
    expect(toggleHtml).toContain('dark:block')
  })

  it('registers Ruang Desain SVG and PNG tab icons in __root.tsx and public/', () => {
    const svg = readFileSync(
      join(process.cwd(), 'public/favicon.svg'),
      'utf8',
    )
    expect(svg).toContain('<svg')
    expect(svg).toContain('#172130')

    const png32 = readFileSync(join(process.cwd(), 'public/favicon-32x32.png'))
    expect(png32.subarray(0, 4).toString('hex')).toBe('89504e47')

    const appleIcon = readFileSync(
      join(process.cwd(), 'public/apple-touch-icon.png'),
    )
    expect(appleIcon.subarray(0, 4).toString('hex')).toBe('89504e47')

    const rootSource = readFileSync(
      join(process.cwd(), 'src/routes/__root.tsx'),
      'utf8',
    )
    expect(rootSource).toContain("href: '/favicon.svg'")
    expect(rootSource).toContain("href: '/favicon-32x32.png'")
    expect(rootSource).toContain("href: '/apple-touch-icon.png'")
  })
})
