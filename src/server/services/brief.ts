import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  briefs,
  designerProfiles,
  favorites,
  orders,
  portfolioItems,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import { roomCategorySchema } from '@/lib/schema/domain.ts'
import {
  MIN_BRIEF_ROOM_PHOTOS,
  briefBuilderInitSchema,
  briefSubmissionResultSchema,
  briefSubmissionSchema,
  briefTargetDesignerSchema,
  calculateFloorAreaM2,
  isOwnedBriefObjectKey,
} from '@/lib/schema/brief.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import type { RoomCategory } from '@/lib/schema/domain.ts'
import type {
  BriefBuilderInitData,
  BriefFavoriteOption,
  BriefSubmissionInput,
  BriefSubmissionResult,
  BriefTargetDesigner,
} from '@/lib/schema/brief.ts'

export type BriefErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'SERVICE_UNAVAILABLE'

/** Domain error raised by Spatial Brief initialization, R2 ownership checks, and application creation. */
export class BriefError extends Error {
  readonly code: BriefErrorCode
  readonly statusCode: number

  constructor(code: BriefErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'BriefError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface BriefCreatePayload {
  clientId: string
  designerUserId: string
  roomCategory: RoomCategory
  lengthM: string
  widthM: string
  ceilingHeightM: string
  floorAreaM2: string
  roomPhotos: string[]
  sketchUrl: string | null
  stylePreference: string
  budgetMin: number | null
  budgetMax: number | null
  constraintsNotes: string | null
  inspirationUrls: string[]
}

export interface BriefBuilderInitDeps {
  isDbConfigured?: () => boolean
  findTargetDesigner?: (
    designerProfileId: string,
  ) => Promise<BriefTargetDesigner | null>
  findClientFavorites?: (
    clientUserId: string,
  ) => Promise<BriefFavoriteOption[]>
}

export interface SubmitBriefDeps {
  isDbConfigured?: () => boolean
  findTargetDesigner?: (
    designerProfileId: string,
  ) => Promise<BriefTargetDesigner | null>
  createBriefAndOrder?: (
    payload: BriefCreatePayload,
  ) => Promise<{ briefId: string; orderId: string }>
}

function defaultIsDbConfigured(): boolean {
  return isDatabaseConfigured(getServerEnv().DATABASE_URL)
}

function parseRoomTypes(raw: readonly string[]): RoomCategory[] {
  const result: RoomCategory[] = []
  for (const entry of raw) {
    const parsed = roomCategorySchema.safeParse(entry)
    if (parsed.success) {
      result.push(parsed.data)
    }
  }
  return result
}

async function findTargetDesignerFromDb(
  designerProfileId: string,
): Promise<BriefTargetDesigner | null> {
  const rows = await db
    .select({
      id: designerProfiles.id,
      userId: designerProfiles.userId,
      name: user.name,
      avatarUrl: user.image,
      city: designerProfiles.city,
      styles: designerProfiles.styles,
      roomTypes: designerProfiles.roomTypes,
      lastSeenAt: designerProfiles.lastSeenAt,
    })
    .from(designerProfiles)
    .innerJoin(user, eq(designerProfiles.userId, user.id))
    .where(
      and(
        eq(designerProfiles.id, designerProfileId),
        eq(user.role, 'designer'),
      ),
    )
    .limit(1)

  if (rows.length === 0) {
    return null
  }

  const row = rows[0]
  return briefTargetDesignerSchema.parse({
    id: row.id,
    userId: row.userId,
    name: row.name,
    avatarUrl: row.avatarUrl,
    city: row.city,
    styles: row.styles,
    roomTypes: parseRoomTypes(row.roomTypes),
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
  })
}

async function findClientFavoritesFromDb(
  clientUserId: string,
): Promise<BriefFavoriteOption[]> {
  const rows = await db
    .select({
      id: portfolioItems.id,
      title: portfolioItems.title,
      imageUrl: portfolioItems.imageUrl,
      category: portfolioItems.category,
      designerName: user.name,
    })
    .from(favorites)
    .innerJoin(
      portfolioItems,
      eq(favorites.portfolioItemId, portfolioItems.id),
    )
    .innerJoin(
      designerProfiles,
      eq(portfolioItems.designerId, designerProfiles.id),
    )
    .innerJoin(user, eq(designerProfiles.userId, user.id))
    .where(eq(favorites.userId, clientUserId))
    .orderBy(desc(favorites.createdAt))

  return rows
}

async function createBriefAndOrderInDb(
  payload: BriefCreatePayload,
): Promise<{ briefId: string; orderId: string }> {
  return db.transaction(async (tx) => {
    const insertedBriefs = await tx
      .insert(briefs)
      .values({
        clientId: payload.clientId,
        roomCategory: payload.roomCategory,
        lengthM: payload.lengthM,
        widthM: payload.widthM,
        ceilingHeightM: payload.ceilingHeightM,
        floorAreaM2: payload.floorAreaM2,
        roomPhotos: payload.roomPhotos,
        sketchUrl: payload.sketchUrl,
        stylePreference: payload.stylePreference,
        budgetMin: payload.budgetMin,
        budgetMax: payload.budgetMax,
        constraintsNotes: payload.constraintsNotes,
        inspirationUrls: payload.inspirationUrls,
      })
      .returning({ id: briefs.id })

    const createdBrief = insertedBriefs.at(0)
    if (!createdBrief) {
      throw new Error('Gagal menyimpan data brief ruangan.')
    }

    const insertedOrders = await tx
      .insert(orders)
      .values({
        briefId: createdBrief.id,
        clientId: payload.clientId,
        designerId: payload.designerUserId,
        status: 'applied',
      })
      .returning({ id: orders.id })

    const createdOrder = insertedOrders.at(0)
    if (!createdOrder) {
      throw new Error('Gagal menginisialisasi pesanan baru.')
    }

    return {
      briefId: createdBrief.id,
      orderId: createdOrder.id,
    }
  })
}

function assertClientCaller(clientUser: SessionUser | null): SessionUser {
  if (!clientUser) {
    throw new BriefError(
      'UNAUTHORIZED',
      'Masuk terlebih dahulu untuk mengisi brief ruangan.',
      401,
    )
  }
  if (clientUser.role !== 'client') {
    throw new BriefError(
      'FORBIDDEN',
      'Hanya akun Client yang dapat mengirim brief ke desainer.',
      403,
    )
  }
  return clientUser
}

/** Loads target designer metadata (without price) and Client's saved Favorite inspirations. */
export async function getBriefBuilderInitLogic(
  clientUser: SessionUser | null,
  designerProfileId: string,
  deps?: BriefBuilderInitDeps,
): Promise<BriefBuilderInitData> {
  const verifiedClient = assertClientCaller(clientUser)
  const trimmedId = designerProfileId.trim()
  if (!trimmedId) {
    throw new BriefError('VALIDATION_ERROR', 'ID desainer tidak valid.', 400)
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    return briefBuilderInitSchema.parse({
      designer: null,
      savedFavorites: [],
    })
  }

  const findDesigner = deps?.findTargetDesigner ?? findTargetDesignerFromDb
  const findFavorites = deps?.findClientFavorites ?? findClientFavoritesFromDb

  const [rawDesigner, savedFavorites] = await Promise.all([
    findDesigner(trimmedId),
    findFavorites(verifiedClient.id),
  ])

  const designer = rawDesigner
    ? briefTargetDesignerSchema.parse(rawDesigner)
    : null

  return briefBuilderInitSchema.parse({
    designer,
    savedFavorites,
  })
}

/** Validates 3-step Spatial Brief payload, R2 ownership, and persists `briefs` + `orders` (`applied`) atomically. */
export async function submitBriefApplicationLogic(
  clientUser: SessionUser | null,
  rawInput: BriefSubmissionInput,
  deps?: SubmitBriefDeps,
): Promise<BriefSubmissionResult> {
  const verifiedClient = assertClientCaller(clientUser)

  const parsed = briefSubmissionSchema.safeParse(rawInput)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new BriefError(
      'VALIDATION_ERROR',
      firstIssue || 'Data brief ruangan belum lengkap atau tidak valid.',
      400,
    )
  }

