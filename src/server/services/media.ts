import { eq } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import { briefs, orders } from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import { requireAuthenticatedUser } from '@/server/services/auth-guard.ts'
import {
  generateR2PresignedGetUrl,
  generateR2PresignedPutUrl,
  isR2Configured,
} from '@/server/services/r2.ts'
import {
  buildScopedR2ObjectKey,
  isSafeObjectKey,
  privateAssetUrlInputSchema,
  requestUploadUrlInputSchema,
  uploadUrlResultSchema,
} from '@/lib/schema/media.ts'
import type { SessionUser } from '@/lib/schema/auth.ts'
import type { OrderStatus } from '@/lib/schema/domain.ts'
import type {
  PrivateAssetUrlInput,
  RequestUploadUrlInput,
  UploadUrlResult,
} from '@/lib/schema/media.ts'

export type MediaServiceErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'R2_NOT_CONFIGURED'

/** Domain error raised by R2 upload/read authorization checks. */
export class MediaServiceError extends Error {
  readonly code: MediaServiceErrorCode
  readonly statusCode: number

  constructor(
    code: MediaServiceErrorCode,
    message: string,
    statusCode: number,
  ) {
    super(message)
    this.name = 'MediaServiceError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface OrderMediaRecord {
  id: string
  clientId: string
  designerId: string
  status: OrderStatus
  briefRoomPhotos: string[]
  briefSketchUrl: string | null
}

export interface UploadUrlDependencies {
  isConfigured: (requirePublicUrl: boolean) => boolean
  findOrderById?: (orderId: string) => Promise<OrderMediaRecord | null>
  createUuid?: () => string
  signPutUrl: (params: {
    key: string
    mimeType: string
  }) => Promise<UploadUrlResult>
}

export interface PrivateAssetUrlDependencies {
  isConfigured: () => boolean
  findOrderById?: (orderId: string) => Promise<OrderMediaRecord | null>
  signGetUrl: (key: string) => Promise<string>
}

async function queryOrderMediaRecord(
  orderId: string,
): Promise<OrderMediaRecord | null> {
  const rows = await db
    .select({
      id: orders.id,
      clientId: orders.clientId,
      designerId: orders.designerId,
      status: orders.status,
      briefRoomPhotos: briefs.roomPhotos,
      briefSketchUrl: briefs.sketchUrl,
    })
    .from(orders)
    .innerJoin(briefs, eq(orders.briefId, briefs.id))
    .where(eq(orders.id, orderId))
    .limit(1)

  return rows.length > 0 ? rows[0] : null
}

/** Validates caller role/order permissions and issues a server-scoped R2 Presigned PUT URL. */
export async function requestUploadUrlLogic(
  user: SessionUser,
  input: RequestUploadUrlInput,
  deps: UploadUrlDependencies,
): Promise<UploadUrlResult> {
  const parsed = requestUploadUrlInputSchema.safeParse(input)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message
    throw new MediaServiceError(
      'BAD_REQUEST',
      firstIssue || 'Metadata unggahan file tidak valid.',
      400,
    )
  }

  const data = parsed.data
  const requirePublicUrl =
    data.purpose === 'portfolio' || data.purpose === 'avatar'

  if (data.purpose === 'portfolio' && user.role !== 'designer') {
    throw new MediaServiceError(
      'FORBIDDEN',
      'Hanya akun desainer yang dapat mengunggah karya portofolio.',
      403,
    )
  }

  if (
    (data.purpose === 'brief_photo' || data.purpose === 'brief_sketch') &&
    user.role !== 'client'
  ) {
    throw new MediaServiceError(
      'FORBIDDEN',
      'Hanya akun client yang dapat mengunggah foto atau denah brief.',
      403,
    )
  }

  if (data.orderId) {
    const order = await deps.findOrderById?.(data.orderId)
    if (!order) {
      throw new MediaServiceError(
        'NOT_FOUND',
        'Pesanan terkait unggahan ini tidak ditemukan.',
        404,
      )
    }

    const isDeliveryPurpose =
      data.purpose === 'delivery_preview' || data.purpose === 'delivery_final'
    if (isDeliveryPurpose && order.designerId !== user.id) {
      throw new MediaServiceError(
        'FORBIDDEN',
        'Hanya desainer pada pesanan ini yang dapat mengunggah hasil desain.',
        403,
      )
    }

    const isParticipant =
      order.clientId === user.id || order.designerId === user.id
    if (!isParticipant) {
      throw new MediaServiceError(
        'FORBIDDEN',
        'Kamu tidak terdaftar dalam pesanan ini.',
        403,
      )
    }
  }

  if (!deps.isConfigured(requirePublicUrl)) {
    throw new MediaServiceError(
      'R2_NOT_CONFIGURED',
      requirePublicUrl
        ? 'Konfigurasi R2 dan R2_PUBLIC_URL belum lengkap di environment server.'
        : 'Konfigurasi penyimpanan R2 belum lengkap di environment server.',
      503,
    )
  }

