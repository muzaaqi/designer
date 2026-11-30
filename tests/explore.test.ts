import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { SessionUser } from '@/lib/schema/auth'
import {
  EXPLORE_PRICE_RANGES,
  EXPLORE_RATING_OPTIONS,
  EXPLORE_TABS,
  exploreSearchSchema,
  hasActiveExploreFilters,
  matchesExploreDesigner,
  matchesExploreInspiration,
} from '@/lib/schema/explore'
import type {
  ExploreDesignerCard,
  ExploreFilters,
  ExploreInspirationCard,
} from '@/lib/schema/explore'

const NOW = new Date('2026-11-30T08:00:00.000Z')
const ONLINE_SEEN = new Date(NOW.getTime() - 2 * 60_000).toISOString()
const OFFLINE_SEEN = new Date(NOW.getTime() - 25 * 60_000).toISOString()

function makeDesignerCard(
  overrides: Partial<ExploreDesignerCard> = {},
): ExploreDesignerCard {
  return {
    id: 'des-1',
    userId: 'user-des-1',
    name: 'Nadia Kusuma Studio',
    avatarUrl: null,
    coverUrl: 'https://cdn.example.com/cover-1.webp',
    bio: 'Desainer interior fokus pada ruang tenang bernuansa kayu.',
    city: 'Bandung',
    startingPrice: 2_500_000,
    styles: ['Japandi', 'Warm Minimalist'],
    roomTypes: ['bedroom', 'living_room'],
    lastSeenAt: ONLINE_SEEN,
    averageRating: 4.8,
    reviewCount: 6,
    ...overrides,
  }
}

function makeInspirationCard(
  overrides: Partial<ExploreInspirationCard> = {},
): ExploreInspirationCard {
  return {
    id: 'work-1',
    designerId: 'des-1',
    designerUserId: 'user-des-1',
    designerName: 'Nadia Kusuma Studio',
    designerAvatarUrl: null,
    designerCity: 'Bandung',
    designerLastSeenAt: ONLINE_SEEN,
    designerStartingPrice: 2_500_000,
    designerAverageRating: 4.8,
    designerReviewCount: 6,
    designerStyles: ['Japandi', 'Warm Minimalist'],
    title: 'Kamar Tidur Kayu Hangat Dago',
    description: 'Penataan cahaya lembut untuk kamar tidur utama.',
    imageUrl: 'https://cdn.example.com/work-1.webp',
    category: 'bedroom',
    completionYear: 2025,
    isFavorited: false,
    ...overrides,
  }
}

