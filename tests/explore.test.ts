import { describe, expect, test } from 'bun:test'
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
