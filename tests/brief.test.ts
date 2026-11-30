import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { RouterContextProvider } from '@tanstack/react-router'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { SessionUser } from '@/lib/schema/auth'
import { buildScopedR2ObjectKey } from '@/lib/schema/media'
import {
  MAX_BRIEF_INSPIRATIONS,
  MAX_BRIEF_ROOM_PHOTOS,
  MIN_BRIEF_ROOM_PHOTOS,
  briefSubmissionSchema,
  calculateFloorAreaM2,
  formatFloorAreaLabel,
  formatMetersLabel,
  isOwnedBriefObjectKey,
  validateBriefStep,
} from '@/lib/schema/brief'
import type { BriefFormValues } from '@/lib/schema/brief'

function makeValidFormValues(
  overrides: Partial<BriefFormValues> = {},
): BriefFormValues {
  return {
    roomCategory: 'bedroom',
    lengthM: 3.5,
    widthM: 4.2,
    ceilingHeightM: 3.0,
    roomPhotoKeys: [
      'briefs/cli-1/uuid-1-foto-kamar-1.webp',
      'briefs/cli-1/uuid-2-foto-kamar-2.webp',
    ],
    sketchKey: null,
    stylePreference: 'Japandi',
    budgetMin: null,
    budgetMax: null,
    constraintsNotes: null,
    inspirationUrls: [],
    ...overrides,
  }
}

