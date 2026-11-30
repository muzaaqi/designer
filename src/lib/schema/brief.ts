import { z } from 'zod'
import { roomCategorySchema } from '@/lib/schema/domain'
import { isSafeObjectKey } from '@/lib/schema/media'

export const MIN_BRIEF_ROOM_PHOTOS = 2
export const MAX_BRIEF_ROOM_PHOTOS = 8
export const MAX_BRIEF_INSPIRATIONS = 12

export const MIN_ROOM_DIMENSION_M = 0.5
export const MAX_ROOM_DIMENSION_M = 100
export const MIN_CEILING_HEIGHT_M = 1.5
export const MAX_CEILING_HEIGHT_M = 20
export const MAX_FLOOR_AREA_M2 = 9999.99
export const MAX_BRIEF_BUDGET_IDR = 2_147_483_647

const BRIEF_PHOTO_EXTENSIONS = new Set(['webp', 'jpg', 'jpeg', 'png', 'avif'])
const BRIEF_SKETCH_EXTENSIONS = new Set([
  ...BRIEF_PHOTO_EXTENSIONS,
  'pdf',
  'zip',
])

const idrFormatter = new Intl.NumberFormat('id-ID')

/** Computes floor area (`m²`) rounded to 2 decimal places, returning `null` for non-positive or non-finite inputs. */
export function calculateFloorAreaM2(
  lengthM: number,
  widthM: number,
): number | null {
  if (
    !Number.isFinite(lengthM) ||
    !Number.isFinite(widthM) ||
    lengthM <= 0 ||
    widthM <= 0
  ) {
    return null
  }
  const area = Number((lengthM * widthM).toFixed(2))
  return Number.isFinite(area) && area > 0 ? area : null
}

/** Formats dimension values in meters cleanly or `'—'` when unset. */
export function formatMetersLabel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return '—'
  }
  return `${Number(value.toFixed(2))} m`
}

/** Formats computed floor area cleanly as `14.7 m²` or `'—'`. */
export function formatFloorAreaLabel(
  areaM2: number | null | undefined,
): string {
  if (areaM2 === null || areaM2 === undefined || !Number.isFinite(areaM2) || areaM2 <= 0) {
    return '—'
  }
  return `${Number(areaM2.toFixed(2))} m²`
}

/** Formats IDR budget value cleanly as `Rp 2.500.000`. */
export function formatBriefCurrency(amount: number): string {
  return `Rp ${idrFormatter.format(amount)}`
}

/** Verifies private R2 object key safety, owner prefix (`briefs/<clientUserId>/<leaf>`), and file extension. */
export function isOwnedBriefObjectKey(
  key: string,
  clientUserId: string,
  kind: 'photo' | 'sketch',
): boolean {
  if (!clientUserId || !isSafeObjectKey(key)) {
    return false
  }
  const segments = key.split('/')
  if (segments.length !== 3 || segments[0] !== 'briefs' || segments[1] !== clientUserId) {
    return false
  }
  const leaf = segments[2]
  if (!leaf || leaf.startsWith('.')) {
    return false
  }
  const dotIdx = leaf.lastIndexOf('.')
  if (dotIdx === -1) {
    return false
  }
  const ext = leaf.slice(dotIdx + 1).toLowerCase()
  return kind === 'photo'
    ? BRIEF_PHOTO_EXTENSIONS.has(ext)
    : BRIEF_SKETCH_EXTENSIONS.has(ext)
}

const briefStep1BaseSchema = z.object({
  roomCategory: roomCategorySchema,
  lengthM: z
    .number('Panjang ruangan harus diisi angka valid.')
    .finite('Panjang ruangan harus berupa angka valid.')
    .min(
      MIN_ROOM_DIMENSION_M,
      `Panjang ruangan minimal ${MIN_ROOM_DIMENSION_M} meter.`,
    )
    .max(
      MAX_ROOM_DIMENSION_M,
      `Panjang ruangan maksimal ${MAX_ROOM_DIMENSION_M} meter.`,
    ),
  widthM: z
    .number('Lebar ruangan harus diisi angka valid.')
    .finite('Lebar ruangan harus berupa angka valid.')
    .min(
      MIN_ROOM_DIMENSION_M,
      `Lebar ruangan minimal ${MIN_ROOM_DIMENSION_M} meter.`,
    )
    .max(
      MAX_ROOM_DIMENSION_M,
      `Lebar ruangan maksimal ${MAX_ROOM_DIMENSION_M} meter.`,
    ),
  ceilingHeightM: z
    .number('Tinggi plafon harus diisi angka valid.')
    .finite('Tinggi plafon harus berupa angka valid.')
    .min(
      MIN_CEILING_HEIGHT_M,
      `Tinggi plafon minimal ${MIN_CEILING_HEIGHT_M} meter.`,
    )
    .max(
      MAX_CEILING_HEIGHT_M,
      `Tinggi plafon maksimal ${MAX_CEILING_HEIGHT_M} meter.`,
    ),
})

function validateFloorAreaBounds(
  data: { lengthM: number; widthM: number },
  ctx: z.RefinementCtx,
): void {
  const area = calculateFloorAreaM2(data.lengthM, data.widthM)
  if (area !== null && area > MAX_FLOOR_AREA_M2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['widthM'],
      message: 'Luas lantai ruangan maksimal 9.999,99 m².',
    })
  }
}