describe('Task 1: Isomorphic Explore Search/Filter Schemas & Pure Match Helpers', () => {
  test('exposes standard tabs, price presets, and rating options', () => {
    expect(EXPLORE_TABS).toEqual(['designers', 'inspirations', 'favorites'])
    expect(EXPLORE_PRICE_RANGES.length).toBeGreaterThanOrEqual(3)
    expect(EXPLORE_RATING_OPTIONS).toEqual([4.5, 4, 3])
  })

  test('exploreSearchSchema parses valid queries cleanly and recovers safely from malformed search params', () => {
    const valid = exploreSearchSchema.parse({
      tab: 'inspirations',
      q: '  japandi  ',
      room: 'bedroom',
      style: 'Japandi',
      city: 'Bandung',
      minPrice: '1000000',
      maxPrice: '4000000',
      minRating: '4',
      onlineOnly: 'true',
    })

    expect(valid).toEqual({
      tab: 'inspirations',
      q: 'japandi',
      room: 'bedroom',
      style: 'Japandi',
      city: 'Bandung',
      minPrice: 1_000_000,
      maxPrice: 4_000_000,
      minRating: 4,
      onlineOnly: true,
    })

    const recovered = exploreSearchSchema.parse({
      tab: 'unknown',
      q: '   ',
      room: 'spaceship',
      minPrice: -100,
      maxPrice: 'abc',
      minRating: 9,
      onlineOnly: 'false',
    })

    expect(recovered).toEqual({
      tab: 'designers',
      q: undefined,
      room: undefined,
      style: undefined,
      city: undefined,
      minPrice: undefined,
      maxPrice: undefined,
      minRating: undefined,
      onlineOnly: undefined,
    })
  })

  test('matchesExploreDesigner filters cross-field search, rooms, styles, city, online presence, price bounds, and verified rating', () => {
    const card = makeDesignerCard()
    const unreviewed = makeDesignerCard({
      id: 'des-2',
      userId: 'user-des-2',
      name: 'Raka Studio',
      city: 'Jakarta',
      startingPrice: null,
      averageRating: null,
      reviewCount: 0,
      lastSeenAt: OFFLINE_SEEN,
    })

    // Cross-field q match (name, city, bio, styles) case-insensitive
    expect(matchesExploreDesigner(card, { q: 'nadia' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { q: 'bandung' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { q: 'kayu' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { q: 'warm minimalist' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { q: 'industrial' }, NOW)).toBe(false)

    // Room, style, city, onlineOnly
    expect(matchesExploreDesigner(card, { room: 'bedroom' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { room: 'kitchen' }, NOW)).toBe(false)
    expect(matchesExploreDesigner(card, { style: 'japandi' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { city: 'bandung' }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { onlineOnly: true }, NOW)).toBe(true)
    expect(matchesExploreDesigner(unreviewed, { onlineOnly: true }, NOW)).toBe(
      false,
    )

    // Numeric price bounds exclude startingPrice === null and inverted min > max returns false
    expect(
      matchesExploreDesigner(
        card,
        { minPrice: 2_000_000, maxPrice: 3_000_000 },
        NOW,
      ),
    ).toBe(true)
    expect(
      matchesExploreDesigner(
        unreviewed,
        { minPrice: 1_000_000 },
        NOW,
      ),
    ).toBe(false)
    expect(
      matchesExploreDesigner(
        card,
        { minPrice: 5_000_000, maxPrice: 2_000_000 },
        NOW,
      ),
    ).toBe(false)

    // Verified rating filter excludes null averageRating cleanly
    expect(matchesExploreDesigner(card, { minRating: 4.5 }, NOW)).toBe(true)
    expect(matchesExploreDesigner(card, { minRating: 5 }, NOW)).toBe(false)
    expect(matchesExploreDesigner(unreviewed, { minRating: 1 }, NOW)).toBe(
      false,
    )
  })

  test('matchesExploreInspiration filters by work category, work text/designer metadata, and designer facets', () => {
    const work = makeInspirationCard()
    const unreviewedWork = makeInspirationCard({
      id: 'work-2',
      category: 'kitchen',
      title: 'Dapur Minimalis Terbuka',
      description: null,
      designerCity: 'Surabaya',
      designerStartingPrice: null,
      designerAverageRating: null,
      designerReviewCount: 0,
      designerLastSeenAt: OFFLINE_SEEN,
    })

    expect(matchesExploreInspiration(work, { room: 'bedroom' }, NOW)).toBe(true)
    expect(matchesExploreInspiration(work, { room: 'kitchen' }, NOW)).toBe(
      false,
    )
    expect(matchesExploreInspiration(work, { q: 'dago' }, NOW)).toBe(true)
    expect(matchesExploreInspiration(work, { q: 'cahaya lembut' }, NOW)).toBe(
      true,
    )
    expect(matchesExploreInspiration(work, { q: 'bandung' }, NOW)).toBe(true)
    expect(matchesExploreInspiration(work, { q: 'japandi' }, NOW)).toBe(true)
    expect(
      matchesExploreInspiration(
        work,
        { city: 'bandung', style: 'japandi', minRating: 4.5, onlineOnly: true },
        NOW,
      ),
    ).toBe(true)
    expect(
      matchesExploreInspiration(unreviewedWork, { minPrice: 500_000 }, NOW),
    ).toBe(false)
    expect(
      matchesExploreInspiration(unreviewedWork, { minRating: 3 }, NOW),
    ).toBe(false)
  })

  test('hasActiveExploreFilters detects empty vs active filter states', () => {
    expect(hasActiveExploreFilters({})).toBe(false)
    expect(
      hasActiveExploreFilters({
        q: undefined,
        room: undefined,
        style: undefined,
        city: undefined,
        minPrice: undefined,
        maxPrice: undefined,
        minRating: undefined,
        onlineOnly: false,
      }),
    ).toBe(false)

    const activeCases: ExploreFilters[] = [
      { q: 'japandi' },
      { room: 'bedroom' },
      { style: 'Modern' },
      { city: 'Jakarta' },
      { minPrice: 1_000_000 },
      { maxPrice: 3_000_000 },
      { minRating: 4 },
      { onlineOnly: true },
    ]

    for (const filters of activeCases) {
      expect(hasActiveExploreFilters(filters)).toBe(true)
    }
  })
})

describe('Task 2: Explore Services, Real Rating Aggregation & Favorites Access', () => {
  const clientUser: SessionUser = {
    id: 'user-client-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client',
  }

  const designerUser: SessionUser = {
    id: 'user-des-1',
    name: 'Nadia Kusuma Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer',
  }

  test('getExploreDesignersLogic computes verified ratings from review stats, resolves cover fallback, and filters properly', async () => {
    const { getExploreDesignersLogic } = await import('@/server/services/explore')

    const snapshot = {
      designers: [
        {
          id: 'des-1',
          userId: 'user-des-1',
          name: 'Nadia Kusuma Studio',
          avatarUrl: null,
          bio: 'Desainer Japandi Bandung',
          city: 'Bandung',
          startingPrice: 2_500_000,
          styles: ['Japandi', 'Warm Minimalist'],
          roomTypes: ['bedroom', 'living_room'],
          lastSeenAt: ONLINE_SEEN,
        },
        {
          id: 'des-2',
          userId: 'user-des-2',
          name: 'Raka Modern Living',
          avatarUrl: null,
          bio: 'Studio desain dapur modern Jakarta',
          city: 'Jakarta',
          startingPrice: null,
          styles: ['Modern'],
          roomTypes: ['kitchen'],
          lastSeenAt: OFFLINE_SEEN,
        },
      ],
      portfolioItems: [
        {
          id: 'w-1',
          designerId: 'des-1',
          title: 'Ruang Keluarga Hangat',
          description: null,
          imageUrl: 'https://cdn.example.com/w1.webp',
          category: 'living_room' as const,
          completionYear: 2025,
          isCover: false,
          sortOrder: 0,
          createdAt: NOW,
        },
        {
          id: 'w-2',
          designerId: 'des-1',
          title: 'Kamar Tidur Utama',
          description: null,
          imageUrl: 'https://cdn.example.com/w2-cover.webp',
          category: 'bedroom' as const,
          completionYear: 2025,
          isCover: true,
          sortOrder: 1,
          createdAt: NOW,
        },
      ],
      reviewStats: [
        {
          designerUserId: 'user-des-1',
          reviewCount: 3,
          averageRating: 4.666666,
        },
      ],
      favoritePortfolioIds: ['w-1'],
    }

    const allDesigners = await getExploreDesignersLogic(
      {},
      {
        isDbConfigured: () => true,
        loadSnapshot: async () => snapshot,
        now: () => NOW,
      },
    )

    expect(allDesigners).toHaveLength(2)
    expect(allDesigners[0]?.coverUrl).toBe('https://cdn.example.com/w2-cover.webp')
    expect(allDesigners[0]?.averageRating).toBe(4.7)
    expect(allDesigners[0]?.reviewCount).toBe(3)
    expect(allDesigners[1]?.coverUrl).toBeNull()
    expect(allDesigners[1]?.averageRating).toBeNull()
    expect(allDesigners[1]?.reviewCount).toBe(0)

    const minRated = await getExploreDesignersLogic(
      { minRating: 4 },
      {
        isDbConfigured: () => true,
        loadSnapshot: async () => snapshot,
        now: () => NOW,
      },
    )
    expect(minRated.map((item) => item.id)).toEqual(['des-1'])

    const unconfigured = await getExploreDesignersLogic(
      {},
      { isDbConfigured: () => false },
    )
    expect(unconfigured).toEqual([])
  })

  test('getExploreInspirationsLogic and getClientFavoritesLogic enforce client-only favorites and authorization', async () => {
    const { ExploreError, getClientFavoritesLogic, getExploreInspirationsLogic } =
      await import('@/server/services/explore')

    const snapshot = {
      designers: [
        {
          id: 'des-1',
          userId: 'user-des-1',
          name: 'Nadia Kusuma Studio',
          avatarUrl: null,
          bio: 'Desainer Bandung',
          city: 'Bandung',
          startingPrice: 2_500_000,
          styles: ['Japandi'],
          roomTypes: ['bedroom', 'living_room'],
          lastSeenAt: ONLINE_SEEN,
        },
      ],
      portfolioItems: [
        {
          id: 'w-1',
          designerId: 'des-1',
          title: 'Kamar Tidur Japandi',
          description: 'Tenang dengan cahaya alami',
          imageUrl: 'https://cdn.example.com/w1.webp',
          category: 'bedroom' as const,
          completionYear: 2025,
          isCover: true,
          sortOrder: 0,
          createdAt: NOW,
        },
        {
          id: 'w-2',
          designerId: 'des-1',
          title: 'Ruang Keluarga Minimalis',
          description: null,
          imageUrl: 'https://cdn.example.com/w2.webp',
          category: 'living_room' as const,
          completionYear: 2024,
          isCover: false,
          sortOrder: 1,
          createdAt: NOW,
        },
      ],
      reviewStats: [],
      favoritePortfolioIds: ['w-2'],
    }

    const clientWorks = await getExploreInspirationsLogic({}, clientUser, {
      isDbConfigured: () => true,
      loadSnapshot: async () => snapshot,
      now: () => NOW,
    })
    expect(clientWorks.find((w) => w.id === 'w-2')?.isFavorited).toBe(true)
    expect(clientWorks.find((w) => w.id === 'w-1')?.isFavorited).toBe(false)

    const guestWorks = await getExploreInspirationsLogic({}, null, {
      isDbConfigured: () => true,
      loadSnapshot: async () => snapshot,
      now: () => NOW,
    })
    expect(guestWorks.every((w) => !w.isFavorited)).toBe(true)

    const designerWorks = await getExploreInspirationsLogic({}, designerUser, {
      isDbConfigured: () => true,
      loadSnapshot: async () => snapshot,
      now: () => NOW,
    })
    expect(designerWorks.every((w) => !w.isFavorited)).toBe(true)

    const clientFavorites = await getClientFavoritesLogic(clientUser, {}, {
      isDbConfigured: () => true,
      loadSnapshot: async () => snapshot,
      now: () => NOW,
    })
    expect(clientFavorites.map((w) => w.id)).toEqual(['w-2'])
    expect(clientFavorites[0]?.isFavorited).toBe(true)

    await expect(
      getClientFavoritesLogic(null, {}, { isDbConfigured: () => true }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })

    try {
      await getClientFavoritesLogic(designerUser, {}, { isDbConfigured: () => true })
      expect.unreachable('Designer favorites query should be forbidden')
    } catch (err) {
      expect(err).toBeInstanceOf(ExploreError)
      expect((err as InstanceType<typeof ExploreError>).code).toBe('FORBIDDEN')
    }
  })

  test('getExplorePageDataLogic handles guest favorites auth state, designer tab coercion, and facet options', async () => {
    const { getExplorePageDataLogic } = await import('@/server/services/explore')

    const snapshot = {
      designers: [
        {
          id: 'des-1',
          userId: 'user-des-1',
          name: 'Nadia Studio',
          avatarUrl: null,
          bio: null,
          city: 'Bandung',
          startingPrice: 2_500_000,
          styles: ['Japandi', 'Warm Minimalist'],
          roomTypes: ['bedroom'],
          lastSeenAt: ONLINE_SEEN,
        },
        {
          id: 'des-2',
          userId: 'user-des-2',
          name: 'Arka Jakarta',
          avatarUrl: null,
          bio: null,
          city: 'Jakarta',
          startingPrice: 4_000_000,
          styles: ['Modern', 'Japandi'],
          roomTypes: ['kitchen'],
          lastSeenAt: OFFLINE_SEEN,
        },
      ],
      portfolioItems: [],
      reviewStats: [],
      favoritePortfolioIds: [],
    }

    const guestFavoritesPage = await getExplorePageDataLogic(
      { tab: 'favorites' },
      null,
      {
        isDbConfigured: () => true,
        loadSnapshot: async () => snapshot,
        now: () => NOW,
      },
    )
    expect(guestFavoritesPage.tab).toBe('favorites')
    expect(guestFavoritesPage.favoritesRequiresAuth).toBe(true)
    expect(guestFavoritesPage.favorites).toEqual([])
    expect(guestFavoritesPage.availableCities).toEqual(['Bandung', 'Jakarta'])
    expect(guestFavoritesPage.availableStyles).toEqual([
      'Japandi',
      'Modern',
      'Warm Minimalist',
    ])

    const designerOnFavorites = await getExplorePageDataLogic(
      { tab: 'favorites' },
      designerUser,
      {
        isDbConfigured: () => true,
        loadSnapshot: async () => snapshot,
        now: () => NOW,
      },
    )
    expect(designerOnFavorites.tab).toBe('designers')
    expect(designerOnFavorites.favoritesRequiresAuth).toBe(false)
    expect(designerOnFavorites.favorites).toEqual([])
  })

  test('isolates server-only modules from src/server/functions/explore.ts', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/explore.ts'),
      'utf8',
    )
    const staticImports = fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('drizzle-orm')
    }

    const exploreFns = await import('@/server/functions/explore')
    expect(Object.keys(exploreFns).sort()).toEqual([
      'getClientFavoritesFn',
      'getExploreDesignersFn',
      'getExploreInspirationsFn',
      'getExplorePageDataFn',
    ])
  })
})

function renderExploreWithRouter(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router: getRouter(),
      children: createElement(TooltipProvider, {
        children: node,
      }),
    }),
  )
}

