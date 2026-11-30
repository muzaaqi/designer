import { describe, expect, test } from 'bun:test'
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