describe('Task 1: Isomorphic Brief Schemas, 3-Step Validators & Spatial Calculators', () => {
  test('exposes brief media constants and calculates floor area accurately', () => {
    expect(MIN_BRIEF_ROOM_PHOTOS).toBe(2)
    expect(MAX_BRIEF_ROOM_PHOTOS).toBe(8)
    expect(MAX_BRIEF_INSPIRATIONS).toBe(12)

    expect(calculateFloorAreaM2(3.5, 4.2)).toBe(14.7)
    expect(calculateFloorAreaM2(3.333, 2.5)).toBe(8.33)
    expect(calculateFloorAreaM2(0, 4)).toBeNull()
    expect(calculateFloorAreaM2(-2, 4)).toBeNull()
    expect(calculateFloorAreaM2(Number.NaN, 4)).toBeNull()
    expect(calculateFloorAreaM2(Number.POSITIVE_INFINITY, 4)).toBeNull()

    expect(formatMetersLabel(3.5)).toBe('3.5 m')
    expect(formatMetersLabel(null)).toBe('—')
    expect(formatFloorAreaLabel(14.7)).toBe('14.7 m²')
    expect(formatFloorAreaLabel(null)).toBe('—')
  })

  test('validateBriefStep validates Steps 1, 2, and 3 cleanly with readable Indonesian errors', () => {
    const valid = makeValidFormValues()
    expect(validateBriefStep(1, valid)).toBeNull()
    expect(validateBriefStep(2, valid)).toBeNull()
    expect(validateBriefStep(3, valid)).toBeNull()

    // Step 1 bounds
    expect(
      validateBriefStep(1, makeValidFormValues({ lengthM: 0 })),
    ).toContain('Panjang')
    expect(
      validateBriefStep(1, makeValidFormValues({ widthM: 150 })),
    ).toContain('Lebar')
    expect(
      validateBriefStep(1, makeValidFormValues({ ceilingHeightM: 1.0 })),
    ).toContain('plafon')

    // Step 2 photo count bounds
    expect(
      validateBriefStep(
        2,
        makeValidFormValues({ roomPhotoKeys: ['briefs/cli-1/a.webp'] }),
      ),
    ).toContain('Minimal 2')
    expect(
      validateBriefStep(
        2,
        makeValidFormValues({
          roomPhotoKeys: Array.from(
            { length: 9 },
            (_, idx) => `briefs/cli-1/${idx}.webp`,
          ),
        }),
      ),
    ).toContain('Maksimal 8')

    // Step 3 style & inverted budget bounds
    expect(
      validateBriefStep(3, makeValidFormValues({ stylePreference: '   ' })),
    ).toContain('Gaya desain')
    expect(
      validateBriefStep(
        3,
        makeValidFormValues({
          budgetMin: 5_000_000,
          budgetMax: 2_000_000,
        }),
      ),
    ).toContain('maksimal')
  })

  test('briefSubmissionSchema enforces complete payload invariants and accepts nullable optional fields', () => {
    const ok = briefSubmissionSchema.safeParse({
      designerId: 'des-profile-1',
      ...makeValidFormValues({
        sketchKey: 'briefs/cli-1/uuid-3-denah.pdf',
        budgetMin: 2_000_000,
        budgetMax: 5_000_000,
        constraintsNotes: 'Jendela menghadap barat',
        inspirationUrls: ['https://cdn.example.com/work-1.webp'],
      }),
    })
    expect(ok.success).toBe(true)

    const badProtocol = briefSubmissionSchema.safeParse({
      designerId: 'des-profile-1',
      ...makeValidFormValues({
        inspirationUrls: ['javascript:alert(1)'],
      }),
    })
    expect(badProtocol.success).toBe(false)

    const negativeBudget = briefSubmissionSchema.safeParse({
      designerId: 'des-profile-1',
      ...makeValidFormValues({ budgetMin: -500 }),
    })
    expect(negativeBudget.success).toBe(false)
  })

  test('isOwnedBriefObjectKey accepts buildScopedR2ObjectKey outputs and rejects cross-user or traversal keys', () => {
    const validPhotoKey = buildScopedR2ObjectKey({
      purpose: 'brief_photo',
      userId: 'cli-1',
      fileName: 'kamar.webp',
      mimeType: 'image/webp',
      uuid: '11111111-1111-1111-1111-111111111111',
    })
    const validSketchKey = buildScopedR2ObjectKey({
      purpose: 'brief_sketch',
      userId: 'cli-1',
      fileName: 'denah.pdf',
      mimeType: 'application/pdf',
      uuid: '22222222-2222-2222-2222-222222222222',
    })

    expect(isOwnedBriefObjectKey(validPhotoKey, 'cli-1', 'photo')).toBe(true)
    expect(isOwnedBriefObjectKey(validSketchKey, 'cli-1', 'sketch')).toBe(true)
    expect(isOwnedBriefObjectKey(validSketchKey, 'cli-1', 'photo')).toBe(false)
    expect(isOwnedBriefObjectKey(validPhotoKey, 'cli-other', 'photo')).toBe(
      false,
    )
    expect(
      isOwnedBriefObjectKey('briefs/cli-1/../secret.webp', 'cli-1', 'photo'),
    ).toBe(false)
    expect(
      isOwnedBriefObjectKey('briefs/cli-1/%2esecret.webp', 'cli-1', 'photo'),
    ).toBe(false)
    expect(
      isOwnedBriefObjectKey('portfolio/cli-1/work.webp', 'cli-1', 'photo'),
    ).toBe(false)
  })
})