describe('Task 3: /explore Components, Sub-Navigation & Clean Photography', () => {
  const clientUser: SessionUser = {
    id: 'cli-1',
    name: 'Sinta',
    email: 'sinta@example.com',
    image: null,
    role: 'client',
  }

  const designerUser: SessionUser = {
    id: 'des-user-1',
    name: 'Nadia Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer',
  }

  const baseDesignerCard: ExploreDesignerCard = makeDesignerCard()
  const unreviewedDesignerCard: ExploreDesignerCard = makeDesignerCard({
    id: 'des-2',
    userId: 'user-des-2',
    name: 'Raka Studio',
    city: 'Jakarta',
    startingPrice: null,
    averageRating: null,
    reviewCount: 0,
    lastSeenAt: OFFLINE_SEEN,
  })
  const baseInspirationCard: ExploreInspirationCard = makeInspirationCard({
    isFavorited: false,
  })
  const savedInspirationCard: ExploreInspirationCard = makeInspirationCard({
    id: 'work-2',
    title: 'Ruang Keluarga Oak',
    isFavorited: true,
  })

  test('renders ExploreView Desainer tab inside max-w-7xl with Client bottom nav, sub-nav, filters, verified rating, and clean card links', async () => {
    const { ExploreView } = await import('@/components/explore/explore-view')

    const html = renderExploreWithRouter(
      createElement(ExploreView, {
        viewer: clientUser,
        data: {
          tab: 'designers',
          filters: {},
          designers: [baseDesignerCard, unreviewedDesignerCard],
          inspirations: [baseInspirationCard],
          favorites: [savedInspirationCard],
          availableCities: ['Bandung', 'Jakarta'],
          availableStyles: ['Japandi', 'Warm Minimalist'],
          favoritesRequiresAuth: false,
        },
        onUpdateSearch: () => {},
      }),
    )

    expect(html).toContain('max-w-7xl')
    expect(html).toContain('aria-label="Navigasi utama"')
    expect(html).toContain('Desainer')
    expect(html).toContain('Inspirasi')
    expect(html).toContain('Favorit')
    expect(html).toContain('<search')
    expect(html).toContain('Kategori Ruangan')
    expect(html).toContain('Gaya Desain')
    expect(html).toContain('Kota')
    expect(html).toContain('Rentang Harga Awal')
    expect(html).toContain('Rating Minimum')
    expect(html).toContain('Hanya desainer online')
    expect(html).toContain('Nadia Kusuma Studio')
    expect(html).toContain('4.8 (6)')
    expect(html).toContain('Belum ada ulasan')
    expect(html).toContain('Mulai dari Rp 2.500.000')
    expect(html).toContain('Harga sesuai penawaran')
    expect(html).toContain('/designers/des-1')
    expect(html).toContain('Lihat Profil')
  })

  test('renders Inspirasi tab with unobstructed 16/10 photography and Client Simpan Favorit controls below the image', async () => {
    const { ExploreView } = await import('@/components/explore/explore-view')

    const html = renderExploreWithRouter(
      createElement(ExploreView, {
        viewer: clientUser,
        data: {
          tab: 'inspirations',
          filters: {},
          designers: [baseDesignerCard],
          inspirations: [baseInspirationCard, savedInspirationCard],
          favorites: [savedInspirationCard],
          availableCities: ['Bandung'],
          availableStyles: ['Japandi'],
          favoritesRequiresAuth: false,
        },
        onUpdateSearch: () => {},
      }),
    )

    expect(html).toContain('Kamar Tidur Kayu Hangat Dago')
    expect(html).toContain('Ruang Keluarga Oak')
    expect(html).toContain('Simpan Favorit')
    expect(html).toContain('Tersimpan')
    expect(html).toContain('/designers/des-1')
    // No overlay buttons or badges inside aspect-ratio image frames
    const aspectBlocks =
      html.match(/<div[^>]*data-slot="aspect-ratio"[^>]*>[\s\S]*?<\/div>/g) ?? []
    expect(aspectBlocks.length).toBeGreaterThan(0)
    for (const block of aspectBlocks) {
      expect(block).not.toContain('<button')
      expect(block).not.toContain('data-slot="badge"')
    }
  })

  test('hides BottomNavigation and Favorit tab for Designer viewer and shows Guest auth callout on Favorit tab', async () => {
    const { ExploreView } = await import('@/components/explore/explore-view')

    const designerHtml = renderExploreWithRouter(
      createElement(ExploreView, {
        viewer: designerUser,
        data: {
          tab: 'designers',
          filters: {},
          designers: [baseDesignerCard],
          inspirations: [baseInspirationCard],
          favorites: [],
          availableCities: ['Bandung'],
          availableStyles: ['Japandi'],
          favoritesRequiresAuth: false,
        },
        onUpdateSearch: () => {},
      }),
    )

    expect(designerHtml).not.toContain('aria-label="Navigasi utama"')
    expect(designerHtml).not.toContain('Favorit')

    const guestFavoritesHtml = renderExploreWithRouter(
      createElement(ExploreView, {
        viewer: null,
        data: {
          tab: 'favorites',
          filters: {},
          designers: [],
          inspirations: [],
          favorites: [],
          availableCities: [],
          availableStyles: [],
          favoritesRequiresAuth: true,
        },
        onUpdateSearch: () => {},
      }),
    )

    expect(guestFavoritesHtml).toContain('Masuk')
    expect(guestFavoritesHtml).toContain('Favorit')
  })

  test('renders ExploreSkeleton and ExploreErrorBoundary inside max-w-7xl cleanly', async () => {
    const { ExploreSkeleton } = await import(
      '@/components/explore/explore-skeleton'
    )
    const { ExploreErrorBoundary } = await import(
      '@/components/explore/explore-error-boundary'
    )

    const skeletonHtml = renderExploreWithRouter(createElement(ExploreSkeleton))
    expect(skeletonHtml).toContain('max-w-7xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderExploreWithRouter(
      createElement(ExploreErrorBoundary, {
        error: new Error('Gagal terhubung ke katalog'),
      }),
    )
    expect(errorHtml).toContain('max-w-7xl')
    expect(errorHtml).toContain('Coba Lagi')
  })
})