  const uuid = (deps.createUuid ?? (() => crypto.randomUUID()))()
  const key = buildScopedR2ObjectKey({
    purpose: data.purpose,
    userId: user.id,
    fileName: data.fileName,
    mimeType: data.mimeType,
    orderId: data.orderId,
    uuid,
  })

  const signed = await deps.signPutUrl({
    key,
    mimeType: data.mimeType,
  })

  return uploadUrlResultSchema.parse({
    uploadUrl: signed.uploadUrl,
    objectKey: signed.objectKey,
    publicUrl: requirePublicUrl ? signed.publicUrl : undefined,
  })
}

/** Live server helper issuing a scoped R2 Presigned PUT URL for authenticated users. */
export async function requestUploadUrl(
  headers: Headers,
  input: RequestUploadUrlInput,
): Promise<UploadUrlResult> {
  const user = await requireAuthenticatedUser(headers)
  return requestUploadUrlLogic(user, input, {
    isConfigured: (requirePublicUrl) =>
      isR2Configured(getServerEnv(), { requirePublicUrl }),
    findOrderById: queryOrderMediaRecord,
    signPutUrl: ({ key, mimeType }) =>
      generateR2PresignedPutUrl({ key, mimeType }),
  })
}

/** Verifies private R2 asset ownership/order membership (plus `FR-18` final file lock) before signing GET URL. */
export async function getPrivateAssetUrlLogic(
  user: SessionUser,
  input: PrivateAssetUrlInput,
  deps: PrivateAssetUrlDependencies,
): Promise<{ url: string }> {
  const parsed = privateAssetUrlInputSchema.safeParse(input)
  if (!parsed.success || !isSafeObjectKey(parsed.data.objectKey)) {
    throw new MediaServiceError(
      'BAD_REQUEST',
      'Lokasi file R2 tidak valid.',
      400,
    )
  }

  if (!deps.isConfigured()) {
    throw new MediaServiceError(
      'R2_NOT_CONFIGURED',
      'Konfigurasi penyimpanan R2 belum lengkap di environment server.',
      503,
    )
  }

  const { objectKey, orderId } = parsed.data
  const segments = objectKey.split('/')
  const rootPrefix = segments[0]

  if (rootPrefix === 'briefs' && segments.length >= 3) {
    const ownerId = segments[1]
    if (ownerId === user.id) {
      return { url: await deps.signGetUrl(objectKey) }
    }

    if (orderId) {
      const order = await deps.findOrderById?.(orderId)
      const isParticipant =
        order !== null &&
        order !== undefined &&
        (order.clientId === user.id || order.designerId === user.id)
      const briefContainsKey =
        order !== null &&
        order !== undefined &&
        (order.briefRoomPhotos.includes(objectKey) ||
          order.briefSketchUrl === objectKey)

      if (isParticipant && briefContainsKey) {
        return { url: await deps.signGetUrl(objectKey) }
      }
    }

    throw new MediaServiceError(
      'FORBIDDEN',
      'Kamu tidak memiliki akses ke foto atau sketsa brief ini.',
      403,
    )
  }

  if (rootPrefix === 'orders' && segments.length >= 5) {
    const keyOrderId = segments[1]
    const subPurpose = segments[2]

    if (orderId && orderId !== keyOrderId) {
      throw new MediaServiceError(
        'FORBIDDEN',
        'Aset pesanan tidak cocok dengan pesanan yang diminta.',
        403,
      )
    }

    const order = await deps.findOrderById?.(keyOrderId)
    if (!order) {
      throw new MediaServiceError(
        'NOT_FOUND',
        'Pesanan untuk aset ini tidak ditemukan.',
        404,
      )
    }

    const isParticipant =
      order.clientId === user.id || order.designerId === user.id
    if (!isParticipant) {
      throw new MediaServiceError(
        'FORBIDDEN',
        'Kamu tidak terdaftar sebagai pihak dalam pesanan ini.',
        403,
      )
    }

    if (
      subPurpose === 'delivery_final' &&
      user.id === order.clientId &&
      order.status !== 'completed'
    ) {
      throw new MediaServiceError(
        'FORBIDDEN',
        'File final resolusi penuh hanya terbuka setelah desain disetujui.',
        403,
      )
    }

    return { url: await deps.signGetUrl(objectKey) }
  }

  throw new MediaServiceError(
    'FORBIDDEN',
    'Akses ke aset privat ini ditolak.',
    403,
  )
}

/** Live server helper generating an authorized short-lived Presigned GET URL for private assets. */
export async function getPrivateAssetUrl(
  headers: Headers,
  input: PrivateAssetUrlInput,
): Promise<{ url: string }> {
  const user = await requireAuthenticatedUser(headers)
  return getPrivateAssetUrlLogic(user, input, {
    isConfigured: () => isR2Configured(getServerEnv()),
    findOrderById: queryOrderMediaRecord,
    signGetUrl: (key) => generateR2PresignedGetUrl(key),
  })
}