  const data = parsed.data
  const uniquePhotos = Array.from(new Set(data.roomPhotoKeys))
  for (const key of uniquePhotos) {
    if (!isOwnedBriefObjectKey(key, verifiedClient.id, 'photo')) {
      throw new BriefError(
        'FORBIDDEN',
        'Foto ruang harus berasal dari unggahan akunmu yang valid.',
        403,
      )
    }
  }
  if (uniquePhotos.length < MIN_BRIEF_ROOM_PHOTOS) {
    throw new BriefError(
      'VALIDATION_ERROR',
      `Minimal ${MIN_BRIEF_ROOM_PHOTOS} foto kondisi ruang yang berbeda wajib diunggah.`,
      400,
    )
  }

  const sketchKey = data.sketchKey ?? null
  if (sketchKey && !isOwnedBriefObjectKey(sketchKey, verifiedClient.id, 'sketch')) {
    throw new BriefError(
      'FORBIDDEN',
      'Lampiran sketsa atau denah harus berasal dari unggahan akunmu yang valid.',
      403,
    )
  }

  const checkDb = deps?.isDbConfigured ?? defaultIsDbConfigured
  if (!checkDb()) {
    throw new BriefError(
      'SERVICE_UNAVAILABLE',
      'Database belum dikonfigurasi di server.',
      503,
    )
  }

