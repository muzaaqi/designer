import { describe, expect, it } from 'bun:test'
import {
  approveOrderDesignInputSchema,
  computeOrderDeadline,
  extractDeliveryFileName,
  orderDeliveryItemSchema,
  orderReviewItemSchema,
  requestOrderRevisionInputSchema,
  resolveNextVersionMeta,
  resolveRevisionQuotaState,
  startOrderWorkInputSchema,
  submitDeliveryVersionInputSchema,
  submitOrderReviewInputSchema,
  validateOrderScopedDeliveryKey,
} from '@/lib/schema/deliveries'
import {
  uploadDeliveryFinalFile,
  uploadDeliveryPreviewImage,
} from '@/lib/media/delivery-upload'
import { orderDetailDataSchema } from '@/lib/schema/orders'

describe('Task 1: Isomorphic Delivery & Review Contracts, R2 Key Guards & Upload Pipeline', () => {
  it('validates input schemas for start work, version upload, revision note, approval, and review', () => {
    expect(
      startOrderWorkInputSchema.safeParse({ orderId: 'ord-1' }).success,
    ).toBe(true)
    expect(startOrderWorkInputSchema.safeParse({ orderId: '   ' }).success).toBe(
      false,
    )

    expect(
      submitDeliveryVersionInputSchema.safeParse({
        orderId: 'ord-1',
        previewKeys: ['orders/ord-1/delivery_preview/des-1/uuid-render.webp'],
        finalFileKeys: ['orders/ord-1/delivery_final/des-1/uuid-paket.zip'],
        designerNotes: '  Revisi tata letak meja kerja.  ',
        markAsFinal: true,
      }),
    ).toMatchObject({
      success: true,
      data: {
        orderId: 'ord-1',
        designerNotes: 'Revisi tata letak meja kerja.',
        markAsFinal: true,
      },
    })

    expect(
      submitDeliveryVersionInputSchema.safeParse({
        orderId: 'ord-1',
        previewKeys: [],
        finalFileKeys: ['orders/ord-1/delivery_final/des-1/uuid-paket.zip'],
      }).success,
    ).toBe(false)

    expect(
      submitDeliveryVersionInputSchema.safeParse({
        orderId: 'ord-1',
        previewKeys: ['orders/ord-1/delivery_preview/des-1/uuid-render.webp'],
        finalFileKeys: [],
      }).success,
    ).toBe(false)

    expect(
      requestOrderRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        revisionNote: 'Pendek',
      }).success,
    ).toBe(true)
    expect(
      requestOrderRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        revisionNote: 'Hai',
      }).success,
    ).toBe(false)
    expect(
      requestOrderRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        revisionNote: 'x'.repeat(2001),
      }).success,
    ).toBe(false)

    expect(
      approveOrderDesignInputSchema.safeParse({
        orderId: 'ord-1',
        deliveryId: 'del-2',
      }).success,
    ).toBe(true)

    expect(
      submitOrderReviewInputSchema.safeParse({
        orderId: 'ord-1',
        rating: 5,
        comment: 'Sangat rapi dan sesuai brief ruangan.',
      }).success,
    ).toBe(true)
    expect(
      submitOrderReviewInputSchema.safeParse({
        orderId: 'ord-1',
        rating: 6,
      }).success,
    ).toBe(false)
    expect(
      submitOrderReviewInputSchema.safeParse({
        orderId: 'ord-1',
        rating: 4.5,
      }).success,
    ).toBe(false)
  })

  it('enforces order-scoped R2 delivery object key security and MIME extensions', () => {
    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_preview',
        objectKey: 'orders/ord-1/delivery_preview/des-1/abc12345-render-1.webp',
      }),
    ).toEqual({ valid: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_preview',
        objectKey: 'orders/ord-1/delivery_preview/des-1/abc12345-render-1.jpg',
      }),
    ).toMatchObject({ valid: false, isSecurityViolation: false })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-1/delivery_final/des-1/abc12345-denah.pdf',
      }),
    ).toEqual({ valid: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-1/delivery_final/des-1/abc12345-paket.zip',
      }),
    ).toEqual({ valid: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-2/delivery_final/des-1/abc12345-paket.zip',
      }),
    ).toMatchObject({ valid: false, isSecurityViolation: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-1/delivery_final/des-2/abc12345-paket.zip',
      }),
    ).toMatchObject({ valid: false, isSecurityViolation: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-1/delivery_final/des-1/../secret.zip',
      }),
    ).toMatchObject({ valid: false, isSecurityViolation: true })

    expect(
      validateOrderScopedDeliveryKey({
        orderId: 'ord-1',
        designerId: 'des-1',
        subPurpose: 'delivery_final',
        objectKey: 'orders/ord-1/delivery_final/des-1/abc12345-payload.exe',
      }),
    ).toMatchObject({ valid: false, isSecurityViolation: false })
  })

  it('extracts filenames, computes exact deadlines, revision quotas, and monotonic version labels', () => {
    expect(
      extractDeliveryFileName(
        'orders/ord-1/delivery_final/des-1/123e4567-e89b-12d3-a456-426614174000-denah-final.pdf',
      ),
    ).toBe('denah-final.pdf')
    expect(
      extractDeliveryFileName('orders/ord-1/delivery_final/des-1/123e4567-paket.zip'),
    ).toBe('paket.zip')

    const start = new Date('2026-11-30T10:00:00.000Z')
    expect(computeOrderDeadline(start, 7).toISOString()).toBe(
      '2026-12-07T10:00:00.000Z',
    )

    expect(
      resolveRevisionQuotaState({ revisionsUsed: 1, maxRevisions: null }),
    ).toMatchObject({
      revisionsUsed: 1,
      maxRevisions: null,
      remaining: null,
      isExhausted: false,
    })

    expect(
      resolveRevisionQuotaState({ revisionsUsed: 1, maxRevisions: 3 }),
    ).toMatchObject({
      revisionsUsed: 1,
      maxRevisions: 3,
      remaining: 2,
      isExhausted: false,
    })

    expect(
      resolveRevisionQuotaState({ revisionsUsed: 2, maxRevisions: 2 }),
    ).toMatchObject({
      revisionsUsed: 2,
      maxRevisions: 2,
      remaining: 0,
      isExhausted: true,
    })

    expect(resolveNextVersionMeta([])).toEqual({
      versionNumber: 1,
      versionLabel: 'v1',
    })
    expect(resolveNextVersionMeta([{ versionNumber: 1 }])).toEqual({
      versionNumber: 2,
      versionLabel: 'v2',
    })
    expect(
      resolveNextVersionMeta([{ versionNumber: 1 }, { versionNumber: 2 }], true),
    ).toEqual({
      versionNumber: 3,
      versionLabel: 'Final',
    })
  })

  it('extends orderDetailDataSchema cleanly with optional deliveries and review fields', () => {
    const sampleDelivery = orderDeliveryItemSchema.parse({
      id: 'del-1',
      orderId: 'ord-1',
      versionNumber: 1,
      versionLabel: 'v1',
      previewKeys: ['orders/ord-1/delivery_preview/des-1/uuid-view.webp'],
      signedPreviewUrls: ['https://signed.example.com/view.webp'],
      finalFileKeys: ['orders/ord-1/delivery_final/des-1/uuid-final.zip'],
      signedFinalUrls: [],
      designerNotes: 'Render konsep awal',
      isFinalApproved: false,
      createdAt: '2026-11-30T10:00:00.000Z',
    })

    const sampleReview = orderReviewItemSchema.parse({
      id: 'rev-1',
      orderId: 'ord-1',
      clientId: 'cli-1',
      designerId: 'des-1',
      rating: 5,
      comment: 'Sangat memuaskan.',
      createdAt: '2026-12-02T10:00:00.000Z',
    })

    const detail = orderDetailDataSchema.parse({
      role: 'client',
      effectiveStatus: 'completed',
      appliedExpiresAt: '2026-12-01T10:00:00.000Z',
      unreadCount: 0,
      order: {
        id: 'ord-1',
        briefId: 'brf-1',
        clientId: 'cli-1',
        clientName: 'Dina',
        clientAvatarUrl: null,
        designerId: 'des-1',
        designerProfileId: 'prof-1',
        designerName: 'Arunika Studio',
        designerAvatarUrl: null,
        designerLastSeenAt: null,
        status: 'completed',
        declineReason: null,
        activeOfferId: 'off-1',
        workStartedAt: '2026-11-30T10:00:00.000Z',
        deadlineAt: '2026-12-07T10:00:00.000Z',
        completedAt: '2026-12-02T09:00:00.000Z',
        revisionsUsed: 0,
        createdAt: '2026-11-29T10:00:00.000Z',
        updatedAt: '2026-12-02T09:00:00.000Z',
      },
      brief: {
        id: 'brf-1',
        roomCategory: 'living_room',
        lengthM: 5,
        widthM: 4,
        ceilingHeightM: 3,
        floorAreaM2: 20,
        roomPhotoKeys: [],
        signedPhotoUrls: [],
        sketchKey: null,
        signedSketchUrl: null,
        stylePreference: 'Japandi',
        budgetMin: 3000000,
        budgetMax: 6000000,
        constraintsNotes: 'Butuh pencahayaan hangat.',
        inspirationUrls: [],
        createdAt: '2026-11-29T10:00:00.000Z',
      },
      offers: [],
      activeOffer: null,
      messagesPreview: [],
      deliveries: [sampleDelivery],
      review: sampleReview,
    })

    expect(detail.deliveries).toHaveLength(1)
    expect(detail.review?.rating).toBe(5)
  })

  it('compresses delivery_preview to WebP while uploading delivery_final untouched', async () => {
    const requestedPurposes: string[] = []
    const uploadedMimes: string[] = []
    let compressCalls = 0

    const previewFile = new File(['raw-jpg-bytes'], 'render-ruang.jpg', {
      type: 'image/jpeg',
    })
    const previewResult = await uploadDeliveryPreviewImage({
      orderId: 'ord-1',
      file: previewFile,
      deps: {
        compressToWebp: async () => {
          compressCalls += 1
          const blob = new Blob(['webp-bytes'], { type: 'image/webp' })
          return {
            blob,
            file: new File([blob], 'render-ruang.webp', {
              type: 'image/webp',
            }),
            mimeType: 'image/webp',
            width: 1920,
            height: 1080,
          }
        },
        requestUploadUrl: async (input) => {
          requestedPurposes.push(input.purpose)
          return {
            uploadUrl: 'https://r2.example.com/put-preview',
            objectKey: 'orders/ord-1/delivery_preview/des-1/uuid-render-ruang.webp',
          }
        },
        putBlobToR2: async ({ mimeType }) => {
          uploadedMimes.push(mimeType)
        },
      },
    })

    expect(compressCalls).toBe(1)
    expect(requestedPurposes).toEqual(['delivery_preview'])
    expect(uploadedMimes).toEqual(['image/webp'])
    expect(previewResult.objectKey).toBe(
      'orders/ord-1/delivery_preview/des-1/uuid-render-ruang.webp',
    )

    const pdfFile = new File(['%PDF-1.7-raw'], 'denah-hd.pdf', {
      type: 'application/pdf',
    })
    const finalResult = await uploadDeliveryFinalFile({
      orderId: 'ord-1',
      file: pdfFile,
      deps: {
        requestUploadUrl: async (input) => {
          requestedPurposes.push(input.purpose)
          return {
            uploadUrl: 'https://r2.example.com/put-final',
            objectKey: 'orders/ord-1/delivery_final/des-1/uuid-denah-hd.pdf',
          }
        },
        putBlobToR2: async ({ blob, mimeType }) => {
          expect(blob).toBe(pdfFile)
          uploadedMimes.push(mimeType)
        },
      },
    })

    expect(compressCalls).toBe(1)
    expect(requestedPurposes).toEqual(['delivery_preview', 'delivery_final'])
    expect(uploadedMimes).toEqual(['image/webp', 'application/pdf'])
    expect(finalResult.objectKey).toBe(
      'orders/ord-1/delivery_final/des-1/uuid-denah-hd.pdf',
    )

    const badFile = new File(['bad'], 'script.svg', { type: 'image/svg+xml' })
    await expect(
      uploadDeliveryFinalFile({ orderId: 'ord-1', file: badFile }),
    ).rejects.toThrow()
  })
})