describe('Task 4: /explore Route & Landing Navigation Integration', () => {
  test('declares resilient boundaries, validateSearch, beforeLoad, and loaderDeps in src/routes/explore.tsx', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/explore.tsx'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/explore')")
    expect(routeSource).toContain('exploreSearchSchema')
    expect(routeSource).toContain('validateSearch')
    expect(routeSource).toContain('redirectIfUnonboardedBeforeLoad')
    expect(routeSource).toContain('loaderDeps')
    expect(routeSource).toContain('getExplorePageDataFn')
    expect(routeSource).toContain('pendingComponent: ExploreSkeleton')
    expect(routeSource).toContain('errorComponent: ExploreErrorBoundary')
  })

  test('links Landing RoomsSection category cards and HeroSection primary CTA directly to /explore', () => {
    const roomsSource = readFileSync(
      resolve(process.cwd(), 'src/components/landing/rooms-section.tsx'),
      'utf8',
    )
    expect(roomsSource).toContain('actionHref="/explore"')
    expect(roomsSource).toContain('to="/explore"')
    expect(roomsSource).toContain("tab: 'inspirations'")
    expect(roomsSource).toContain('room: category.slug')

    const heroSource = readFileSync(
      resolve(process.cwd(), 'src/components/landing/hero-section.tsx'),
      'utf8',
    )
    expect(heroSource).toContain('to="/explore"')
    expect(heroSource).not.toContain('href="#designers"')
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  test('orders designer profiles with lastSeenAt DESC NULLS LAST so null presence never outranks online designers', () => {
    const exploreServiceSource = readFileSync(
      resolve(process.cwd(), 'src/server/services/explore.ts'),
      'utf8',
    )
    expect(exploreServiceSource).toContain('DESC NULLS LAST')
  })

  test('does not coerce whitespace price or rating query params to zero', () => {
    const parsed = exploreSearchSchema.parse({
      minPrice: '   ',
      maxPrice: '\t ',
      minRating: '   ',
    })
    expect(parsed.minPrice).toBeUndefined()
    expect(parsed.maxPrice).toBeUndefined()
    expect(parsed.minRating).toBeUndefined()
  })

  test('preserves numeric and boolean-like URL search strings parsed by TanStack Router defaultParseSearch', () => {
    const parsed = exploreSearchSchema.parse({
      q: 2025,
      style: true,
      city: 123,
    })
    expect(parsed.q).toBe('2025')
    expect(parsed.style).toBe('true')
    expect(parsed.city).toBe('123')
  })
})