  const findDesigner = deps?.findTargetDesigner ?? findTargetDesignerFromDb
  const designer = await findDesigner(data.designerId)
  if (!designer) {
    throw new BriefError(
      'NOT_FOUND',
      'Profil desainer tujuan tidak ditemukan.',
      404,
    )
  }

  if (designer.userId === verifiedClient.id) {
    throw new BriefError(
      'FORBIDDEN',
      'Kamu tidak dapat mengirim brief ke profilmu sendiri.',
      403,
    )
  }

  const floorAreaM2 = calculateFloorAreaM2(data.lengthM, data.widthM)
  if (floorAreaM2 === null) {
    throw new BriefError(
      'VALIDATION_ERROR',
      'Dimensi panjang dan lebar ruangan harus lebih besar dari nol.',
      400,
    )
  }

  const createBriefAndOrder =
    deps?.createBriefAndOrder ?? createBriefAndOrderInDb

  const created = await createBriefAndOrder({
    clientId: verifiedClient.id,
    designerUserId: designer.userId,
    roomCategory: data.roomCategory,
    lengthM: data.lengthM.toFixed(2),
    widthM: data.widthM.toFixed(2),
    ceilingHeightM: data.ceilingHeightM.toFixed(2),
    floorAreaM2: floorAreaM2.toFixed(2),
    roomPhotos: uniquePhotos,
    sketchUrl: sketchKey,
    stylePreference: data.stylePreference,
    budgetMin: data.budgetMin ?? null,
    budgetMax: data.budgetMax ?? null,
    constraintsNotes: data.constraintsNotes ?? null,
    inspirationUrls: Array.from(new Set(data.inspirationUrls)),
  })

  return briefSubmissionResultSchema.parse({
    briefId: created.briefId,
    orderId: created.orderId,
    status: 'applied',
  })
}

export async function getBriefBuilderInit(
  headers: Headers,
  input: { designerId: string },
): Promise<BriefBuilderInitData> {
  const clientUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })
  return getBriefBuilderInitLogic(clientUser, input.designerId)
}

export async function submitBriefApplication(
  headers: Headers,
  input: BriefSubmissionInput,
): Promise<BriefSubmissionResult> {
  const clientUser = await requireAuthenticatedUser(headers, {
    allowedRoles: ['client'],
  })
  return submitBriefApplicationLogic(clientUser, input)
}
