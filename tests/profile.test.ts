import { describe, expect, it } from 'bun:test'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import {
  DESIGN_STYLE_PRESETS,
  ROOM_CATEGORY_LABELS,
  formatLastSeenLabel,
  getRoomCategoryLabel,
  isDesignerOnline,
  normalizeDesignerProfileInput,
  portfolioWorkCreateSchema,
} from '@/lib/schema/profile'

describe('Task 2: Isomorphic Profile, Portfolio & Presence Contracts', () => {
  it('maps all 7 ROOM_CATEGORIES to Indonesian labels cleanly', () => {
    for (const category of ROOM_CATEGORIES) {
      expect(ROOM_CATEGORY_LABELS[category]).toBeTruthy()
      expect(getRoomCategoryLabel(category).trim().length).toBeGreaterThan(0)
    }
    expect(getRoomCategoryLabel('bedroom')).toBe('Kamar Tidur')
    expect(getRoomCategoryLabel('home_office')).toBe('Ruang Kerja')
    expect(DESIGN_STYLE_PRESETS.length).toBeGreaterThanOrEqual(5)
  })

  it('computes 5-minute online presence thresholds and Indonesian last-seen copy', () => {
    const now = new Date('2026-11-30T10:00:00.000Z')
    const twoMinutesAgo = new Date('2026-11-30T09:58:00.000Z')
    const exactlyFiveMinutesAgo = new Date('2026-11-30T09:55:00.000Z')
    const twoHoursAgo = new Date('2026-11-30T08:00:00.000Z')
    const threeDaysAgo = new Date('2026-11-27T10:00:00.000Z')

    expect(isDesignerOnline(twoMinutesAgo, now)).toBe(true)
    expect(isDesignerOnline(exactlyFiveMinutesAgo, now)).toBe(true)
    expect(isDesignerOnline(twoHoursAgo, now)).toBe(false)
    expect(isDesignerOnline(null, now)).toBe(false)

    expect(formatLastSeenLabel(twoMinutesAgo, now)).toBe('Online')
    expect(formatLastSeenLabel(twoHoursAgo, now)).toBe('Aktif 2 jam lalu')
    expect(formatLastSeenLabel(threeDaysAgo, now)).toBe('Aktif 3 hari lalu')
    expect(formatLastSeenLabel(null, now)).toBe('Offline')
  })

  it('normalizes bio, city, optional startingPrice, deduplicates styles, and rejects negative prices', () => {
    const normalized = normalizeDesignerProfileInput({
      bio: '   ',
      city: '   Bandung  ',
      startingPrice: '0',
      styles: [
        'Japandi',
        'japandi',
        '  Modern  ',
        'Scandinavian',
        'Minimalist',
        'Industrial',
        'Tropical Modern',
        'Contemporary',
        'Warm Minimalist',
        'Extra Overflow',
      ],
      roomTypes: ['bedroom', 'bedroom', 'living_room'],
    })

    expect(normalized.bio).toBeNull()
    expect(normalized.city).toBe('Bandung')
    expect(normalized.startingPrice).toBeNull()
    expect(normalized.styles).toEqual([
      'Japandi',
      'Modern',
      'Scandinavian',
      'Minimalist',
      'Industrial',
      'Tropical Modern',
      'Contemporary',
      'Warm Minimalist',
    ])
    expect(normalized.roomTypes).toEqual(['bedroom', 'living_room'])

    const withValidPrice = normalizeDesignerProfileInput({
      bio: 'Spesialis ruang keluarga hangat',
      city: '',
      startingPrice: '3500000',
      styles: ['Modern'],
      roomTypes: ['living_room'],
    })
    expect(withValidPrice.city).toBeNull()
    expect(withValidPrice.startingPrice).toBe(3_500_000)

    expect(() =>
      normalizeDesignerProfileInput({
        bio: null,
        city: null,
        startingPrice: -5000,
        styles: [],
        roomTypes: [],
      }),
    ).toThrow()
  })

  it('validates portfolioWorkCreateSchema protocols and dynamic completionYear bounds', () => {
    expect(
      portfolioWorkCreateSchema.safeParse({
        title: 'Kamar Tidur Minimalis',
        description: null,
        imageUrl: 'https://cdn.example.com/portfolio/des-1/1.webp',
        category: 'bedroom',
        completionYear: 2025,
        isCover: true,
      }).success,
    ).toBe(true)

    expect(
      portfolioWorkCreateSchema.safeParse({
        title: 'XSS',
        imageUrl: 'javascript:alert(1)',
        category: 'bedroom',
      }).success,
    ).toBe(false)

    expect(
      portfolioWorkCreateSchema.safeParse({
        title: 'Old Year',
        imageUrl: 'https://cdn.example.com/1.webp',
        category: 'bedroom',
        completionYear: 1979,
      }).success,
    ).toBe(false)

    expect(
      portfolioWorkCreateSchema.safeParse({
        title: 'Far Future',
        imageUrl: 'https://cdn.example.com/1.webp',
        category: 'bedroom',
        completionYear: new Date().getUTCFullYear() + 2,
      }).success,
    ).toBe(false)
  })
})
