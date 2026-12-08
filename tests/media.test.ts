import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'bun:test'
import {
  MAX_IMAGE_UPLOAD_BYTES,
  buildScopedR2ObjectKey,
  isSafeObjectKey,
  requestUploadUrlInputSchema,
} from '@/lib/schema/media'
import { uploadProfileAvatar } from '@/lib/media/avatar-upload'
import {
  computeScaledDimensions,
  replaceFileExtensionWithWebp,
} from '@/lib/media/image-compress'
import { isR2Configured } from '@/server/services/r2'
import {
  MediaServiceError,
  getPrivateAssetUrlLogic,
  requestUploadUrlLogic,
} from '@/server/services/media'

describe('Task 1: R2 Media Schemas, WebP Helpers & Authorized URL Services', () => {
  const designerUser = {
    id: 'des-1',
    name: 'Arunika Studio',
    email: 'arunika@example.com',
    image: null,
    role: 'designer' as const,
  }

  const clientUser = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  const outsiderUser = {
    id: 'usr-other',
    name: 'Orang Luar',
    email: 'outsider@example.com',
    image: null,
    role: 'client' as const,
  }

  it('builds scoped R2 object keys, validates safe object keys, and rejects SVG/executable MIMEs', () => {
    const key = buildScopedR2ObjectKey({
      purpose: 'portfolio',
      userId: 'des-1',
      fileName: '../Ruang Tamu (2025).JPG',
      mimeType: 'image/webp',
      uuid: 'uuid-1',
    })
    expect(key).toBe('portfolio/des-1/uuid-1-ruang-tamu-2025.webp')

    expect(isSafeObjectKey(key)).toBe(true)
    expect(isSafeObjectKey('../secret/file.webp')).toBe(false)
    expect(isSafeObjectKey('/portfolio/des-1/file.webp')).toBe(false)
    expect(isSafeObjectKey('portfolio/des-1//file.webp')).toBe(false)
    expect(isSafeObjectKey('portfolio/des-1\\file.webp')).toBe(false)

    expect(
      requestUploadUrlInputSchema.safeParse({
        purpose: 'portfolio',
        fileName: 'kamar.webp',
        mimeType: 'image/webp',
        sizeBytes: 245_000,
      }).success,
    ).toBe(true)

    expect(
      requestUploadUrlInputSchema.safeParse({
        purpose: 'portfolio',
        fileName: 'vector.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 4_000,
      }).success,
    ).toBe(false)

    expect(
      requestUploadUrlInputSchema.safeParse({
        purpose: 'chat_file',
        fileName: 'malware.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 12_000,
        orderId: 'ord-1',
      }).success,
    ).toBe(false)
  })

  it('scales image dimensions preserving aspect ratio without upscaling and replaces extensions with webp', () => {
    expect(computeScaledDimensions(3200, 1600, 1600)).toEqual({
      width: 1600,
      height: 800,
    })
    expect(computeScaledDimensions(1200, 2400, 1600)).toEqual({
      width: 800,
      height: 1600,
    })
    expect(computeScaledDimensions(800, 600, 1600)).toEqual({
      width: 800,
      height: 600,
    })
    expect(replaceFileExtensionWithWebp('room-photo.JPG')).toBe(
      'room-photo.webp',
    )
  })

  it('enforces role and R2 config checks inside requestUploadUrlLogic', async () => {
    const allowedPortfolio = await requestUploadUrlLogic(
      designerUser,
      {
        purpose: 'portfolio',
        fileName: 'living-room.webp',
        mimeType: 'image/webp',
        sizeBytes: 180_000,
      },
      {
        isConfigured: () => true,
        createUuid: () => '1111',
        signPutUrl: async ({ key }) => ({
          uploadUrl: `https://r2.example.com/put/${key}`,
          objectKey: key,
          publicUrl: `https://cdn.example.com/${key}`,
        }),
      },
    )

    expect(allowedPortfolio.objectKey).toBe(
      'portfolio/des-1/1111-living-room.webp',
    )
    expect(allowedPortfolio.publicUrl).toBe(
      'https://cdn.example.com/portfolio/des-1/1111-living-room.webp',
    )

    await expect(
      requestUploadUrlLogic(
        clientUser,
        {
          purpose: 'portfolio',
          fileName: 'living-room.webp',
          mimeType: 'image/webp',
          sizeBytes: 180_000,
        },
        {
          isConfigured: () => true,
          signPutUrl: async () => ({
            uploadUrl: 'https://r2.example.com',
            objectKey: 'x',
          }),
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    await expect(
      requestUploadUrlLogic(
        outsiderUser,
        {
          purpose: 'chat_file',
          fileName: 'denah.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 500_000,
          orderId: 'ord-1',
        },
        {
          isConfigured: () => true,
          findOrderById: async () => ({
            id: 'ord-1',
            clientId: 'cli-1',
            designerId: 'des-1',
            status: 'consultation',
            briefRoomPhotos: [],
            briefSketchUrl: null,
          }),
          signPutUrl: async () => ({
            uploadUrl: 'https://r2.example.com',
            objectKey: 'x',
          }),
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    await expect(
      requestUploadUrlLogic(
        designerUser,
        {
          purpose: 'portfolio',
          fileName: 'living-room.webp',
          mimeType: 'image/webp',
          sizeBytes: 180_000,
        },
        {
          isConfigured: () => false,
          signPutUrl: async () => ({
            uploadUrl: 'https://r2.example.com',
            objectKey: 'x',
          }),
        },
      ),
    ).rejects.toThrow(MediaServiceError)
  })

  it('enforces strict membership and completed-order delivery lock in getPrivateAssetUrlLogic', async () => {
    const orderInDelivered = {
      id: 'ord-1',
      clientId: 'cli-1',
      designerId: 'des-1',
      status: 'delivered' as const,
      briefRoomPhotos: ['briefs/cli-1/foto-ruang.webp'],
      briefSketchUrl: null,
    }

    const briefReadByDesigner = await getPrivateAssetUrlLogic(
      designerUser,
      {
        objectKey: 'briefs/cli-1/foto-ruang.webp',
        orderId: 'ord-1',
      },
      {
        isConfigured: () => true,
        findOrderById: async () => orderInDelivered,
        signGetUrl: async (key) => `https://signed.example.com/${key}`,
      },
    )
    expect(briefReadByDesigner.url).toBe(
      'https://signed.example.com/briefs/cli-1/foto-ruang.webp',
    )

    // Outsider denied
    await expect(
      getPrivateAssetUrlLogic(
        outsiderUser,
        {
          objectKey: 'orders/ord-1/chat_file/cli-1/doc.pdf',
          orderId: 'ord-1',
        },
        {
          isConfigured: () => true,
          findOrderById: async () => orderInDelivered,
          signGetUrl: async (key) => `https://signed.example.com/${key}`,
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    // Client blocked from final deliverable before completed (FR-18)
    await expect(
      getPrivateAssetUrlLogic(
        clientUser,
        {
          objectKey: 'orders/ord-1/delivery_final/des-1/final.zip',
          orderId: 'ord-1',
        },
        {
          isConfigured: () => true,
          findOrderById: async () => orderInDelivered,
          signGetUrl: async (key) => `https://signed.example.com/${key}`,
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    // Designer owner can access own uploaded delivery_final during delivered
    const designerFinalRead = await getPrivateAssetUrlLogic(
      designerUser,
      {
        objectKey: 'orders/ord-1/delivery_final/des-1/final.zip',
        orderId: 'ord-1',
      },
      {
        isConfigured: () => true,
        findOrderById: async () => orderInDelivered,
        signGetUrl: async (key) => `https://signed.example.com/${key}`,
      },
    )
    expect(designerFinalRead.url).toContain('final.zip')

    // Client unlocked once order reaches completed
    const clientFinalUnlocked = await getPrivateAssetUrlLogic(
      clientUser,
      {
        objectKey: 'orders/ord-1/delivery_final/des-1/final.zip',
        orderId: 'ord-1',
      },
      {
        isConfigured: () => true,
        findOrderById: async () => ({
          ...orderInDelivered,
          status: 'completed',
        }),
        signGetUrl: async (key) => `https://signed.example.com/${key}`,
      },
    )
    expect(clientFinalUnlocked.url).toContain('final.zip')
  })

  it('validates R2 env configuration flags and optional R2_PUBLIC_URL protocol', () => {
    expect(
      isR2Configured({
        R2_ACCOUNT_ID: 'acc-1',
        R2_ACCESS_KEY_ID: 'key-1',
        R2_SECRET_ACCESS_KEY: 'sec-1',
        R2_PUBLIC_URL: '',
      }),
    ).toBe(true)

    expect(
      isR2Configured(
        {
          R2_ACCOUNT_ID: 'acc-1',
          R2_ACCESS_KEY_ID: 'key-1',
          R2_SECRET_ACCESS_KEY: 'sec-1',
          R2_PUBLIC_URL: '',
        },
        { requirePublicUrl: true },
      ),
    ).toBe(false)

    expect(
      isR2Configured(
        {
          R2_ACCOUNT_ID: 'acc-1',
          R2_ACCESS_KEY_ID: 'key-1',
          R2_SECRET_ACCESS_KEY: 'sec-1',
          R2_PUBLIC_URL: 'https://cdn.ruangdesain.id',
        },
        { requirePublicUrl: true },
      ),
    ).toBe(true)
  })

  it('isolates server-only modules from media functions and browser compression helper', async () => {
    const fnSource = readFileSync(
      join(process.cwd(), 'src/server/functions/media.ts'),
      'utf8',
    )
    expect(fnSource).not.toContain('@aws-sdk')
    expect(fnSource).not.toContain('@/server/env')
    expect(fnSource).not.toContain('@/server/db')

    const helperSource = readFileSync(
      join(process.cwd(), 'src/lib/media/image-compress.ts'),
      'utf8',
    )
    expect(helperSource).not.toContain('@/server/')
    expect(helperSource).not.toContain('@aws-sdk')

    const fnModule = await import('@/server/functions/media')
    expect(Object.keys(fnModule).sort()).toEqual([
      'getPrivateAssetUrlFn',
      'requestUploadUrlFn',
    ])
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Dina',
    email: 'dina@example.com',
    image: null,
    role: 'client' as const,
  }

  it('strips publicUrl from private upload responses even when signPutUrl provides one', async () => {
    const privateBriefUpload = await requestUploadUrlLogic(
      clientUser,
      {
        purpose: 'brief_photo',
        fileName: 'kamar.webp',
        mimeType: 'image/webp',
        sizeBytes: 120_000,
      },
      {
        isConfigured: () => true,
        createUuid: () => 'uuid-priv',
        signPutUrl: async ({ key }) => ({
          uploadUrl: `https://r2.example.com/put/${key}`,
          objectKey: key,
          publicUrl: `https://cdn.example.com/${key}`,
        }),
      },
    )

    expect(privateBriefUpload.objectKey).toBe(
      'briefs/cli-1/uuid-priv-kamar.webp',
    )
    expect(privateBriefUpload.publicUrl).toBeUndefined()
  })

  it('supports avatar R2 key generation, role permissions, R2_PUBLIC_URL check, and uploadProfileAvatar WebP helper', async () => {
    const key = buildScopedR2ObjectKey({
      purpose: 'avatar',
      userId: 'usr-1',
      fileName: 'Foto Saya.PNG',
      mimeType: 'image/webp',
      uuid: 'u-1',
    })
    expect(key).toBe('avatars/usr-1/u-1-foto-saya.webp')

    const designerUser = {
      id: 'des-1',
      name: 'Arunika Studio',
      email: 'arunika@example.com',
      image: null,
      role: 'designer' as const,
    }

    const clientAvatarUpload = await requestUploadUrlLogic(
      clientUser,
      {
        purpose: 'avatar',
        fileName: 'avatar.webp',
        mimeType: 'image/webp',
        sizeBytes: 50_000,
      },
      {
        isConfigured: () => true,
        createUuid: () => 'u-cli',
        signPutUrl: async ({ key: objKey }) => ({
          uploadUrl: `https://r2.example.com/put/${objKey}`,
          objectKey: objKey,
          publicUrl: `https://cdn.example.com/${objKey}`,
        }),
      },
    )
    expect(clientAvatarUpload.objectKey).toBe('avatars/cli-1/u-cli-avatar.webp')
    expect(clientAvatarUpload.publicUrl).toBe(
      'https://cdn.example.com/avatars/cli-1/u-cli-avatar.webp',
    )

    const designerAvatarUpload = await requestUploadUrlLogic(
      designerUser,
      {
        purpose: 'avatar',
        fileName: 'avatar.webp',
        mimeType: 'image/webp',
        sizeBytes: 50_000,
      },
      {
        isConfigured: () => true,
        createUuid: () => 'u-des',
        signPutUrl: async ({ key: objKey }) => ({
          uploadUrl: `https://r2.example.com/put/${objKey}`,
          objectKey: objKey,
          publicUrl: `https://cdn.example.com/${objKey}`,
        }),
      },
    )
    expect(designerAvatarUpload.objectKey).toBe(
      'avatars/des-1/u-des-avatar.webp',
    )

    await expect(
      requestUploadUrlLogic(
        clientUser,
        {
          purpose: 'avatar',
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 50_000,
        },
        {
          isConfigured: () => true,
          signPutUrl: async ({ key: objKey }) => ({
            uploadUrl: `https://r2.example.com/put/${objKey}`,
            objectKey: objKey,
            publicUrl: `https://cdn.example.com/${objKey}`,
          }),
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    await expect(
      requestUploadUrlLogic(
        clientUser,
        {
          purpose: 'avatar',
          fileName: 'avatar.webp',
          mimeType: 'image/webp',
          sizeBytes: 50_000,
        },
        {
          isConfigured: (requirePublic) => !requirePublic,
          signPutUrl: async ({ key: objKey }) => ({
            uploadUrl: `https://r2.example.com/put/${objKey}`,
            objectKey: objKey,
          }),
        },
      ),
    ).rejects.toThrow(MediaServiceError)

    await expect(
      uploadProfileAvatar({
        file: new File(['pdf'], 'doc.pdf', { type: 'application/pdf' }),
      }),
    ).rejects.toThrow('Format foto profil')

    await expect(
      uploadProfileAvatar({
        file: new File(['img'], 'big.png', { type: 'image/png' }),
        deps: {
          compressToWebp: async () => ({
            file: new File(['x'], 'big.webp', { type: 'image/webp' }),
            blob: new Blob([new Uint8Array(MAX_IMAGE_UPLOAD_BYTES + 1)], {
              type: 'image/webp',
            }),
            width: 512,
            height: 512,
            mimeType: 'image/webp',
          }),
        },
      }),
    ).rejects.toThrow('melebihi 10 MB')

    await expect(
      uploadProfileAvatar({
        file: new File(['img'], 'ok.png', { type: 'image/png' }),
        deps: {
          compressToWebp: async () => ({
            file: new File(['webp'], 'ok.webp', { type: 'image/webp' }),
            blob: new Blob(['webp'], { type: 'image/webp' }),
            width: 512,
            height: 512,
            mimeType: 'image/webp',
          }),
          requestUploadUrl: async () => ({
            uploadUrl: 'https://r2.example.com/put/avatars/cli-1/ok.webp',
            objectKey: 'avatars/cli-1/ok.webp',
          }),
          putBlobToR2: async () => {},
        },
      }),
    ).rejects.toThrow('R2_PUBLIC_URL')

    const uploadedUrls: string[] = []
    const requestedPurposes: string[] = []
    const okResult = await uploadProfileAvatar({
      file: new File(['img'], 'ok.png', { type: 'image/png' }),
      deps: {
        compressToWebp: async () => ({
          file: new File(['webp'], 'ok.webp', { type: 'image/webp' }),
          blob: new Blob(['webp'], { type: 'image/webp' }),
          width: 512,
          height: 512,
          mimeType: 'image/webp',
        }),
        requestUploadUrl: async (input) => {
          requestedPurposes.push(input.purpose)
          return {
            uploadUrl: 'https://r2.example.com/put/avatars/cli-1/ok.webp',
            objectKey: 'avatars/cli-1/ok.webp',
            publicUrl: 'https://cdn.example.com/avatars/cli-1/ok.webp',
          }
        },
        putBlobToR2: async ({ uploadUrl }) => {
          uploadedUrls.push(uploadUrl)
        },
      },
    })
    expect(requestedPurposes).toEqual(['avatar'])
    expect(uploadedUrls).toEqual([
      'https://r2.example.com/put/avatars/cli-1/ok.webp',
    ])
    expect(okResult).toEqual({
      publicUrl: 'https://cdn.example.com/avatars/cli-1/ok.webp',
      objectKey: 'avatars/cli-1/ok.webp',
      mimeType: 'image/webp',
      sizeBytes: 4,
    })
  })
})