export const briefStep1Schema = briefStep1BaseSchema.superRefine(
  validateFloorAreaBounds,
)
export type BriefStep1Input = z.infer<typeof briefStep1Schema>

export const briefStep2Schema = z.object({
  roomPhotoKeys: z
    .array(z.string().trim().min(1))
    .min(
      MIN_BRIEF_ROOM_PHOTOS,
      `Minimal ${MIN_BRIEF_ROOM_PHOTOS} foto kondisi ruang wajib diunggah.`,
    )
    .max(
      MAX_BRIEF_ROOM_PHOTOS,
      `Maksimal ${MAX_BRIEF_ROOM_PHOTOS} foto ruangan dalam satu brief.`,
    ),
  sketchKey: z.string().trim().min(1).nullable().optional().default(null),
})
export type BriefStep2Input = z.infer<typeof briefStep2Schema>

const optionalBudgetInt = z
  .number('Anggaran harus berupa angka bulat rupiah.')
  .int('Anggaran harus berupa bilangan bulat rupiah.')
  .nonnegative('Anggaran tidak boleh bernilai negatif.')
  .max(
    MAX_BRIEF_BUDGET_IDR,
    'Anggaran maksimal Rp 2.147.483.647.',
  )
  .nullable()
  .optional()
  .default(null)

const briefStep3BaseSchema = z.object({
  stylePreference: z
    .string()
    .trim()
    .min(1, 'Gaya desain pilihan wajib diisi.')
    .max(120, 'Gaya desain maksimal 120 karakter.'),
  budgetMin: optionalBudgetInt,
  budgetMax: optionalBudgetInt,
  constraintsNotes: z
    .string()
    .trim()
    .max(2000, 'Catatan dan kendala maksimal 2.000 karakter.')
    .nullable()
    .optional()
    .default(null)
    .transform((value) => (value && value.length > 0 ? value : null)),
  inspirationUrls: z
    .array(z.url({ protocol: /^https?$/ }))
    .max(
      MAX_BRIEF_INSPIRATIONS,
      `Maksimal ${MAX_BRIEF_INSPIRATIONS} foto inspirasi yang dapat dilampirkan.`,
    )
    .optional()
    .default([]),
})

function validateBudgetBounds(
  data: { budgetMin?: number | null; budgetMax?: number | null },
  ctx: z.RefinementCtx,
): void {
  if (
    data.budgetMin !== null &&
    data.budgetMin !== undefined &&
    data.budgetMax !== null &&
    data.budgetMax !== undefined &&
    data.budgetMax < data.budgetMin
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['budgetMax'],
      message:
        'Batas anggaran maksimal tidak boleh lebih kecil dari batas minimal.',
    })
  }
}

export const briefStep3Schema = briefStep3BaseSchema.superRefine(
  validateBudgetBounds,
)
export type BriefStep3Input = z.infer<typeof briefStep3Schema>

export const briefFormValuesSchema = briefStep1BaseSchema
  .extend(briefStep2Schema.shape)
  .extend(briefStep3BaseSchema.shape)
  .superRefine((data, ctx) => {
    validateFloorAreaBounds(data, ctx)
    validateBudgetBounds(data, ctx)
  })
export type BriefFormValues = z.infer<typeof briefFormValuesSchema>

export const briefSubmissionSchema = z
  .object({
    designerId: z.string().trim().min(1, 'ID desainer wajib diisi.'),
  })
  .extend(briefStep1BaseSchema.shape)
  .extend(briefStep2Schema.shape)
  .extend(briefStep3BaseSchema.shape)
  .superRefine((data, ctx) => {
    validateFloorAreaBounds(data, ctx)
    validateBudgetBounds(data, ctx)
  })
export type BriefSubmissionInput = z.infer<typeof briefSubmissionSchema>

/** Target designer summary shown in Brief Builder header, intentionally omitting `startingPrice` (`FR-09`). */
export const briefTargetDesignerSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  avatarUrl: z.string().nullable(),
  city: z.string().nullable(),
  styles: z.array(z.string()),
  roomTypes: z.array(roomCategorySchema),
  lastSeenAt: z.string().nullable(),
})
export type BriefTargetDesigner = z.infer<typeof briefTargetDesignerSchema>

export const briefFavoriteOptionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  imageUrl: z.url({ protocol: /^https?$/ }),
  category: roomCategorySchema,
  designerName: z.string().min(1),
})
export type BriefFavoriteOption = z.infer<typeof briefFavoriteOptionSchema>

export const briefBuilderInitSchema = z.object({
  designer: briefTargetDesignerSchema.nullable(),
  savedFavorites: z.array(briefFavoriteOptionSchema),
})
export type BriefBuilderInitData = z.infer<typeof briefBuilderInitSchema>

export const briefSubmissionResultSchema = z.object({
  briefId: z.string().min(1),
  orderId: z.string().min(1),
  status: z.literal('applied'),
})
export type BriefSubmissionResult = z.infer<typeof briefSubmissionResultSchema>

/** Validates a single wizard step and returns the first localized error string, or `null` when valid. */
export function validateBriefStep(
  step: 1 | 2 | 3,
  values: BriefFormValues,
): string | null {
  const schema =
    step === 1
      ? briefStep1Schema
      : step === 2
        ? briefStep2Schema
        : briefStep3Schema
  const result = schema.safeParse(values)
  if (result.success) {
    return null
  }
  return (
    result.error.issues[0]?.message ||
    'Lengkapi isian pada langkah ini sebelum melanjutkan.'
  )
}
