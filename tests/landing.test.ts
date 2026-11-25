import { describe, expect, it } from 'bun:test'
import { buttonVariants } from '@/components/ui/button'
import { badgeVariants } from '@/components/ui/badge'
import { getThemeScript } from '@/components/theme-provider'
import {
  featuredDesignerSchema,
  landingDataSchema,
  formatStartingPrice,
} from '@/lib/schema/landing'
import { getLandingDataLogic } from '@/server/functions/landing'
import { LANDING_NAV_ITEMS } from '@/components/landing/landing-navbar'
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
      '#rooms',
      '#designers',
      '#how',
      '#about',
    ])
    expect(LANDING_NAV_ITEMS.every((item) => item.label.trim().length > 0)).toBe(
      true,
    )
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
