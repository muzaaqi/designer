import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  ClientProfileView,
  shouldSyncClientUserFromLoader,
} from '@/components/profile/client-profile-view'
import { DesignerProfileView } from '@/components/profile/designer-profile-view'
import { ProfileErrorBoundary } from '@/components/profile/profile-error-boundary'
import { ProfileSkeleton } from '@/components/profile/profile-skeleton'
import { PublicDesignerProfileView } from '@/components/profile/public-designer-profile-view'
import { ROOM_CATEGORIES } from '@/lib/schema/domain'
import {
  DESIGN_STYLE_PRESETS,
  ROOM_CATEGORY_LABELS,
  formatLastSeenLabel,
  getRoomCategoryLabel,
  isDesignerOnline,
  normalizeClientProfileInput,
  normalizeDesignerProfileInput,
  portfolioWorkCreateSchema,
} from '@/lib/schema/profile'
import {
  ProfileError,
  createPortfolioItemLogic,
  deletePortfolioItemLogic,
  getMyProfileLogic,
  getPublicDesignerProfileLogic,
  setCoverPortfolioItemLogic,
  toggleFavoriteLogic,
  updateClientProfileLogic,
  updatePortfolioItemLogic,
} from '@/server/services/profile'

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

describe('Task 3: Profile Service, Ownership Guards & Reviews Aggregation', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  const designerUser = {
    id: 'des-user-1',
    name: 'Arunika Studio',
    email: 'arunika@example.com',
    image: 'https://cdn.example.com/avatar.webp',
    role: 'designer' as const,
  }

  const baseProfile = {
    id: 'des-prof-1',
    userId: 'des-user-1',
    name: 'Arunika Studio',
    avatarUrl: 'https://cdn.example.com/avatar.webp',
    bio: 'Desain hangat dan tenang',
    city: 'Bandung',
    startingPrice: 2_500_000,
    styles: ['Japandi'],
    roomTypes: ['bedroom' as const],
    lastSeenAt: '2026-11-30T10:00:00.000Z',
  }

  it('returns client profile count and aggregates designer reviews via profile.userId', async () => {
    const clientData = await getMyProfileLogic(clientUser, {
      countClientFavorites: async () => 4,
      ensureDesignerProfile: async () => {
        throw new Error('Should not initialize designer profile for client')
      },
      findReviewsByDesignerUserId: async () => [],
      findPortfolioByDesignerId: async () => [],
    })
    expect(clientData).toEqual({
      role: 'client',
      user: clientUser,
      favoritesCount: 4,
    })

    const queriedDesignerUserIds: string[] = []
    const designerData = await getMyProfileLogic(designerUser, {
      countClientFavorites: async () => 0,
      ensureDesignerProfile: async () => baseProfile,
      findPortfolioByDesignerId: async () => [],
      findReviewsByDesignerUserId: async (userId) => {
        queriedDesignerUserIds.push(userId)
        return [
          {
            id: 'rev-1',
            orderId: 'ord-1',
            clientName: 'Dina',
            clientAvatarUrl: null,
            roomCategory: 'bedroom',
            rating: 5,
            comment: 'Sangat rapi',
            createdAt: '2026-11-29T10:00:00.000Z',
          },
          {
            id: 'rev-2',
            orderId: 'ord-2',
            clientName: 'Bima',
            clientAvatarUrl: null,
            roomCategory: 'living_room',
            rating: 4,
            comment: 'Nyaman',
            createdAt: '2026-11-28T10:00:00.000Z',
          },
        ]
      },
    })

    expect(designerData.role).toBe('designer')
    if (designerData.role === 'designer') {
      expect(queriedDesignerUserIds).toEqual(['des-user-1'])
      expect(designerData.reviewCount).toBe(2)
      expect(designerData.averageRating).toBe(4.5)
    }
  })

  it('auto-promotes first work as cover, unsets sibling covers, and promotes next work on cover deletion', async () => {
    const createdRecords: Array<{ isCover: boolean; sortOrder: number }> = []
    let unsetCalled = 0

    const firstWork = await createPortfolioItemLogic(
      designerUser,
      {
        title: 'Karya Pertama',
        description: null,
        imageUrl: 'https://cdn.example.com/1.webp',
        category: 'bedroom',
        completionYear: 2025,
        isCover: false,
        sortOrder: 0,
      },
      {
        ensureDesignerProfile: async () => baseProfile,
        listPortfolioForDesigner: async () => [],
        clearCoverForDesigner: async () => {
          unsetCalled += 1
        },
        insertPortfolioItem: async (values) => {
          createdRecords.push({
            isCover: values.isCover,
            sortOrder: values.sortOrder,
          })
          return {
            id: 'port-1',
            designerId: baseProfile.id,
            title: values.title,
            description: values.description ?? null,
            imageUrl: values.imageUrl,
            category: values.category,
            completionYear: values.completionYear ?? null,
            isCover: values.isCover,
            sortOrder: values.sortOrder,
            createdAt: '2026-11-30T10:00:00.000Z',
          }
        },
      },
    )

    expect(firstWork.isCover).toBe(true)
    expect(unsetCalled).toBe(1)
    expect(createdRecords[0]?.isCover).toBe(true)

    const promotedIds: string[] = []
    await deletePortfolioItemLogic(
      designerUser,
      { portfolioItemId: 'port-1' },
      {
        ensureDesignerProfile: async () => baseProfile,
        findPortfolioItemById: async () => ({
          id: 'port-1',
          designerId: baseProfile.id,
          isCover: true,
        }),
        deletePortfolioById: async () => {},
        findNextPortfolioItem: async () => ({
          id: 'port-2',
          designerId: baseProfile.id,
        }),
        markPortfolioAsCover: async (id) => {
          promotedIds.push(id)
        },
      },
    )
    expect(promotedIds).toEqual(['port-2'])
  })

  it('blocks cross-designer IDOR mutations across delete, update, and setCover', async () => {
    const foreignItem = {
      id: 'port-foreign',
      designerId: 'other-designer-profile',
      isCover: false,
    }

    await expect(
      deletePortfolioItemLogic(
        designerUser,
        { portfolioItemId: 'port-foreign' },
        {
          ensureDesignerProfile: async () => baseProfile,
          findPortfolioItemById: async () => foreignItem,
          deletePortfolioById: async () => {
            throw new Error('Must not delete foreign item')
          },
          findNextPortfolioItem: async () => null,
          markPortfolioAsCover: async () => {},
        },
      ),
    ).rejects.toThrow(ProfileError)

    await expect(
      updatePortfolioItemLogic(
        designerUser,
        {
          portfolioItemId: 'port-foreign',
          title: 'Hijack',
          description: null,
          imageUrl: 'https://cdn.example.com/1.webp',
          category: 'kitchen',
          completionYear: 2024,
          isCover: true,
          sortOrder: 0,
        },
        {
          ensureDesignerProfile: async () => baseProfile,
          findPortfolioItemById: async () => foreignItem,
          clearCoverForDesigner: async () => {},
          updatePortfolioById: async () => {
            throw new Error('Must not update foreign item')
          },
        },
      ),
    ).rejects.toThrow(ProfileError)

    await expect(
      setCoverPortfolioItemLogic(
        designerUser,
        { portfolioItemId: 'port-foreign' },
        {
          ensureDesignerProfile: async () => baseProfile,
          findPortfolioItemById: async () => foreignItem,
          clearCoverForDesigner: async () => {},
          markPortfolioAsCover: async () => {
            throw new Error('Must not promote foreign item')
          },
        },
      ),
    ).rejects.toThrow(ProfileError)
  })

  it('enforces client-only favorite toggles, nonexistent item handling, and deterministic flipping', async () => {
    await expect(
      toggleFavoriteLogic(
        designerUser,
        { portfolioItemId: 'port-1' },
        {
          portfolioExists: async () => true,
          hasFavorite: async () => false,
          insertFavorite: async () => {},
          deleteFavorite: async () => {},
        },
      ),
    ).rejects.toThrow(ProfileError)

    await expect(
      toggleFavoriteLogic(
        clientUser,
        { portfolioItemId: 'missing-id' },
        {
          portfolioExists: async () => false,
          hasFavorite: async () => false,
          insertFavorite: async () => {},
          deleteFavorite: async () => {},
        },
      ),
    ).rejects.toThrow(ProfileError)

    const favOn = await toggleFavoriteLogic(
      clientUser,
      { portfolioItemId: 'port-1' },
      {
        portfolioExists: async () => true,
        hasFavorite: async () => false,
        insertFavorite: async () => {},
        deleteFavorite: async () => {},
      },
    )
    expect(favOn).toEqual({ favorited: true })

    const favOff = await toggleFavoriteLogic(
      clientUser,
      { portfolioItemId: 'port-1' },
      {
        portfolioExists: async () => true,
        hasFavorite: async () => true,
        insertFavorite: async () => {},
        deleteFavorite: async () => {},
      },
    )
    expect(favOff).toEqual({ favorited: false })
  })

  it('returns null rating without fake defaults on zero reviews and annotates Client favorites publicly', async () => {
    const emptyDbResult = await getPublicDesignerProfileLogic(
      'des-prof-1',
      null,
      {
        isDbConfigured: () => false,
        findPublicDesigner: async () => null,
        findPortfolioByDesignerId: async () => [],
        findReviewsByDesignerUserId: async () => [],
        findClientFavoriteIds: async () => new Set(),
      },
    )
    expect(emptyDbResult).toBeNull()

    const publicData = await getPublicDesignerProfileLogic(
      'des-prof-1',
      clientUser,
      {
        isDbConfigured: () => true,
        findPublicDesigner: async () => baseProfile,
        findPortfolioByDesignerId: async () => [
          {
            id: 'port-1',
            designerId: baseProfile.id,
            title: 'Kamar Utama',
            description: null,
            imageUrl: 'https://cdn.example.com/1.webp',
            category: 'bedroom',
            completionYear: 2025,
            isCover: true,
            sortOrder: 0,
            createdAt: '2026-11-30T10:00:00.000Z',
          },
        ],
        findReviewsByDesignerUserId: async () => [],
        findClientFavoriteIds: async () => new Set(['port-1']),
      },
    )

    expect(publicData?.reviewCount).toBe(0)
    expect(publicData?.averageRating).toBeNull()
    expect(publicData?.portfolioItems[0]?.isFavorited).toBe(true)
  })

  it('keeps server-only modules out of src/server/functions/profile.ts and exports all 10 functions', async () => {
    const fnSource = readFileSync(
      join(process.cwd(), 'src/server/functions/profile.ts'),
      'utf8',
    )
    expect(fnSource).not.toContain('@/server/db')
    expect(fnSource).not.toContain('@/server/env')
    expect(fnSource).not.toContain('@/server/auth')
    expect(fnSource).not.toContain('drizzle-orm')

    const fnModule = await import('@/server/functions/profile')
    expect(Object.keys(fnModule).sort()).toEqual([
      'createPortfolioItemFn',
      'deletePortfolioItemFn',
      'getMyProfileFn',
      'getPublicDesignerProfileFn',
      'refreshDesignerPresenceFn',
      'setCoverPortfolioItemFn',
      'toggleFavoriteFn',
      'updateClientProfileFn',
      'updateDesignerProfileFn',
      'updatePortfolioItemFn',
    ])
  })
})