describe('Task 2: Brief Service, Ownership & Transaction Invariants', () => {
  const clientUser: SessionUser = {
    id: 'cli-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client',
  }

  const designerUser: SessionUser = {
    id: 'des-user-1',
    name: 'Nadia Kusuma Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer',
  }

  const targetDesigner = {
    id: 'des-profile-1',
    userId: 'des-user-1',
    name: 'Nadia Kusuma Studio',
    avatarUrl: null,
    city: 'Bandung',
    styles: ['Japandi'],
    roomTypes: ['bedroom' as const],
    lastSeenAt: null,
  }

  test('getBriefBuilderInitLogic enforces client-only auth, loads favorites, and omits startingPrice', async () => {
    const { BriefError, getBriefBuilderInitLogic } = await import(
      '@/server/services/brief'
    )

    await expect(
      getBriefBuilderInitLogic(null, 'des-profile-1'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })

    try {
      await getBriefBuilderInitLogic(designerUser, 'des-profile-1')
      expect.unreachable('Designer should not access brief builder')
    } catch (err) {
      expect(err).toBeInstanceOf(BriefError)
      expect((err as InstanceType<typeof BriefError>).code).toBe('FORBIDDEN')
    }

    const result = await getBriefBuilderInitLogic(clientUser, 'des-profile-1', {
      isDbConfigured: () => true,
      findTargetDesigner: async () => ({
        ...targetDesigner,
        ...({ startingPrice: 3_500_000 } as Record<string, unknown>),
      }),
      findClientFavorites: async () => [
        {
          id: 'fav-1',
          title: 'Kamar Kayu Hangat',
          imageUrl: 'https://cdn.example.com/fav-1.webp',
          category: 'bedroom',
          designerName: 'Nadia Kusuma Studio',
        },
      ],
    })

    expect(result.designer?.id).toBe('des-profile-1')
    expect('startingPrice' in (result.designer ?? {})).toBe(false)
    expect(result.savedFavorites).toHaveLength(1)

    const missing = await getBriefBuilderInitLogic(clientUser, 'unknown-des', {
      isDbConfigured: () => true,
      findTargetDesigner: async () => null,
      findClientFavorites: async () => [],
    })
    expect(missing.designer).toBeNull()
  })

  test('submitBriefApplicationLogic blocks designer/self-apply, nonexistent designer, and unowned R2 keys', async () => {
    const { submitBriefApplicationLogic } = await import(
      '@/server/services/brief'
    )

    const validPayload = {
      designerId: 'des-profile-1',
      ...makeValidFormValues(),
    }

    let createdCount = 0
    const mockCreate = async () => {
      createdCount += 1
      return { briefId: 'brief-1', orderId: 'order-1' }
    }

    await expect(
      submitBriefApplicationLogic(designerUser, validPayload, {
        isDbConfigured: () => true,
        findTargetDesigner: async () => targetDesigner,
        createBriefAndOrder: mockCreate,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(
      submitBriefApplicationLogic(
        { ...clientUser, id: 'des-user-1' },
        validPayload,
        {
          isDbConfigured: () => true,
          findTargetDesigner: async () => targetDesigner,
          createBriefAndOrder: mockCreate,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(
      submitBriefApplicationLogic(clientUser, validPayload, {
        isDbConfigured: () => true,
        findTargetDesigner: async () => null,
        createBriefAndOrder: mockCreate,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await expect(
      submitBriefApplicationLogic(
        clientUser,
        {
          ...validPayload,
          roomPhotoKeys: [
            'briefs/other-client/uuid-1.webp',
            'briefs/cli-1/uuid-2.webp',
          ],
        },
        {
          isDbConfigured: () => true,
          findTargetDesigner: async () => targetDesigner,
          createBriefAndOrder: mockCreate,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(
      submitBriefApplicationLogic(
        clientUser,
        {
          ...validPayload,
          sketchKey: 'briefs/other-client/denah.pdf',
        },
        {
          isDbConfigured: () => true,
          findTargetDesigner: async () => targetDesigner,
          createBriefAndOrder: mockCreate,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    expect(createdCount).toBe(0)
  })

  test('submitBriefApplicationLogic computes server floor area, deduplicates inspirations, and creates applied order', async () => {
    const { submitBriefApplicationLogic } = await import(
      '@/server/services/brief'
    )

    let capturedPayload: Record<string, unknown> | undefined
    const result = await submitBriefApplicationLogic(
      clientUser,
      {
        designerId: 'des-profile-1',
        ...makeValidFormValues({
          lengthM: 3.5,
          widthM: 4.2,
          ceilingHeightM: 3.1,
          sketchKey: 'briefs/cli-1/uuid-3-denah.pdf',
          budgetMin: 2_000_000,
          budgetMax: 5_000_000,
          constraintsNotes: 'Kolom beton di sudut kiri',
          inspirationUrls: [
            'https://cdn.example.com/1.webp',
            'https://cdn.example.com/1.webp',
            'https://cdn.example.com/2.webp',
          ],
        }),
      },
      {
        isDbConfigured: () => true,
        findTargetDesigner: async () => targetDesigner,
        createBriefAndOrder: async (payload) => {
          capturedPayload = payload as unknown as Record<string, unknown>
          return { briefId: 'brief-99', orderId: 'order-99' }
        },
      },
    )

    expect(result).toEqual({
      briefId: 'brief-99',
      orderId: 'order-99',
      status: 'applied',
    })
    if (!capturedPayload) {
      expect.unreachable('Expected createBriefAndOrder to be invoked')
    }
    const recorded = capturedPayload
    expect(recorded['designerUserId']).toBe('des-user-1')
    expect(recorded['lengthM']).toBe('3.50')
    expect(recorded['widthM']).toBe('4.20')
    expect(recorded['ceilingHeightM']).toBe('3.10')
    expect(recorded['floorAreaM2']).toBe('14.70')
    expect(recorded['inspirationUrls']).toEqual([
      'https://cdn.example.com/1.webp',
      'https://cdn.example.com/2.webp',
    ])
  })

  test('isolates server-only modules from src/server/functions/brief.ts', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/brief.ts'),
      'utf8',
    )
    const staticImports =
      fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('drizzle-orm')
    }

    const briefFns = await import('@/server/functions/brief')
    expect(Object.keys(briefFns).sort()).toEqual([
      'getBriefBuilderInitFn',
      'submitBriefApplicationFn',
    ])
  })
})

function renderBriefWithRouter(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router: getRouter(),
      children: createElement(TooltipProvider, {
        children: node,
      }),
    }),
  )
}

describe('Task 3: Spatial Brief Builder UI, Form Steps & Resilience Boundaries', () => {
  const clientUser: SessionUser = {
    id: 'cli-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client',
  }

  const targetDesigner = {
    id: 'des-profile-1',
    userId: 'des-user-1',
    name: 'Nadia Kusuma Studio',
    avatarUrl: null,
    city: 'Bandung',
    styles: ['Japandi', 'Warm Minimalist'],
    roomTypes: ['bedroom' as const, 'living_room' as const],
    lastSeenAt: null,
  }

  const favoriteOption = {
    id: 'fav-1',
    title: 'Kamar Tidur Kayu Hangat',
    imageUrl: 'https://cdn.example.com/fav-1.webp',
    category: 'bedroom' as const,
    designerName: 'Nadia Kusuma Studio',
  }

  test('renders BriefBuilderView Step 1 inside max-w-4xl without BottomNavigation or designer price, plus clean Not Found state', async () => {
    const { BriefBuilderView } = await import(
      '@/components/brief/brief-builder-view'
    )

    const html = renderBriefWithRouter(
      createElement(BriefBuilderView, {
        designerId: 'des-profile-1',
        viewer: clientUser,
        data: {
          designer: targetDesigner,
          savedFavorites: [favoriteOption],
        },
      }),
    )

    expect(html).toContain('max-w-4xl')
    expect(html).not.toContain('aria-label="Navigasi utama"')
    expect(html).toContain('Nadia Kusuma Studio')
    expect(html).toContain('Bandung')
    expect(html).not.toContain('Mulai dari Rp')
    expect(html).toContain('Ruangan &amp; Ukuran')
    expect(html).toContain('Foto &amp; Sketsa')
    expect(html).toContain('Preferensi &amp; Kirim')
    expect(html).toContain('Kamar Tidur')
    expect(html).toContain('Panjang (m)')
    expect(html).toContain('Lebar (m)')
    expect(html).toContain('Tinggi Plafon (m)')
    expect(html).toContain('Luas Lantai')
    expect(html).toContain('tabular-nums')

    const missingHtml = renderBriefWithRouter(
      createElement(BriefBuilderView, {
        designerId: 'missing-des',
        viewer: clientUser,
        data: {
          designer: null,
          savedFavorites: [],
        },
      }),
    )
    expect(missingHtml).toContain('Desainer tidak ditemukan')
    expect(missingHtml).toContain('/explore')
  })

  test('renders BriefStepMedia without overlaid buttons on uploaded photos', async () => {
    const { BriefStepMedia } = await import(
      '@/components/brief/brief-step-media'
    )

    const html = renderBriefWithRouter(
      createElement(BriefStepMedia, {
        roomPhotoKeys: ['briefs/cli-1/uuid-1.webp', 'briefs/cli-1/uuid-2.webp'],
        sketchKey: 'briefs/cli-1/uuid-3.pdf',
        mediaMeta: {
          'briefs/cli-1/uuid-1.webp': {
            objectKey: 'briefs/cli-1/uuid-1.webp',
            fileName: 'foto-1.webp',
            previewUrl: 'https://cdn.example.com/foto-1.webp',
            isImage: true,
          },
          'briefs/cli-1/uuid-2.webp': {
            objectKey: 'briefs/cli-1/uuid-2.webp',
            fileName: 'foto-2.webp',
            previewUrl: 'https://cdn.example.com/foto-2.webp',
            isImage: true,
          },
          'briefs/cli-1/uuid-3.pdf': {
            objectKey: 'briefs/cli-1/uuid-3.pdf',
            fileName: 'denah-lantai.pdf',
            previewUrl: null,
            isImage: false,
          },
        },
        isUploadingPhotos: false,
        isUploadingSketch: false,
        onUploadPhotos: async () => {},
        onRemovePhoto: () => {},
        onUploadSketch: async () => {},
        onRemoveSketch: () => {},
      }),
    )

    expect(html).toContain('minimal 2 foto')
    expect(html).toContain('foto-1.webp')
    expect(html).toContain('denah-lantai.pdf')
    expect(html).toContain('Hapus Foto')
    expect(html).toContain('Hapus Sketsa')

    const aspectBlocks =
      html.match(/<div[^>]*data-slot="aspect-ratio"[^>]*>[\s\S]*?<\/div>/g) ?? []
    expect(aspectBlocks.length).toBe(2)
    for (const block of aspectBlocks) {
      expect(block).not.toContain('<button')
      expect(block).not.toContain('data-slot="badge"')
    }
  })

  test('renders BriefStepPreferences, Saved Favorites picker, and BriefCardPreview without designer pricing', async () => {
    const { BriefStepPreferences } = await import(
      '@/components/brief/brief-step-preferences'
    )
    const { BriefCardPreview } = await import(
      '@/components/brief/brief-card-preview'
    )

    const values = makeValidFormValues({
      budgetMin: 2_000_000,
      budgetMax: 5_000_000,
      constraintsNotes: 'Ada pilar struktural di tengah ruangan',
      inspirationUrls: [favoriteOption.imageUrl],
    })

    const prefsHtml = renderBriefWithRouter(
      createElement(BriefStepPreferences, {
        values,
        savedFavorites: [favoriteOption],
        onChangeStylePreference: () => {},
        onChangeBudgetMin: () => {},
        onChangeBudgetMax: () => {},
        onChangeConstraintsNotes: () => {},
        onToggleInspirationUrl: () => {},
      }),
    )

    expect(prefsHtml).toContain('Gaya Desain')
    expect(prefsHtml).toContain('Rentang Anggaran')
    expect(prefsHtml).toContain('Harga penawaran final')
    expect(prefsHtml).toContain('Kamar Tidur Kayu Hangat')
    expect(prefsHtml).toContain('Dipilih untuk Brief')

    const previewHtml = renderBriefWithRouter(
      createElement(BriefCardPreview, {
        designerName: 'Nadia Kusuma Studio',
        values,
      }),
    )

    expect(previewHtml).toContain('Ringkasan Brief Card')
    expect(previewHtml).toContain('Kamar Tidur')
    expect(previewHtml).toContain('14.7 m²')
    expect(previewHtml).toContain('2 foto ruangan')
    expect(previewHtml).toContain('Japandi')
    expect(previewHtml).toContain('Rp 2.000.000')
    expect(previewHtml).not.toContain('Mulai dari Rp')
  })

  test('renders BriefSkeleton and BriefErrorBoundary inside max-w-4xl cleanly', async () => {
    const { BriefSkeleton } = await import(
      '@/components/brief/brief-skeleton'
    )
    const { BriefErrorBoundary } = await import(
      '@/components/brief/brief-error-boundary'
    )

    const skeletonHtml = renderBriefWithRouter(createElement(BriefSkeleton))
    expect(skeletonHtml).toContain('max-w-4xl')
    expect(skeletonHtml).toContain('data-slot="skeleton"')

    const errorHtml = renderBriefWithRouter(
      createElement(BriefErrorBoundary, {
        error: new Error('Gagal memuat formulir brief'),
      }),
    )
    expect(errorHtml).toContain('max-w-4xl')
    expect(errorHtml).toContain('Coba Lagi')
  })
})

describe('Task 4: /apply/$designerId Route & Navigation', () => {
  test('enforces client role guard, loads init data, and configures skeleton/error boundaries in src/routes/apply.$designerId.tsx', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/routes/apply.$designerId.tsx'),
      'utf8',
    )
    expect(routeSource).toContain("createFileRoute('/apply/$designerId')")
    expect(routeSource).toContain('requireAuthBeforeLoad')
    expect(routeSource).toContain("allowedRoles: ['client']")
    expect(routeSource).toContain('getBriefBuilderInitFn')
    expect(routeSource).toContain('pendingComponent: BriefSkeleton')
    expect(routeSource).toContain('errorComponent: BriefErrorBoundary')
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  test('BriefCardPreview uses theme-safe card surface instead of unreadable light-beige background in Dark Mode', async () => {
    const { BriefCardPreview } = await import(
      '@/components/brief/brief-card-preview'
    )
    const html = renderBriefWithRouter(
      createElement(BriefCardPreview, {
        designerName: 'Nadia Kusuma Studio',
        values: makeValidFormValues(),
      }),
    )

    expect(html).toContain('data-tone="default"')
    expect(html).not.toContain('data-tone="beige"')
  })

  test('BriefStepRoom supports 0.01 decimal step and draft string state for sub-1m dimensions', async () => {
    const { BriefStepRoom } = await import(
      '@/components/brief/brief-step-room'
    )
    const html = renderBriefWithRouter(
      createElement(BriefStepRoom, {
        roomCategory: 'corridor',
        lengthM: 0.85,
        widthM: 3.25,
        ceilingHeightM: 2.8,
        onChangeRoomCategory: () => {},
        onChangeDimension: () => {},
      }),
    )

    expect(html).toContain('step="0.01"')
    expect(html).toContain('inputMode="decimal"')

    const stepRoomSource = readFileSync(
      resolve(process.cwd(), 'src/components/brief/brief-step-room.tsx'),
      'utf8',
    )
    expect(stepRoomSource).toContain('useState')
  })

  test('BriefBuilderView guards Enter-key submission on Steps 1 and 2 before advancing', () => {
    const builderSource = readFileSync(
      resolve(process.cwd(), 'src/components/brief/brief-builder-view.tsx'),
      'utf8',
    )
    expect(builderSource).toMatch(
      /onSubmit=\{[\s\S]*?if\s*\(\s*currentStep\s*<\s*3\s*\)[\s\S]*?handleNextStep\(\)/,
    )
  })

  test('rejects floor areas exceeding numeric(6,2) limit and IDR budgets exceeding PostgreSQL int4 limit', () => {
    const overflowArea = validateBriefStep(
      1,
      makeValidFormValues({ lengthM: 100, widthM: 100 }),
    )
    expect(overflowArea).not.toBeNull()
    expect(overflowArea).toContain('9.999,99')

    expect(
      validateBriefStep(1, makeValidFormValues({ lengthM: 99, widthM: 99 })),
    ).toBeNull()

    const overflowBudget = validateBriefStep(
      3,
      makeValidFormValues({ budgetMax: 2_200_000_000 }),
    )
    expect(overflowBudget).not.toBeNull()
    expect(overflowBudget).toContain('2.147.483.647')

    expect(
      validateBriefStep(3, makeValidFormValues({ budgetMax: 2_000_000_000 })),
    ).toBeNull()
  })
})




