import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