function renderProfileWithRouter(node: ReactElement): string {
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router: getRouter(),
      children: createElement(TooltipProvider, {
        children: node,
      }),
    }),
  )
}

describe('Task 4: Unified /profile Views & Resilience UI', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  const designerUser = {
    id: 'des-user-1',
    name: 'Arunika Studio',
    email: 'arunika@example.com',
    image: 'https://cdn.example.com/avatar.webp',
    role: 'designer' as const,
  }

  it('renders DesignerProfileView inside max-w-4xl AppShell with portfolio editor, reviews, and Designer nav', () => {
    const html = renderProfileWithRouter(
      createElement(DesignerProfileView, {
        data: {
          role: 'designer',
          user: designerUser,
          profile: {
            id: 'des-prof-1',
            userId: 'des-user-1',
            name: 'Arunika Studio',
            avatarUrl: designerUser.image,
            bio: 'Desain hangat dan fungsional',
            city: 'Bandung',
            startingPrice: 2_500_000,
            styles: ['Japandi'],
            roomTypes: ['bedroom'],
            lastSeenAt: new Date().toISOString(),
          },
          portfolioItems: [
            {
              id: 'port-1',
              designerId: 'des-prof-1',
              title: 'Kamar Tidur Dago',
              description: 'Lemari tanam kayu oak',
              imageUrl: 'https://cdn.example.com/1.webp',
              category: 'bedroom',
              completionYear: 2025,
              isCover: true,
              sortOrder: 0,
              createdAt: '2026-11-30T08:00:00.000Z',
            },
          ],
          reviews: [],
          averageRating: null,
          reviewCount: 0,
        },
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).toContain('data-slot="bottom-navigation"')
    expect(html).toContain('Beranda')
    expect(html).toContain('Pesanan')
    expect(html).toContain('Profil')
    expect(html).not.toContain('Cari Desainer')
    expect(html).toContain('Bio Studio')
    expect(html).toContain('Kota')
    expect(html).toContain('Harga Mulai')
    expect(html).toContain('Karya / Portofolio')
    expect(html).toContain('Foto Cover')
    expect(html).toContain('Ulasan Klien')
    expect(html).toContain('Belum ada ulasan')
    expect(html).toContain('Lihat Profil Publik')
    expect(html).toContain('Keluar')
  })

  it('renders ClientProfileView with Favorit shortcut, theme switcher, sign out, and Client nav', () => {
    const html = renderProfileWithRouter(
      createElement(ClientProfileView, {
        data: {
          role: 'client',
          user: clientUser,
          favoritesCount: 3,
        },
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).toContain('data-slot="bottom-navigation"')
    expect(html).toContain('Cari')
    expect(html).toContain('/explore?tab=favorites')
    expect(html).toContain('Favorit')
    expect(html).toContain('Tema Tampilan')
    expect(html).toContain('Keluar')
  })

  it('renders ProfileSkeleton and ProfileErrorBoundary cleanly without errors', () => {
    const skeletonHtml = renderProfileWithRouter(createElement(ProfileSkeleton))
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderProfileWithRouter(
      createElement(ProfileErrorBoundary, {
        error: new Error('Profile load failed'),
        reset: () => {},
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Coba Lagi')
  })

  it('declares auth guard, pendingComponent, and errorComponent in src/routes/profile.tsx', () => {
    const routeSource = readFileSync(
      join(process.cwd(), 'src/routes/profile.tsx'),
      'utf8',
    )
    expect(routeSource).toContain('requireAuthBeforeLoad')
    expect(routeSource).toContain('pendingComponent: ProfileSkeleton')
    expect(routeSource).toContain('errorComponent: ProfileErrorBoundary')
  })
})

describe('Task 5: Public Designer Profile & Landing Link', () => {
  const clientViewer = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  const designerViewer = {
    id: 'des-user-1',
    name: 'Arunika Studio',
    email: 'arunika@example.com',
    image: null,
    role: 'designer' as const,
  }

  const publicPayload = {
    profile: {
      id: 'des-prof-1',
      userId: 'des-user-1',
      name: 'Arunika Studio',
      avatarUrl: null,
      bio: 'Spesialis ruang keluarga bergaya Japandi.',
      city: 'Bandung',
      startingPrice: 2_500_000,
      styles: ['Japandi', 'Warm Minimalist'],
      roomTypes: ['bedroom' as const, 'living_room' as const],
      lastSeenAt: new Date().toISOString(),
    },
    portfolioItems: [
      {
        id: 'port-1',
        designerId: 'des-prof-1',
        title: 'Kamar Tidur Utama Dago',
        description: 'Material oak dengan pencahayaan lembut.',
        imageUrl: 'https://cdn.example.com/1.webp',
        category: 'bedroom' as const,
        completionYear: 2025,
        isCover: true,
        sortOrder: 0,
        createdAt: '2026-11-30T08:00:00.000Z',
        isFavorited: false,
      },
      {
        id: 'port-2',
        designerId: 'des-prof-1',
        title: 'Ruang Keluarga Lembang',
        description: null,
        imageUrl: 'https://cdn.example.com/2.webp',
        category: 'living_room' as const,
        completionYear: 2024,
        isCover: false,
        sortOrder: 1,
        createdAt: '2026-11-29T08:00:00.000Z',
        isFavorited: true,
      },
    ],
    reviews: [],
    averageRating: null,
    reviewCount: 0,
  }

  it('renders PublicDesignerProfileView inside max-w-7xl without BottomNavigation, showing Client Favorit toggles and Ajukan Desain CTA', () => {
    const html = renderProfileWithRouter(
      createElement(PublicDesignerProfileView, {
        designerId: 'des-prof-1',
        viewer: clientViewer,
        data: publicPayload,
      }),
    )

    expect(html).toContain('max-w-7xl')
    expect(html).not.toContain('data-slot="bottom-navigation"')
    expect(html).toContain('Arunika Studio')
    expect(html).toContain('Bandung')
    expect(html).toContain('Mulai dari Rp 2.500.000')
    expect(html).toContain('Simpan Favorit')
    expect(html).toContain('Tersimpan')
    expect(html).toContain('/apply/des-prof-1')
    expect(html).toContain('Ajukan Desain')
    expect(html).toContain('Belum ada ulasan')
  })

  it('hides Client Favorit & Ajukan Desain for Designer viewers and links own profile to /profile', () => {
    const html = renderProfileWithRouter(
      createElement(PublicDesignerProfileView, {
        designerId: 'des-prof-1',
        viewer: designerViewer,
        data: publicPayload,
      }),
    )

    expect(html).not.toContain('Simpan Favorit')
    expect(html).not.toContain('/apply/des-prof-1')
    expect(html).toContain('Edit di Profil Saya')
    expect(html).toContain('/profile')
  })

  it('renders clean Not Found state when designer profile is null', () => {
    const html = renderProfileWithRouter(
      createElement(PublicDesignerProfileView, {
        designerId: 'missing-id',
        viewer: null,
        data: null,
      }),
    )

    expect(html).toContain('max-w-7xl')
    expect(html).toContain('Profil desainer tidak ditemukan')
    expect(html).not.toContain('data-slot="bottom-navigation"')
  })

  it('declares resilient boundaries in /designers/$designerId route and links from Landing DesignersSection', () => {
    const routeSource = readFileSync(
      join(process.cwd(), 'src/routes/designers.$designerId.tsx'),
      'utf8',
    )
    expect(routeSource).toContain('redirectIfUnonboardedBeforeLoad')
    expect(routeSource).toContain('pendingComponent')
    expect(routeSource).toContain('errorComponent')
    expect(routeSource).toContain('getPublicDesignerProfileFn')

    const landingDesignersSource = readFileSync(
      join(process.cwd(), 'src/components/landing/designers-section.tsx'),
      'utf8',
    )
    expect(landingDesignersSource).toContain('/designers/$designerId')
    expect(landingDesignersSource).toContain('Lihat Profil')
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  it('throws readable Indonesian errors instead of raw Zod JSON for negative price and pre-1980 completionYear', () => {
    let priceErrMessage = ''
    try {
      normalizeDesignerProfileInput({
        bio: null,
        city: null,
        startingPrice: -100,
        styles: [],
        roomTypes: [],
      })
    } catch (err) {
      priceErrMessage = err instanceof Error ? err.message : ''
    }

    expect(priceErrMessage).toContain('Harga mulai')
    expect(priceErrMessage).not.toContain('Too small')
    expect(priceErrMessage).not.toContain('[')

    const oldYear = portfolioWorkCreateSchema.safeParse({
      title: 'Arsip Lama',
      imageUrl: 'https://cdn.example.com/1.webp',
      category: 'bedroom',
      completionYear: 1979,
    })
    expect(oldYear.success).toBe(false)
    if (!oldYear.success) {
      expect(oldYear.error.issues[0]?.message).toBe(
        'Tahun pengerjaan minimal 1980.',
      )
    }
  })

  it('guards Dark-Mode select readability, concurrent cover mutations, and presence errors', () => {
    const dialogSource = readFileSync(
      join(process.cwd(), 'src/components/profile/portfolio-work-dialog.tsx'),
      'utf8',
    )
    expect(dialogSource).toContain('SelectTrigger')

    const selectUiSource = readFileSync(
      join(process.cwd(), 'src/components/ui/select.tsx'),
      'utf8',
    )
    expect(selectUiSource).toContain('bg-popover text-popover-foreground')

    const designerViewSource = readFileSync(
      join(process.cwd(), 'src/components/profile/designer-profile-view.tsx'),
      'utf8',
    )
    expect(designerViewSource).toContain('busyPortfolioId !== null')
    expect(designerViewSource).toContain('presenceError')

    const profileServiceSource = readFileSync(
      join(process.cwd(), 'src/server/services/profile.ts'),
      'utf8',
    )
    expect(profileServiceSource).toContain(".for('update')")
  })
})

describe('Client Profile Edit Schema & Service Logic', () => {
  const clientSessionUser = {
    id: 'cli-1',
    name: 'Dina Larasati',
    email: 'dina@example.com',
    image: 'https://lh3.googleusercontent.com/a/original-avatar',
    role: 'client' as const,
  }

  it('normalizes client name and image URL while rejecting blank/short/long names and unsafe URLs', () => {
    expect(
      normalizeClientProfileInput({
        name: '  Dina   Larasati  ',
        image: '   ',
      }),
    ).toEqual({
      name: 'Dina   Larasati',
      image: null,
    })

    expect(
      normalizeClientProfileInput({
        name: 'Dina Larasati',
        image: 'https://cdn.ruangdesain.id/avatars/cli-1/foto.webp',
      }),
    ).toEqual({
      name: 'Dina Larasati',
      image: 'https://cdn.ruangdesain.id/avatars/cli-1/foto.webp',
    })

    expect(() =>
      normalizeClientProfileInput({
        name: '   ',
        image: null,
      }),
    ).toThrow('Nama lengkap minimal 2 karakter.')

    expect(() =>
      normalizeClientProfileInput({
        name: 'A',
        image: null,
      }),
    ).toThrow('Nama lengkap minimal 2 karakter.')

    expect(() =>
      normalizeClientProfileInput({
        name: 'A'.repeat(81),
        image: null,
      }),
    ).toThrow('Nama lengkap maksimal 80 karakter.')

    expect(() =>
      normalizeClientProfileInput({
        name: 'Dina',
        image: 'javascript:alert(1)',
      }),
    ).toThrow('URL HTTP atau HTTPS')

    expect(() =>
      normalizeClientProfileInput({
        name: 'Dina',
        image: 'data:image/png;base64,AAAA',
      }),
    ).toThrow('URL HTTP atau HTTPS')
  })

  it('rejects non-client roles inside updateClientProfileLogic without saving', async () => {
    let called = false
    await expect(
      updateClientProfileLogic(
        {
          id: 'des-1',
          name: 'Studio',
          email: 'studio@example.com',
          image: null,
          role: 'designer',
        },
        { name: 'Nama Baru', image: null },
        {
          saveClientIdentity: async () => {
            called = true
            return clientSessionUser
          },
        },
      ),
    ).rejects.toThrow(ProfileError)
    expect(called).toBe(false)

    await expect(
      updateClientProfileLogic(
        {
          id: 'usr-null',
          name: 'User',
          email: 'user@example.com',
          image: null,
          role: null,
        },
        { name: 'Nama Baru', image: null },
        {
          saveClientIdentity: async () => {
            called = true
            return clientSessionUser
          },
        },
      ),
    ).rejects.toThrow('Hanya akun client')
    expect(called).toBe(false)
  })

  it('persists trimmed client name and updated or cleared avatar URL via updateClientProfileLogic', async () => {
    const fixedNow = new Date('2026-12-08T03:00:00.000Z')
    const savedCalls: Array<{
      userId: string
      name: string
      image: string | null
      now: Date
    }> = []

    const updatedWithNewAvatar = await updateClientProfileLogic(
      clientSessionUser,
      {
        name: '  Dina Pratama ',
        image: 'https://cdn.ruangdesain.id/avatars/cli-1/baru.webp',
      },
      {
        now: () => fixedNow,
        saveClientIdentity: async (userId, input, now) => {
          savedCalls.push({
            userId,
            name: input.name,
            image: input.image,
            now,
          })
          return {
            ...clientSessionUser,
            name: input.name,
            image: input.image,
          }
        },
      },
    )

    expect(updatedWithNewAvatar).toEqual({
      ...clientSessionUser,
      name: 'Dina Pratama',
      image: 'https://cdn.ruangdesain.id/avatars/cli-1/baru.webp',
    })

    const removedAvatar = await updateClientProfileLogic(
      clientSessionUser,
      {
        name: 'Dina Pratama',
        image: null,
      },
      {
        now: () => fixedNow,
        saveClientIdentity: async (userId, input, now) => {
          savedCalls.push({
            userId,
            name: input.name,
            image: input.image,
            now,
          })
          return {
            ...clientSessionUser,
            name: input.name,
            image: input.image,
          }
        },
      },
    )

    expect(removedAvatar.image).toBeNull()
    expect(savedCalls).toEqual([
      {
        userId: 'cli-1',
        name: 'Dina Pratama',
        image: 'https://cdn.ruangdesain.id/avatars/cli-1/baru.webp',
        now: fixedNow,
      },
      {
        userId: 'cli-1',
        name: 'Dina Pratama',
        image: null,
        now: fixedNow,
      },
    ])
  })

  it('renders Ubah Profil trigger in ClientProfileView and maintains clean client bundle isolation', () => {
    const html = renderProfileWithRouter(
      createElement(ClientProfileView, {
        data: {
          role: 'client',
          user: clientSessionUser,
          favoritesCount: 2,
        },
      }),
    )

    expect(html).toContain(clientSessionUser.name)
    expect(html).toContain(clientSessionUser.email)
    expect(html).toContain('Client')
    expect(html).toContain('Ubah Profil')

    const clientViewSource = readFileSync(
      join(process.cwd(), 'src/components/profile/client-profile-view.tsx'),
      'utf8',
    )
    expect(clientViewSource).toContain('updateClientProfileFn')
    expect(clientViewSource).toContain('uploadProfileAvatar')
    expect(clientViewSource).toContain('normalizeClientProfileInput')
    expect(clientViewSource).toContain('refetch')
    expect(clientViewSource).toContain('maxWidth="focused"')
    expect(clientViewSource).not.toContain('@/server/db')
    expect(clientViewSource).not.toContain('@/server/services')
    expect(clientViewSource).not.toContain('asChild')
    expect(clientViewSource).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it('Final Review Fix (Important 1): preserves saved clientUser across isEditing=false transitions and syncs only on real loader user changes', () => {
    const initialLoaderUser = {
      id: 'cli-1',
      name: 'Dina Lama',
      email: 'dina@example.com',
      image: 'https://lh3.googleusercontent.com/a/old',
      role: 'client' as const,
    }

    // Closing edit mode or stale loader reference with identical fields must NOT overwrite saved local state
    expect(
      shouldSyncClientUserFromLoader(
        initialLoaderUser,
        { ...initialLoaderUser },
        false,
      ),
    ).toBe(false)

    // Real loader change while not editing MUST sync
    expect(
      shouldSyncClientUserFromLoader(
        initialLoaderUser,
        { ...initialLoaderUser, name: 'Dina Baru' },
        false,
      ),
    ).toBe(true)

    expect(
      shouldSyncClientUserFromLoader(
        initialLoaderUser,
        { ...initialLoaderUser, image: null },
        false,
      ),
    ).toBe(true)

    // Loader update while editing MUST wait / not clobber active draft
    expect(
      shouldSyncClientUserFromLoader(
        initialLoaderUser,
        { ...initialLoaderUser, name: 'Dina Dari Tab Lain' },
        true,
      ),
    ).toBe(false)

    const clientViewSource = readFileSync(
      join(process.cwd(), 'src/components/profile/client-profile-view.tsx'),
      'utf8',
    )
    expect(clientViewSource).not.toContain('[data.user, isEditing]')
    expect(clientViewSource).toContain('shouldSyncClientUserFromLoader')
  })
})
