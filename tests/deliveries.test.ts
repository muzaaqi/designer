import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider } from '@tanstack/react-router'
import { describe, expect, it } from 'bun:test'
import { getRouter } from '@/router'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  ApproveDesignDialogBody,
  OrderDeliveriesPanel,
  RevisionRequestDialogBody,
  runApproveModalAction,
  runRevisionModalAction,
} from '@/components/orders/order-deliveries-panel'
import { OrderReviewPanel } from '@/components/orders/order-review-panel'
import { OrderDetailView } from '@/components/orders/order-detail-view'
import { getExploreDesignersLogic } from '@/server/services/explore'
import { getPublicDesignerProfileLogic } from '@/server/services/profile'
import {
  approveOrderDesignInputSchema,
  cancelOrDeclineExtraRevisionInputSchema,
  computeOrderDeadline,
  extractDeliveryFileName,
  orderDeliveryItemSchema,
  orderReviewItemSchema,
  proposeExtraRevisionInputSchema,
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
import {
  STANDARD_FREE_REVISIONS,
  computeDesignerLedgerSummary,
  orderDetailDataSchema,
  sendOfferInputSchema,
} from '@/lib/schema/orders'
import type { SessionUser } from '@/lib/schema/auth'
import { getOrderDetailLogic } from '@/server/services/orders'
import {
  approveOrderDesignLogic,
  cancelOrDeclineExtraRevisionLogic,
  proposeExtraRevisionLogic,
  requestOrderRevisionLogic,
  startOrderWorkLogic,
  submitDeliveryVersionLogic,
  submitOrderReviewLogic,
} from '@/server/services/deliveries'
import type {
  DeliveryServiceDeps,
  DeliveryTx,
  LockedOrderForDelivery,
} from '@/server/services/deliveries'
import type { WsServerEvent } from '@/lib/schema/chat'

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

    expect(STANDARD_FREE_REVISIONS).toBe(2)
    const defaultOffer = sendOfferInputSchema.parse({
      orderId: 'ord-1',
      price: 1_500_000,
      durationDays: 7,
      deliverables: ['Denah 2D'],
    })
    expect(defaultOffer.maxRevisions).toBe(2)

    const quotaWithPaid = resolveRevisionQuotaState({
      revisionsUsed: 2,
      maxRevisions: 2,
      paidRevisionsGranted: 1,
    })
    expect(quotaWithPaid).toMatchObject({
      revisionsUsed: 2,
      freeRevisions: 2,
      paidRevisionsGranted: 1,
      maxRevisions: 3,
      remaining: 1,
      isExhausted: false,
    })
    expect(quotaWithPaid.summaryLabel).toContain('2 gratis + 1 berbayar')

    expect(
      proposeExtraRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        price: 150_000,
        notes: 'Penyesuaian pencahayaan dan material plafon',
      }).success,
    ).toBe(true)
    expect(
      proposeExtraRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        price: 0,
      }).success,
    ).toBe(false)
    expect(
      proposeExtraRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        price: 100_000.5,
      }).success,
    ).toBe(false)
    expect(
      proposeExtraRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        price: 150_000,
        notes: 'x'.repeat(501),
      }).success,
    ).toBe(false)
    expect(
      cancelOrDeclineExtraRevisionInputSchema.safeParse({
        orderId: 'ord-1',
        addonId: 'addon-1',
      }).success,
    ).toBe(true)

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

function makeSessionUser(
  overrides: Partial<SessionUser> & { id: string; role: 'client' | 'designer' },
): SessionUser {
  return {
    name: overrides.role === 'designer' ? 'Arunika Studio' : 'Dina',
    email:
      overrides.role === 'designer'
        ? 'arunika@ruangdesain.id'
        : 'dina@ruangdesain.id',
    image: null,
    ...overrides,
  }
}

interface FakeDeliveryStore {
  order: LockedOrderForDelivery
  deliveries: Array<{
    id: string
    orderId: string
    versionNumber: number
    versionLabel: string
    previewUrls: string[]
    finalFileKeys: string[]
    designerNotes: string | null
    isFinalApproved: boolean
    createdAt: Date
  }>
  messages: Array<{
    id: string
    orderId: string
    senderId: string
    messageType: 'revision_note'
    content: string
    createdAt: Date
  }>
  ledgerEntries: Array<{
    orderId: string
    designerId: string
    entryType: 'payment_received' | 'escrow_release'
    amount: number
    notes: string | null
    createdAt: Date
  }>
  reviews: Array<{
    id: string
    orderId: string
    clientId: string
    designerId: string
    rating: number
    comment: string | null
    createdAt: Date
  }>
  revisionAddons: Array<{
    id: string
    orderId: string
    designerId: string
    price: number
    notes: string | null
    status: 'pending' | 'paid' | 'declined' | 'expired' | 'cancelled'
    expiresAt: Date
    paidAt: Date | null
    createdAt: Date
    updatedAt: Date
  }>
  addonPayments: Array<{
    id: string
    orderId: string
    revisionAddonId: string
    status: 'pending' | 'paid' | 'expired' | 'failed'
    updatedAt: Date
  }>
  broadcastedEvents: WsServerEvent[]
}

function createFakeDeliveryEnv(
  seed?: Partial<LockedOrderForDelivery>,
  options?: {
    hasPaymentLedger?: boolean
    failOnRevisionInsert?: boolean
  },
): { store: FakeDeliveryStore; deps: DeliveryServiceDeps } {
  const createdAt = new Date('2026-11-28T09:00:00.000Z')
  const store: FakeDeliveryStore = {
    order: {
      id: 'ord-1',
      clientId: 'cli-1',
      clientName: 'Dina',
      designerId: 'des-1',
      designerName: 'Arunika Studio',
      status: 'consultation',
      activeOfferId: 'off-1',
      activeOffer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 5_000_000,
        durationDays: 5,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
        status: 'accepted',
        expiresAt: new Date('2026-11-29T09:00:00.000Z'),
        createdAt,
      },
      workStartedAt: null,
      deadlineAt: null,
      paymentExpiresAt: null,
      completedAt: null,
      revisionsUsed: 0,
      extraRevisionsGranted: 0,
      paidRevisionAddonsTotal: 0,
      paymentReceivedAmount:
        options?.hasPaymentLedger === false
          ? 0
          : (seed?.activeOffer?.price ?? 5_000_000),
      createdAt,
      updatedAt: createdAt,
      ...seed,
    },
    deliveries: [],
    messages: [],
    ledgerEntries:
      (options?.hasPaymentLedger ?? true)
        ? [
            {
              orderId: seed?.id ?? 'ord-1',
              designerId: seed?.designerId ?? 'des-1',
              entryType: 'payment_received',
              amount: seed?.activeOffer?.price ?? 5_000_000,
              notes: 'Escrow settled',
              createdAt,
            },
          ]
        : [],
    reviews: [],
    revisionAddons: [],
    addonPayments: [],
    broadcastedEvents: [],
  }

  let seq = 1
  const makeTx = (): DeliveryTx => ({
    findLockedOrderById: async (orderId) =>
      orderId === store.order.id
        ? {
            ...store.order,
            paidRevisionAddonsTotal: store.revisionAddons
              .filter((a) => a.orderId === orderId && a.status === 'paid')
              .reduce((sum, a) => sum + a.price, 0),
          }
        : null,
    listOrderDeliveries: async (orderId) =>
      store.deliveries
        .filter((d) => d.orderId === orderId)
        .map((d) => ({ ...d })),
    markOrderInProgress: async (orderId, patch) => {
      if (store.order.id !== orderId || store.order.status !== 'consultation') {
        return false
      }
      store.order = {
        ...store.order,
        status: 'in_progress',
        workStartedAt: patch.workStartedAt,
        deadlineAt: patch.deadlineAt,
        updatedAt: patch.updatedAt,
      }
      return true
    },
    insertDeliveryAndMarkDelivered: async (payload) => {
      const row = {
        id: `del-${seq++}`,
        orderId: payload.orderId,
        versionNumber: payload.versionNumber,
        versionLabel: payload.versionLabel,
        previewUrls: [...payload.previewUrls],
        finalFileKeys: [...payload.finalFileKeys],
        designerNotes: payload.designerNotes,
        isFinalApproved: false,
        createdAt: payload.createdAt,
      }
      store.deliveries.push(row)
      store.order = {
        ...store.order,
        status: 'delivered',
        updatedAt: payload.createdAt,
      }
      return row
    },
    incrementRevisionAndInsertNote: async (payload) => {
      if (options?.failOnRevisionInsert) {
        throw new Error('Simulated DB failure during revision transaction')
      }
      store.order = {
        ...store.order,
        status: 'revision_requested',
        revisionsUsed: payload.nextRevisionsUsed,
        updatedAt: payload.createdAt,
      }
      const msg = {
        id: `msg-${seq++}`,
        orderId: payload.orderId,
        senderId: payload.senderId,
        messageType: 'revision_note' as const,
        content: payload.revisionNote,
        createdAt: payload.createdAt,
      }
      store.messages.push(msg)
      return msg
    },
    approveOrderDesignInTx: async (payload) => {
      for (const delivery of store.deliveries) {
        if (delivery.orderId === payload.orderId) {
          delivery.isFinalApproved = delivery.id === payload.deliveryId
        }
      }
      store.order = {
        ...store.order,
        status: 'completed',
        completedAt: payload.completedAt,
        updatedAt: payload.completedAt,
      }
      for (const addon of store.revisionAddons) {
        if (addon.orderId === payload.orderId && addon.status === 'pending') {
          addon.status = 'cancelled'
          addon.updatedAt = payload.completedAt
        }
      }
      for (const pay of store.addonPayments) {
        if (pay.orderId === payload.orderId && pay.status === 'pending') {
          pay.status = 'expired'
          pay.updatedAt = payload.completedAt
        }
      }
      const alreadyExists = store.ledgerEntries.some(
        (e) =>
          e.orderId === payload.orderId && e.entryType === 'escrow_release',
      )
      if (!alreadyExists) {
        store.ledgerEntries.push({
          orderId: payload.orderId,
          designerId: payload.designerId,
          entryType: 'escrow_release',
          amount: payload.amount,
          notes: payload.notes,
          createdAt: payload.completedAt,
        })
      }
    },
    findReviewByOrderId: async (orderId) =>
      store.reviews.find((r) => r.orderId === orderId) ?? null,
    insertOrderReview: async (payload) => {
      if (store.reviews.some((r) => r.orderId === payload.orderId)) {
        const err = new Error('duplicate key value violates unique constraint')
        ;(err as { code?: string }).code = '23505'
        throw err
      }
      const row = {
        id: `rev-${seq++}`,
        orderId: payload.orderId,
        clientId: payload.clientId,
        designerId: payload.designerId,
        rating: payload.rating,
        comment: payload.comment,
        createdAt: payload.createdAt,
      }
      store.reviews.push(row)
      return row
    },
    listRevisionAddons: async (orderId) =>
      store.revisionAddons
        .filter((a) => a.orderId === orderId)
        .map((a) => ({ ...a })),
    expireStaleRevisionAddonsAndPayments: async (orderId, now) => {
      const expiredIds: string[] = []
      for (const addon of store.revisionAddons) {
        if (
          addon.orderId === orderId &&
          addon.status === 'pending' &&
          addon.expiresAt.getTime() < now.getTime()
        ) {
          addon.status = 'expired'
          addon.updatedAt = now
          expiredIds.push(addon.id)
        }
      }
      if (expiredIds.length > 0) {
        for (const pay of store.addonPayments) {
          if (
            expiredIds.includes(pay.revisionAddonId) &&
            pay.status === 'pending'
          ) {
            pay.status = 'expired'
            pay.updatedAt = now
          }
        }
      }
    },
    insertRevisionAddon: async (payload) => {
      const row = {
        id: `addon-${seq++}`,
        orderId: payload.orderId,
        designerId: payload.designerId,
        price: payload.price,
        notes: payload.notes,
        status: 'pending' as const,
        expiresAt: payload.expiresAt,
        paidAt: null,
        createdAt: payload.createdAt,
        updatedAt: payload.createdAt,
      }
      store.revisionAddons.push(row)
      return { ...row }
    },
    updateRevisionAddonStatusAndExpirePayment: async (payload) => {
      const addon = store.revisionAddons.find(
        (a) => a.id === payload.addonId && a.orderId === payload.orderId,
      )
      if (!addon || addon.status !== 'pending') {
        return false
      }
      addon.status = payload.status
      addon.updatedAt = payload.updatedAt
      for (const pay of store.addonPayments) {
        if (pay.revisionAddonId === addon.id && pay.status === 'pending') {
          pay.status = 'expired'
          pay.updatedAt = payload.updatedAt
        }
      }
      return true
    },
  })

  const nowDate = new Date('2026-11-30T12:00:00.000Z')
  const deps: DeliveryServiceDeps = {
    isDbConfigured: () => true,
    now: () => nowDate,
    roomHub: {
      join: () => ({ isFirstUserConnection: false }),
      leave: () => ({ isLastUserConnection: false }),
      isUserOnlineInRoom: () => false,
      broadcastToOrder: (_orderId, event) => {
        store.broadcastedEvents.push(event)
      },
    },
    runInTransaction: async (cb) => {
      const snapshot = structuredClone(store)
      try {
        return await cb(makeTx())
      } catch (err) {
        Object.assign(store, snapshot)
        throw err
      }
    },
  }

  return { store, deps }
}

describe('Task 2: Server Domain Service — Start Work, Versioned Delivery & Revision Loop', () => {
  const clientUser = makeSessionUser({ id: 'cli-1', role: 'client' })
  const designerUser = makeSessionUser({ id: 'des-1', role: 'designer' })
  const outsiderUser = makeSessionUser({ id: 'usr-99', role: 'client' })

  it('startOrderWorkLogic enforces designer role, consultation status, and sets exact deadlineAt', async () => {
    const { store, deps } = createFakeDeliveryEnv({ status: 'consultation' })

    await expect(
      startOrderWorkLogic(clientUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    await expect(
      startOrderWorkLogic(outsiderUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    const started = await startOrderWorkLogic(
      designerUser,
      { orderId: 'ord-1' },
      deps,
    )
    expect(started.status).toBe('in_progress')
    expect(started.workStartedAt).toBe('2026-11-30T12:00:00.000Z')
    expect(started.deadlineAt).toBe('2026-12-05T12:00:00.000Z')
    expect(store.order.status).toBe('in_progress')

    await expect(
      startOrderWorkLogic(designerUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })

  it('submitDeliveryVersionLogic validates state, rejects spoofed/cross-order R2 keys, and increments version labels', async () => {
    const { store, deps } = createFakeDeliveryEnv({ status: 'consultation' })

    // Cannot submit while still in consultation
    await expect(
      submitDeliveryVersionLogic(
        designerUser,
        {
          orderId: 'ord-1',
          previewKeys: [
            'orders/ord-1/delivery_preview/des-1/12345678-view.webp',
          ],
          finalFileKeys: [
            'orders/ord-1/delivery_final/des-1/12345678-paket.zip',
          ],
          markAsFinal: false,
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    store.order.status = 'in_progress'

    // Non-designer blocked
    await expect(
      submitDeliveryVersionLogic(
        clientUser,
        {
          orderId: 'ord-1',
          previewKeys: [
            'orders/ord-1/delivery_preview/des-1/12345678-view.webp',
          ],
          finalFileKeys: [
            'orders/ord-1/delivery_final/des-1/12345678-paket.zip',
          ],
          markAsFinal: false,
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Cross-order R2 key rejected with 403 without creating delivery row
    await expect(
      submitDeliveryVersionLogic(
        designerUser,
        {
          orderId: 'ord-1',
          previewKeys: [
            'orders/ord-OTHER/delivery_preview/des-1/12345678-view.webp',
          ],
          finalFileKeys: [
            'orders/ord-1/delivery_final/des-1/12345678-paket.zip',
          ],
          markAsFinal: false,
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })
    expect(store.deliveries).toHaveLength(0)

    const v1 = await submitDeliveryVersionLogic(
      designerUser,
      {
        orderId: 'ord-1',
        previewKeys: ['orders/ord-1/delivery_preview/des-1/12345678-view.webp'],
        finalFileKeys: [
          'orders/ord-1/delivery_final/des-1/12345678-paket.zip',
        ],
        designerNotes: 'Konsep v1',
        markAsFinal: false,
      },
      deps,
    )
    expect(v1.versionNumber).toBe(1)
    expect(v1.versionLabel).toBe('v1')
    expect(v1.orderStatus).toBe('delivered')

    store.order.status = 'revision_requested'
    const vFinal = await submitDeliveryVersionLogic(
      designerUser,
      {
        orderId: 'ord-1',
        previewKeys: [
          'orders/ord-1/delivery_preview/des-1/87654321-view-final.webp',
        ],
        finalFileKeys: [
          'orders/ord-1/delivery_final/des-1/87654321-paket-final.zip',
        ],
        designerNotes: 'Final revisi pencahayaan',
        markAsFinal: true,
      },
      deps,
    )
    expect(vFinal.versionNumber).toBe(2)
    expect(vFinal.versionLabel).toBe('Final')
    expect(store.deliveries).toHaveLength(2)
  })

  it('requestOrderRevisionLogic increments revisionsUsed, inserts revision_note, broadcasts post-commit, and enforces maxRevisions', async () => {
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 1,
    })

    // Designer cannot request revision
    await expect(
      requestOrderRevisionLogic(
        designerUser,
        { orderId: 'ord-1', revisionNote: 'Mohon sesuaikan warna sofa.' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Revision 2 of 2 succeeds
    const res = await requestOrderRevisionLogic(
      clientUser,
      { orderId: 'ord-1', revisionNote: 'Mohon sesuaikan warna sofa.' },
      deps,
    )
    expect(res.orderStatus).toBe('revision_requested')
    expect(res.revisionsUsed).toBe(2)
    expect(store.messages).toHaveLength(1)
    expect(store.messages[0]?.messageType).toBe('revision_note')
    expect(store.messages[0]?.content).toBe('Mohon sesuaikan warna sofa.')
    expect(store.broadcastedEvents).toHaveLength(1)
    expect(store.broadcastedEvents[0]).toMatchObject({
      type: 'message_new',
      message: {
        messageType: 'revision_note',
        content: 'Mohon sesuaikan warna sofa.',
      },
    })

    // Move back to delivered at quota 2/2 -> next revision blocked with 409
    store.order.status = 'delivered'
    await expect(
      requestOrderRevisionLogic(
        clientUser,
        { orderId: 'ord-1', revisionNote: 'Ingin ubah tata letak lagi.' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
    expect(store.messages).toHaveLength(1)
    expect(store.broadcastedEvents).toHaveLength(1)

    // Unlimited maxRevisions: null allows additional revisions cleanly
    const { store: flexStore, deps: flexDeps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 4,
      activeOffer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 5_000_000,
        durationDays: 5,
        deliverables: ['Denah 2D'],
        maxRevisions: null,
        status: 'accepted',
        expiresAt: new Date('2026-11-29T09:00:00.000Z'),
        createdAt: new Date('2026-11-28T09:00:00.000Z'),
      },
    })
    const flexRes = await requestOrderRevisionLogic(
      clientUser,
      { orderId: 'ord-1', revisionNote: 'Revisi ke-5 fleksibel.' },
      flexDeps,
    )
    expect(flexRes.revisionsUsed).toBe(5)
    expect(flexStore.broadcastedEvents).toHaveLength(1)

    // Rolled-back DB transaction never broadcasts phantom WS message
    const { store: failStore, deps: failDeps } = createFakeDeliveryEnv(
      { status: 'delivered', revisionsUsed: 0 },
      { failOnRevisionInsert: true },
    )
    await expect(
      requestOrderRevisionLogic(
        clientUser,
        { orderId: 'ord-1', revisionNote: 'Harus rollback saat gagal.' },
        failDeps,
      ),
    ).rejects.toThrow('Simulated DB failure')
    expect(failStore.broadcastedEvents).toHaveLength(0)
    expect(failStore.order.revisionsUsed).toBe(0)
  })

  it('proposeExtraRevisionLogic enforces designer role, exhausted quota, auto-expires stale pending addons, and rejects active duplicates', async () => {
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 1,
    })

    // Non-designer rejected (403)
    await expect(
      proposeExtraRevisionLogic(
        clientUser,
        { orderId: 'ord-1', price: 150_000, notes: 'Tambahan' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Quota NOT exhausted yet (1/2 used) -> rejected (409)
    await expect(
      proposeExtraRevisionLogic(
        designerUser,
        { orderId: 'ord-1', price: 150_000, notes: 'Belum habis' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    // Wrong order status -> rejected (409)
    store.order.revisionsUsed = 2
    store.order.status = 'in_progress'
    await expect(
      proposeExtraRevisionLogic(
        designerUser,
        { orderId: 'ord-1', price: 150_000, notes: 'Masih dikerjakan' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    // Stale (>24h) pending addon auto-expires along with its pending payment before creating new proposal
    store.order.status = 'delivered'
    const staleDate = new Date('2026-11-29T10:00:00.000Z')
    store.revisionAddons.push({
      id: 'addon-stale',
      orderId: 'ord-1',
      designerId: 'des-1',
      price: 100_000,
      notes: 'Proposal lama',
      status: 'pending',
      expiresAt: staleDate,
      paidAt: null,
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
      updatedAt: new Date('2026-11-28T10:00:00.000Z'),
    })
    store.addonPayments.push({
      id: 'pay-stale',
      orderId: 'ord-1',
      revisionAddonId: 'addon-stale',
      status: 'pending',
      updatedAt: new Date('2026-11-28T10:00:00.000Z'),
    })

    const created = await proposeExtraRevisionLogic(
      designerUser,
      {
        orderId: 'ord-1',
        price: 150_000,
        notes: 'Tambahan render sudut dapur',
      },
      deps,
    )
    expect(created.price).toBe(150_000)
    expect(created.status).toBe('pending')
    expect(created.expiresAt).toBe('2026-12-01T12:00:00.000Z')
    expect(store.revisionAddons.find((a) => a.id === 'addon-stale')?.status).toBe(
      'expired',
    )
    expect(store.addonPayments.find((p) => p.id === 'pay-stale')?.status).toBe(
      'expired',
    )

    // Active non-expired pending addon blocks second proposal (409)
    await expect(
      proposeExtraRevisionLogic(
        designerUser,
        { orderId: 'ord-1', price: 200_000, notes: 'Duplikat' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })

  it('cancelOrDeclineExtraRevisionLogic lets designer cancel or client decline pending addon and blocks paid addons', async () => {
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 2,
    })
    const created = await proposeExtraRevisionLogic(
      designerUser,
      { orderId: 'ord-1', price: 150_000, notes: 'Revisi ke-3' },
      deps,
    )
    store.addonPayments.push({
      id: 'pay-active',
      orderId: 'ord-1',
      revisionAddonId: created.id,
      status: 'pending',
      updatedAt: new Date('2026-11-30T12:00:00.000Z'),
    })

    const declined = await cancelOrDeclineExtraRevisionLogic(
      clientUser,
      { orderId: 'ord-1', addonId: created.id },
      deps,
    )
    expect(declined).toEqual({ addonId: created.id, status: 'declined' })
    expect(store.addonPayments[0]?.status).toBe('expired')

    const second = await proposeExtraRevisionLogic(
      designerUser,
      { orderId: 'ord-1', price: 120_000, notes: 'Revisi ke-3 harga baru' },
      deps,
    )
    const cancelled = await cancelOrDeclineExtraRevisionLogic(
      designerUser,
      { orderId: 'ord-1', addonId: second.id },
      deps,
    )
    expect(cancelled).toEqual({ addonId: second.id, status: 'cancelled' })

    store.revisionAddons.push({
      id: 'addon-paid',
      orderId: 'ord-1',
      designerId: 'des-1',
      price: 150_000,
      notes: 'Sudah dibayar',
      status: 'paid',
      expiresAt: new Date('2026-12-01T12:00:00.000Z'),
      paidAt: new Date('2026-11-30T12:00:00.000Z'),
      createdAt: new Date('2026-11-30T11:00:00.000Z'),
      updatedAt: new Date('2026-11-30T12:00:00.000Z'),
    })
    await expect(
      cancelOrDeclineExtraRevisionLogic(
        clientUser,
        { orderId: 'ord-1', addonId: 'addon-paid' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })

  it('requestOrderRevisionLogic unlocks +1 revision when extraRevisionsGranted > 0 and rejects once paid slot is used', async () => {
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 2,
      extraRevisionsGranted: 1,
    })

    const third = await requestOrderRevisionLogic(
      clientUser,
      { orderId: 'ord-1', revisionNote: 'Revisi ke-3 setelah bayar addon.' },
      deps,
    )
    expect(third.revisionsUsed).toBe(3)
    expect(third.orderStatus).toBe('revision_requested')

    store.order.status = 'delivered'
    await expect(
      requestOrderRevisionLogic(
        clientUser,
        { orderId: 'ord-1', revisionNote: 'Revisi ke-4 tanpa addon baru.' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })
})

describe('Task 3: Atomic Approval, Escrow Release, Download Unlock, Reviews & Server Functions', () => {
  const clientUser = makeSessionUser({ id: 'cli-1', role: 'client' })
  const designerUser = makeSessionUser({ id: 'des-1', role: 'designer' })
  const outsiderUser = makeSessionUser({ id: 'usr-99', role: 'client' })

  it('approveOrderDesignLogic transitions to completed, flags approved version, releases escrow once, and overrides exhausted revisions', async () => {
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 2,
    })
    store.deliveries.push(
      {
        id: 'del-1',
        orderId: 'ord-1',
        versionNumber: 1,
        versionLabel: 'v1',
        previewUrls: ['orders/ord-1/delivery_preview/des-1/11111111-v1.webp'],
        finalFileKeys: ['orders/ord-1/delivery_final/des-1/11111111-v1.zip'],
        designerNotes: 'Konsep v1',
        isFinalApproved: false,
        createdAt: new Date('2026-11-29T10:00:00.000Z'),
      },
      {
        id: 'del-2',
        orderId: 'ord-1',
        versionNumber: 2,
        versionLabel: 'Final',
        previewUrls: ['orders/ord-1/delivery_preview/des-1/22222222-final.webp'],
        finalFileKeys: ['orders/ord-1/delivery_final/des-1/22222222-final.zip'],
        designerNotes: 'Versi final',
        isFinalApproved: false,
        createdAt: new Date('2026-11-30T10:00:00.000Z'),
      },
    )

    // Non-client forbidden
    await expect(
      approveOrderDesignLogic(designerUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })
    await expect(
      approveOrderDesignLogic(outsiderUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Invalid deliveryId rejected
    await expect(
      approveOrderDesignLogic(
        clientUser,
        { orderId: 'ord-1', deliveryId: 'del-nonexistent' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })

    // Missing payment_received ledger rejected cleanly
    const { store: unpaidStore, deps: unpaidDeps } = createFakeDeliveryEnv(
      { status: 'delivered' },
      { hasPaymentLedger: false },
    )
    unpaidStore.deliveries.push({ ...store.deliveries[0] })
    await expect(
      approveOrderDesignLogic(clientUser, { orderId: 'ord-1' }, unpaidDeps),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    // Approve succeeds even with revisionsUsed === maxRevisions (2/2)
    const approval = await approveOrderDesignLogic(
      clientUser,
      { orderId: 'ord-1' },
      deps,
    )
    expect(approval.status).toBe('completed')
    expect(approval.approvedDeliveryId).toBe('del-2')
    expect(approval.releasedAmount).toBe(5_000_000)
    expect(store.order.status).toBe('completed')
    expect(store.order.completedAt?.toISOString()).toBe(approval.completedAt)
    expect(store.deliveries.find((d) => d.id === 'del-1')?.isFinalApproved).toBe(
      false,
    )
    expect(store.deliveries.find((d) => d.id === 'del-2')?.isFinalApproved).toBe(
      true,
    )

    const releaseEntries = store.ledgerEntries.filter(
      (e) => e.entryType === 'escrow_release',
    )
    expect(releaseEntries).toHaveLength(1)
    expect(releaseEntries[0]?.amount).toBe(5_000_000)
    expect(computeDesignerLedgerSummary(store.ledgerEntries)).toEqual({
      inEscrowBalance: 0,
      availableBalance: 5_000_000,
    })

    // Second / double approval fails 409 without duplicating escrow_release
    await expect(
      approveOrderDesignLogic(clientUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
    expect(
      store.ledgerEntries.filter((e) => e.entryType === 'escrow_release'),
    ).toHaveLength(1)
  })

  it('approveOrderDesignLogic releases base offer plus paid extra revisions total, rejects partial escrow, and auto-cancels pending addons', async () => {
    const baseCreatedAt = new Date('2026-11-28T09:00:00.000Z')
    const { store, deps } = createFakeDeliveryEnv({
      status: 'delivered',
      revisionsUsed: 3,
      extraRevisionsGranted: 2,
      activeOffer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 1_000_000,
        durationDays: 5,
        deliverables: ['Denah 2D'],
        maxRevisions: 2,
        status: 'accepted',
        expiresAt: new Date('2026-11-29T09:00:00.000Z'),
        createdAt: baseCreatedAt,
      },
      paymentReceivedAmount: 1_350_000,
    })
    store.ledgerEntries = [
      {
        orderId: 'ord-1',
        designerId: 'des-1',
        entryType: 'payment_received',
        amount: 1_000_000,
        notes: 'Initial offer',
        createdAt: baseCreatedAt,
      },
      {
        orderId: 'ord-1',
        designerId: 'des-1',
        entryType: 'payment_received',
        amount: 150_000,
        notes: 'Addon 1',
        createdAt: baseCreatedAt,
      },
      {
        orderId: 'ord-1',
        designerId: 'des-1',
        entryType: 'payment_received',
        amount: 200_000,
        notes: 'Addon 2',
        createdAt: baseCreatedAt,
      },
    ]
    store.revisionAddons.push(
      {
        id: 'addon-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 150_000,
        notes: 'Revisi 3',
        status: 'paid',
        expiresAt: new Date('2026-11-30T09:00:00.000Z'),
        paidAt: baseCreatedAt,
        createdAt: baseCreatedAt,
        updatedAt: baseCreatedAt,
      },
      {
        id: 'addon-2',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 200_000,
        notes: 'Revisi 4',
        status: 'paid',
        expiresAt: new Date('2026-11-30T09:00:00.000Z'),
        paidAt: baseCreatedAt,
        createdAt: baseCreatedAt,
        updatedAt: baseCreatedAt,
      },
      {
        id: 'addon-pending-3',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 250_000,
        notes: 'Penawaran revisi 5 belum dibayar',
        status: 'pending',
        expiresAt: new Date('2026-12-01T09:00:00.000Z'),
        paidAt: null,
        createdAt: baseCreatedAt,
        updatedAt: baseCreatedAt,
      },
    )
    store.addonPayments.push({
      id: 'pay-pending-3',
      orderId: 'ord-1',
      revisionAddonId: 'addon-pending-3',
      status: 'pending',
      updatedAt: baseCreatedAt,
    })
    store.deliveries.push({
      id: 'del-1',
      orderId: 'ord-1',
      versionNumber: 1,
      versionLabel: 'Final',
      previewUrls: ['orders/ord-1/delivery_preview/des-1/11111111-final.webp'],
      finalFileKeys: ['orders/ord-1/delivery_final/des-1/11111111-final.zip'],
      designerNotes: 'Final',
      isFinalApproved: false,
      createdAt: baseCreatedAt,
    })

    // Mismatched ledger sum (missing addon escrow) fails with 409 CONFLICT
    store.order.paymentReceivedAmount = 1_000_000
    await expect(
      approveOrderDesignLogic(clientUser, { orderId: 'ord-1' }, deps),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    // Exact sum 1_350_000 releases full escrow and auto-cancels pending addon + payment
    store.order.paymentReceivedAmount = 1_350_000
    const approved = await approveOrderDesignLogic(
      clientUser,
      { orderId: 'ord-1' },
      deps,
    )
    expect(approved.releasedAmount).toBe(1_350_000)
    expect(computeDesignerLedgerSummary(store.ledgerEntries)).toEqual({
      inEscrowBalance: 0,
      availableBalance: 1_350_000,
    })
    expect(
      store.revisionAddons.find((a) => a.id === 'addon-pending-3')?.status,
    ).toBe('cancelled')
    expect(
      store.addonPayments.find((p) => p.id === 'pay-pending-3')?.status,
    ).toBe('expired')
  })

  it('getOrderDetailLogic strips signedFinalUrls before completed for Client and unlocks on completed (FR-18)', async () => {
    const baseSnapshot = {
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
        status: 'delivered' as const,
        declineReason: null,
        activeOfferId: 'off-1',
        workStartedAt: '2026-11-29T09:00:00.000Z',
        deadlineAt: '2026-12-04T09:00:00.000Z',
        paymentExpiresAt: null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: '2026-11-28T09:00:00.000Z',
        updatedAt: '2026-11-30T09:00:00.000Z',
      },
      brief: {
        id: 'brf-1',
        roomCategory: 'living_room' as const,
        lengthM: 5,
        widthM: 4,
        ceilingHeightM: 3,
        floorAreaM2: 20,
        roomPhotoKeys: [],
        sketchKey: null,
        stylePreference: 'Japandi',
        budgetMin: 3_000_000,
        budgetMax: 6_000_000,
        constraintsNotes: null,
        inspirationUrls: [],
        createdAt: '2026-11-28T09:00:00.000Z',
      },
      offers: [
        {
          id: 'off-1',
          orderId: 'ord-1',
          designerId: 'des-1',
          price: 5_000_000,
          durationDays: 5,
          deliverables: ['Denah 2D', 'Render 3D'],
          maxRevisions: 2,
          status: 'accepted' as const,
          expiresAt: '2026-11-29T09:00:00.000Z',
          createdAt: '2026-11-28T10:00:00.000Z',
        },
      ],
      messagesPreview: [],
      unreadCount: 0,
      deliveries: [
        {
          id: 'del-1',
          orderId: 'ord-1',
          versionNumber: 1,
          versionLabel: 'v1',
          previewUrls: ['orders/ord-1/delivery_preview/des-1/11111111-render.webp'],
          finalFileKeys: ['orders/ord-1/delivery_final/des-1/11111111-paket.zip'],
          designerNotes: 'Render konsep awal',
          isFinalApproved: false,
          createdAt: '2026-11-30T09:00:00.000Z',
        },
      ],
      review: null,
    }

    const r2Sign = async (key: string) => `https://signed.example.com/${key}`

    // Client on 'delivered': preview signed, final strictly empty []
    const clientDelivered = await getOrderDetailLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      isR2Configured: () => true,
      signGetUrl: r2Sign,
      loadDetailSnapshot: async () => baseSnapshot,
    })
    expect(clientDelivered?.deliveries).toHaveLength(1)
    expect(clientDelivered?.deliveries?.[0]?.signedPreviewUrls).toEqual([
      'https://signed.example.com/orders/ord-1/delivery_preview/des-1/11111111-render.webp',
    ])
    expect(clientDelivered?.deliveries?.[0]?.finalFileKeys).toHaveLength(1)
    expect(clientDelivered?.deliveries?.[0]?.signedFinalUrls).toEqual([])

    // Designer on 'delivered': can access own uploaded final files
    const designerDelivered = await getOrderDetailLogic(designerUser, 'ord-1', {
      isDbConfigured: () => true,
      isR2Configured: () => true,
      signGetUrl: r2Sign,
      loadDetailSnapshot: async () => baseSnapshot,
    })
    expect(designerDelivered?.deliveries?.[0]?.signedFinalUrls).toEqual([
      'https://signed.example.com/orders/ord-1/delivery_final/des-1/11111111-paket.zip',
    ])

    // Client on 'completed': final download URLs unlocked + review hydrated
    const completedSnapshot = {
      ...baseSnapshot,
      order: {
        ...baseSnapshot.order,
        status: 'completed' as const,
        completedAt: '2026-11-30T11:00:00.000Z',
      },
      deliveries: [
        {
          ...baseSnapshot.deliveries[0],
          isFinalApproved: true,
        },
      ],
      review: {
        id: 'rev-1',
        orderId: 'ord-1',
        clientId: 'cli-1',
        designerId: 'des-1',
        rating: 5,
        comment: 'Presisi sekali hasilnya.',
        createdAt: '2026-11-30T11:30:00.000Z',
      },
    }
    const clientCompleted = await getOrderDetailLogic(clientUser, 'ord-1', {
      isDbConfigured: () => true,
      isR2Configured: () => true,
      signGetUrl: r2Sign,
      loadDetailSnapshot: async () => completedSnapshot,
    })
    expect(clientCompleted?.deliveries?.[0]?.signedFinalUrls).toEqual([
      'https://signed.example.com/orders/ord-1/delivery_final/des-1/11111111-paket.zip',
    ])
    expect(clientCompleted?.review?.rating).toBe(5)
  })

  it('submitOrderReviewLogic enforces completed order, client ownership, integer 1..5 rating, and single review constraint', async () => {
    const { store, deps } = createFakeDeliveryEnv({ status: 'delivered' })

    await expect(
      submitOrderReviewLogic(
        clientUser,
        { orderId: 'ord-1', rating: 5, comment: 'Belum selesai.' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })

    store.order.status = 'completed'
    store.order.completedAt = new Date('2026-11-30T11:00:00.000Z')

    await expect(
      submitOrderReviewLogic(
        designerUser,
        { orderId: 'ord-1', rating: 5 },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    await expect(
      submitOrderReviewLogic(clientUser, { orderId: 'ord-1', rating: 6 }, deps),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 })

    const created = await submitOrderReviewLogic(
      clientUser,
      { orderId: 'ord-1', rating: 5, comment: '  Pengerjaan sangat rapi.  ' },
      deps,
    )
    expect(created.rating).toBe(5)
    expect(created.comment).toBe('Pengerjaan sangat rapi.')
    expect(store.reviews).toHaveLength(1)

    await expect(
      submitOrderReviewLogic(
        clientUser,
        { orderId: 'ord-1', rating: 4, comment: 'Coba ulas lagi' },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })

  it('isolates server-only modules from src/server/functions/deliveries.ts and exports expected functions', async () => {
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/deliveries.ts'),
      'utf8',
    )
    const staticImports =
      fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('@/server/services/r2')
      expect(line).not.toContain('drizzle-orm')
    }

    const deliveryFns = await import('@/server/functions/deliveries')
    expect(Object.keys(deliveryFns).sort()).toEqual([
      'approveOrderDesignFn',
      'cancelOrDeclineExtraRevisionFn',
      'proposeExtraRevisionFn',
      'requestOrderRevisionFn',
      'startOrderWorkFn',
      'submitDeliveryVersionFn',
      'submitOrderReviewFn',
    ])
  })
})

function renderDeliveriesWithRouter(
  node: ReturnType<typeof createElement>,
): string {
  return renderToStaticMarkup(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterContextProvider, {
        router: getRouter(),
        children: createElement(TooltipProvider, {
          children: node,
        }),
      }),
    }),
  )
}

function findButtonTagForLabel(html: string, label: string): string {
  const idx = html.indexOf(label)
  expect(idx).toBeGreaterThan(-1)
  const before = html.slice(0, idx)
  const openIdx = before.lastIndexOf('<button')
  expect(openIdx).toBeGreaterThan(-1)
  const closeTagIdx = before.indexOf('>', openIdx)
  expect(closeTagIdx).toBeGreaterThan(openIdx)
  return before.slice(openIdx, closeTagIdx + 1)
}

function makeOrderDetailFixture(overrides?: {
  role?: 'client' | 'designer'
  status?:
    | 'consultation'
    | 'in_progress'
    | 'delivered'
    | 'revision_requested'
    | 'completed'
  revisionsUsed?: number
  extraRevisionsGranted?: number
  maxRevisions?: number | null
  offerPrice?: number
  paidRevisionAddonsTotal?: number
  activeRevisionAddon?: {
    id: string
    orderId: string
    designerId: string
    price: number
    notes: string | null
    status: 'pending' | 'paid' | 'declined' | 'expired' | 'cancelled'
    expiresAt: string
    paidAt: string | null
    createdAt: string
    updatedAt: string
    pendingPaymentInvoiceNumber?: string | null
    pendingPaymentUrl?: string | null
    pendingPaymentExpiresAt?: string | null
    pendingPaymentStatus?: 'pending' | 'paid' | 'expired' | 'failed' | null
  } | null
  revisionAddons?: Array<{
    id: string
    orderId: string
    designerId: string
    price: number
    notes: string | null
    status: 'pending' | 'paid' | 'declined' | 'expired' | 'cancelled'
    expiresAt: string
    paidAt: string | null
    createdAt: string
    updatedAt: string
    pendingPaymentInvoiceNumber?: string | null
    pendingPaymentUrl?: string | null
    pendingPaymentExpiresAt?: string | null
    pendingPaymentStatus?: 'pending' | 'paid' | 'expired' | 'failed' | null
  }>
  deliveries?: Array<{
    id: string
    orderId: string
    versionNumber: number
    versionLabel: string
    previewKeys: string[]
    signedPreviewUrls: string[]
    finalFileKeys: string[]
    signedFinalUrls: string[]
    designerNotes: string | null
    isFinalApproved: boolean
    createdAt: string
  }>
  review?: {
    id: string
    orderId: string
    clientId: string
    designerId: string
    rating: number
    comment: string | null
    createdAt: string
  } | null
}) {
  const status = overrides?.status ?? 'delivered'
  return orderDetailDataSchema.parse({
    role: overrides?.role ?? 'client',
    effectiveStatus: status,
    appliedExpiresAt: '2026-12-01T09:00:00.000Z',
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
      status,
      declineReason: null,
      activeOfferId: 'off-1',
      workStartedAt:
        status === 'consultation' ? null : '2026-11-29T09:00:00.000Z',
      deadlineAt:
        status === 'consultation' ? null : '2026-12-04T09:00:00.000Z',
      paymentExpiresAt: null,
      completedAt:
        status === 'completed' ? '2026-11-30T11:00:00.000Z' : null,
      revisionsUsed: overrides?.revisionsUsed ?? 0,
      extraRevisionsGranted: overrides?.extraRevisionsGranted ?? 0,
      createdAt: '2026-11-28T09:00:00.000Z',
      updatedAt: '2026-11-30T09:00:00.000Z',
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
      budgetMin: 3_000_000,
      budgetMax: 6_000_000,
      constraintsNotes: null,
      inspirationUrls: [],
      createdAt: '2026-11-28T09:00:00.000Z',
    },
    offers: [
      {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: overrides?.offerPrice ?? 5_000_000,
        durationDays: 5,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions:
          overrides?.maxRevisions === undefined ? 2 : overrides.maxRevisions,
        status: 'accepted',
        expiresAt: '2026-11-29T09:00:00.000Z',
        createdAt: '2026-11-28T10:00:00.000Z',
      },
    ],
    activeOffer: {
      id: 'off-1',
      orderId: 'ord-1',
      designerId: 'des-1',
      price: overrides?.offerPrice ?? 5_000_000,
      durationDays: 5,
      deliverables: ['Denah 2D', 'Render 3D'],
      maxRevisions:
        overrides?.maxRevisions === undefined ? 2 : overrides.maxRevisions,
      status: 'accepted',
      expiresAt: '2026-11-29T09:00:00.000Z',
      createdAt: '2026-11-28T10:00:00.000Z',
    },
    messagesPreview: [],
    deliveries: overrides?.deliveries ?? [],
    review: overrides?.review ?? null,
    revisionAddons: overrides?.revisionAddons ?? [],
    activeRevisionAddon: overrides?.activeRevisionAddon ?? null,
    paidRevisionAddonsTotal: overrides?.paidRevisionAddonsTotal ?? 0,
  })
}

describe('Task 4: Delivery Workspace UI & Verified Review Panel', () => {
  it('renders Mulai Kerjakan CTA for Designer in consultation and waiting state for Client', () => {
    const designerHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'designer',
          status: 'consultation',
        }),
      }),
    )
    expect(designerHtml).toContain('Mulai Kerjakan')
    expect(designerHtml).toContain('5 hari')
    expect(designerHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const clientHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'consultation',
        }),
      }),
    )
    expect(clientHtml).not.toContain('Mulai Kerjakan')
    expect(clientHtml).toContain('escrow')
  })

  it('renders WebP preview and untouched final file uploader for Designer when in_progress or revision_requested', () => {
    const html = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'designer',
          status: 'in_progress',
        }),
      }),
    )
    expect(html).toContain('Kirim Versi Desain')
    expect(html).toContain('Tandai sebagai versi Final')
    expect(html).toContain('WebP')
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })

  it('renders locked final deliverables, quota counter, and enabled approval on delivered; disables revision on exhausted quota while keeping approval active', () => {
    const sampleDelivery = {
      id: 'del-1',
      orderId: 'ord-1',
      versionNumber: 1,
      versionLabel: 'v1',
      previewKeys: ['orders/ord-1/delivery_preview/des-1/11111111-render.webp'],
      signedPreviewUrls: [
        'https://signed.example.com/orders/ord-1/delivery_preview/des-1/11111111-render.webp',
      ],
      finalFileKeys: ['orders/ord-1/delivery_final/des-1/11111111-paket.zip'],
      signedFinalUrls: [],
      designerNotes: 'Render konsep ruang keluarga.',
      isFinalApproved: false,
      createdAt: '2026-11-30T09:00:00.000Z',
    }

    const openQuotaHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'delivered',
          revisionsUsed: 0,
          maxRevisions: 2,
          deliveries: [sampleDelivery],
        }),
      }),
    )
    expect(openQuotaHtml).toContain('v1')
    expect(openQuotaHtml).toContain('Revisi terpakai: 0 dari 2')
    expect(openQuotaHtml).toContain('File resolusi penuh')
    expect(openQuotaHtml).toContain('Terkunci hingga desain disetujui')
    expect(openQuotaHtml).toContain('paket.zip')
    expect(openQuotaHtml).not.toContain('delivery_final/des-1/11111111-paket.zip')
    expect(openQuotaHtml).toContain('Minta Revisi')
    expect(openQuotaHtml).toContain('Setujui Desain')

    const exhaustedHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'delivered',
          revisionsUsed: 2,
          maxRevisions: 2,
          deliveries: [sampleDelivery],
        }),
      }),
    )
    expect(exhaustedHtml).toContain('Kuota revisi habis')
    const revisionBtnTag = findButtonTagForLabel(exhaustedHtml, 'Minta Revisi')
    expect(revisionBtnTag).toContain(' disabled=""')
    const approveBtnTag = findButtonTagForLabel(exhaustedHtml, 'Setujui Desain')
    expect(approveBtnTag).not.toContain(' disabled=""')
    expect(approveBtnTag).not.toContain('data-disabled')
  })

  it('unlocks final file download URLs and shows Disetujui sebagai Final when order is completed', () => {
    const completedHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'completed',
          deliveries: [
            {
              id: 'del-2',
              orderId: 'ord-1',
              versionNumber: 2,
              versionLabel: 'Final',
              previewKeys: [
                'orders/ord-1/delivery_preview/des-1/22222222-final.webp',
              ],
              signedPreviewUrls: [
                'https://signed.example.com/orders/ord-1/delivery_preview/des-1/22222222-final.webp',
              ],
              finalFileKeys: [
                'orders/ord-1/delivery_final/des-1/22222222-final.zip',
              ],
              signedFinalUrls: [
                'https://signed.example.com/orders/ord-1/delivery_final/des-1/22222222-final.zip',
              ],
              designerNotes: 'Paket final lengkap.',
              isFinalApproved: true,
              createdAt: '2026-11-30T10:00:00.000Z',
            },
          ],
        }),
      }),
    )

    expect(completedHtml).toContain('Disetujui sebagai Final')
    expect(completedHtml).toContain(
      'href="https://signed.example.com/orders/ord-1/delivery_final/des-1/22222222-final.zip"',
    )
    expect(completedHtml).toContain('final.zip')
    expect(completedHtml).not.toContain('Terkunci hingga desain disetujui')
  })

  it('renders OrderReviewPanel star picker for unreviewed Client completed order and read-only card once reviewed', () => {
    const formHtml = renderDeliveriesWithRouter(
      createElement(OrderReviewPanel, {
        orderId: 'ord-1',
        status: 'completed',
        isDesigner: false,
        review: null,
      }),
    )
    expect(formHtml).toContain('Beri 1 bintang')
    expect(formHtml).toContain('Beri 5 bintang')
    expect(formHtml).toContain('Kirim Ulasan')
    expect(formHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const reviewedHtml = renderDeliveriesWithRouter(
      createElement(OrderReviewPanel, {
        orderId: 'ord-1',
        status: 'completed',
        isDesigner: false,
        review: {
          id: 'rev-1',
          orderId: 'ord-1',
          clientId: 'cli-1',
          designerId: 'des-1',
          rating: 4,
          comment: 'Hasil sangat rapi dan komunikasi responsif.',
          createdAt: '2026-11-30T12:00:00.000Z',
        },
      }),
    )
    expect(reviewedHtml).toContain('4 dari 5 bintang')
    expect(reviewedHtml).toContain('Hasil sangat rapi dan komunikasi responsif.')
    expect(reviewedHtml).not.toContain('Kirim Ulasan')
    expect(reviewedHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })

  it('renders Designer extra revision proposal CTA, Client DOKU payment card, and unlocked +1 revision + total escrow release', () => {
    const sampleDelivery = {
      id: 'del-1',
      orderId: 'ord-1',
      versionNumber: 1,
      versionLabel: 'v1',
      previewKeys: ['orders/ord-1/delivery_preview/des-1/11111111-render.webp'],
      signedPreviewUrls: [
        'https://signed.example.com/orders/ord-1/delivery_preview/des-1/11111111-render.webp',
      ],
      finalFileKeys: ['orders/ord-1/delivery_final/des-1/11111111-paket.zip'],
      signedFinalUrls: [],
      designerNotes: 'Render konsep ruang keluarga.',
      isFinalApproved: false,
      createdAt: '2026-11-30T09:00:00.000Z',
    }

    const designerExhaustedHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'designer',
          status: 'delivered',
          revisionsUsed: 2,
          maxRevisions: 2,
          deliveries: [sampleDelivery],
        }),
      }),
    )
    expect(designerExhaustedHtml).toContain('Ajukan Biaya Revisi Tambahan')
    expect(designerExhaustedHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const pendingAddon = {
      id: 'addon-1',
      orderId: 'ord-1',
      designerId: 'des-1',
      price: 150_000,
      notes: 'Penyesuaian pencahayaan plafon',
      status: 'pending' as const,
      expiresAt: '2026-12-01T12:00:00.000Z',
      paidAt: null,
      createdAt: '2026-11-30T12:00:00.000Z',
      updatedAt: '2026-11-30T12:00:00.000Z',
      pendingPaymentInvoiceNumber: 'DSNREV01',
      pendingPaymentUrl: 'https://sandbox.doku.com/checkout/rev-01',
      pendingPaymentExpiresAt: '2026-12-01T12:00:00.000Z',
      pendingPaymentStatus: 'pending' as const,
    }

    const clientPendingAddonHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'delivered',
          revisionsUsed: 2,
          maxRevisions: 2,
          deliveries: [sampleDelivery],
          activeRevisionAddon: pendingAddon,
          revisionAddons: [pendingAddon],
        }),
      }),
    )
    expect(clientPendingAddonHtml).toContain('150.000')
    expect(clientPendingAddonHtml).toContain('Penyesuaian pencahayaan plafon')
    expect(clientPendingAddonHtml).toContain('Bayar Revisi Tambahan')
    expect(clientPendingAddonHtml).toContain('Cek Status Pembayaran')
    expect(clientPendingAddonHtml).toContain('Tolak')
    expect(clientPendingAddonHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const clientUnlockedHtml = renderDeliveriesWithRouter(
      createElement(OrderDeliveriesPanel, {
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'delivered',
          revisionsUsed: 2,
          maxRevisions: 2,
          extraRevisionsGranted: 1,
          offerPrice: 1_000_000,
          paidRevisionAddonsTotal: 150_000,
          deliveries: [sampleDelivery],
        }),
      }),
    )
    expect(clientUnlockedHtml).toContain('2 gratis + 1 berbayar')
    const unlockedRevisionBtn = findButtonTagForLabel(
      clientUnlockedHtml,
      'Minta Revisi',
    )
    expect(unlockedRevisionBtn).not.toContain(' disabled=""')

    const approveBreakdownHtml = renderDeliveriesWithRouter(
      createElement(ApproveDesignDialogBody, {
        offerPrice: 1_150_000,
        baseOfferPrice: 1_000_000,
        paidRevisionAddonsTotal: 150_000,
        errorMessage: null,
        isSubmitting: false,
      }),
    )
    expect(approveBreakdownHtml).toContain('1.150.000')
    expect(approveBreakdownHtml).toContain('150.000')
  })
})

describe('Task 5: Workspace Integration (/orders/$orderId) & Cross-Surface Review Reflection', () => {
  const clientUser = makeSessionUser({ id: 'cli-1', role: 'client' })
  const designerUser = makeSessionUser({ id: 'des-1', role: 'designer' })

  it('mounts OrderDeliveriesPanel and OrderReviewPanel inside OrderDetailView without breaking max-w-4xl layout or existing panels', () => {
    const consultationHtml = renderDeliveriesWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: designerUser,
        data: makeOrderDetailFixture({
          role: 'designer',
          status: 'consultation',
        }),
      }),
    )
    expect(consultationHtml).toContain('max-w-4xl')
    expect(consultationHtml).not.toContain('data-slot="bottom-nav"')
    expect(consultationHtml).toContain('Hasil Desain &amp; Persetujuan')
    expect(consultationHtml).toContain('Mulai Kerjakan')
    expect(consultationHtml).toContain('Brief Card Ruangan')
    expect(consultationHtml).toContain('id="order-chat"')

    const completedHtml = renderDeliveriesWithRouter(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: makeOrderDetailFixture({
          role: 'client',
          status: 'completed',
          deliveries: [
            {
              id: 'del-2',
              orderId: 'ord-1',
              versionNumber: 2,
              versionLabel: 'Final',
              previewKeys: [
                'orders/ord-1/delivery_preview/des-1/22222222-final.webp',
              ],
              signedPreviewUrls: [
                'https://signed.example.com/orders/ord-1/delivery_preview/des-1/22222222-final.webp',
              ],
              finalFileKeys: [
                'orders/ord-1/delivery_final/des-1/22222222-final.zip',
              ],
              signedFinalUrls: [
                'https://signed.example.com/orders/ord-1/delivery_final/des-1/22222222-final.zip',
              ],
              designerNotes: 'Paket gambar kerja lengkap.',
              isFinalApproved: true,
              createdAt: '2026-11-30T10:00:00.000Z',
            },
          ],
          review: null,
        }),
      }),
    )
    expect(completedHtml).toContain('Disetujui sebagai Final')
    expect(completedHtml).toContain(
      'https://signed.example.com/orders/ord-1/delivery_final/des-1/22222222-final.zip',
    )
    expect(completedHtml).toContain('Ulasan &amp; Rating Pesanan')
    expect(completedHtml).toContain('Kirim Ulasan')
  })

  it('propagates submitted completed-order reviews into getPublicDesignerProfileLogic and getExploreDesignersLogic (FR-18b)', async () => {
    const { store, deps } = createFakeDeliveryEnv({ status: 'completed' })
    store.order.completedAt = new Date('2026-11-30T11:00:00.000Z')

    await submitOrderReviewLogic(
      clientUser,
      {
        orderId: 'ord-1',
        rating: 5,
        comment: 'Detail pencahayaan sangat hangat dan fungsional.',
      },
      deps,
    )

    const designerReviews = store.reviews.filter(
      (r) => r.designerId === 'des-1',
    )
    const publicProfile = await getPublicDesignerProfileLogic(
      'prof-1',
      clientUser,
      {
        isDbConfigured: () => true,
        findPublicDesigner: async () => ({
          id: 'prof-1',
          userId: 'des-1',
          name: 'Arunika Studio',
          avatarUrl: null,
          bio: 'Desainer ruang tinggal minimalis.',
          city: 'Jakarta',
          styles: ['Japandi'],
          roomTypes: ['living_room'],
          startingPrice: 3_500_000,
          isAvailable: true,
          lastSeenAt: '2026-11-30T12:00:00.000Z',
        }),
        findPortfolioByDesignerId: async () => [],
        findReviewsByDesignerUserId: async () =>
          designerReviews.map((r) => ({
            id: r.id,
            orderId: r.orderId,
            rating: r.rating,
            comment: r.comment,
            clientName: 'Dina',
            clientAvatarUrl: null,
            roomCategory: 'living_room',
            createdAt: r.createdAt.toISOString(),
          })),
        findClientFavoriteIds: async () => new Set<string>(),
      },
    )

    expect(publicProfile?.averageRating).toBe(5)
    expect(publicProfile?.reviewCount).toBe(1)
    expect(publicProfile?.reviews[0]?.comment).toBe(
      'Detail pencahayaan sangat hangat dan fungsional.',
    )

    const exploreCards = await getExploreDesignersLogic(
      {},
      {
        isDbConfigured: () => true,
        loadSnapshot: async () => ({
          designers: [
            {
              id: 'prof-1',
              userId: 'des-1',
              name: 'Arunika Studio',
              avatarUrl: null,
              bio: 'Desainer ruang tinggal minimalis.',
              city: 'Jakarta',
              startingPrice: 3_500_000,
              styles: ['Japandi'],
              roomTypes: ['living_room'],
              lastSeenAt: new Date('2026-11-30T12:00:00.000Z'),
            },
          ],
          portfolioItems: [],
          reviewStats: [
            {
              designerUserId: 'des-1',
              reviewCount: designerReviews.length,
              averageRating:
                designerReviews.reduce((sum, item) => sum + item.rating, 0) /
                designerReviews.length,
            },
          ],
          favoritePortfolioIds: [],
        }),
      },
    )

    expect(exploreCards).toHaveLength(1)
    expect(exploreCards[0]?.averageRating).toBe(5)
    expect(exploreCards[0]?.reviewCount).toBe(1)
  })
})

describe('Final Review Fix (Important 1)', () => {
  it('routes validation and server failures to visible inline modal errors inside revision and approval dialogs without hiding behind backdrop', async () => {
    const revModalHtml = renderDeliveriesWithRouter(
      createElement(RevisionRequestDialogBody, {
        summaryLabel: 'Revisi terpakai: 0 dari 2',
        revisionNote: 'hai',
        onRevisionNoteChange: () => {},
        errorMessage: 'Catatan revisi minimal 5 karakter.',
        isSubmitting: false,
        onCancel: () => {},
        onSubmit: () => {},
      }),
    )
    expect(revModalHtml).toContain('Catatan revisi minimal 5 karakter.')
    expect(revModalHtml).toContain('data-slot="alert"')

    const appModalHtml = renderDeliveriesWithRouter(
      createElement(ApproveDesignDialogBody, {
        offerPrice: 5_000_000,
        errorMessage: 'Koneksi ke server terputus. Coba ulangi.',
        isSubmitting: false,
      }),
    )
    expect(appModalHtml).toContain('Koneksi ke server terputus. Coba ulangi.')
    expect(appModalHtml).toContain('data-slot="alert"')

    let modalError: string | null = null
    let closed = false
    let clearedNote = false
    await runRevisionModalAction({
      orderId: 'ord-1',
      revisionNote: 'hai',
      isBusy: false,
      submitFn: async () => {
        throw new Error('should not call server on invalid note')
      },
      setModalError: (msg) => {
        modalError = msg
      },
      onCommitted: async () => {
        closed = true
        clearedNote = true
      },
    })
    expect(modalError as string | null).toContain('minimal 5 karakter')
    expect(closed).toBe(false)
    expect(clearedNote).toBe(false)

    // Re-entrancy guard skips duplicate submissions while busy
    let busySubmitCalls = 0
    await runApproveModalAction({
      orderId: 'ord-1',
      deliveryId: 'del-1',
      isBusy: true,
      submitFn: async () => {
        busySubmitCalls += 1
      },
      setModalError: (msg) => {
        modalError = msg
      },
      onCommitted: async () => {},
    })
    expect(busySubmitCalls).toBe(0)

    // Server error during approval surfaces inline in modalError without dismissing modal
    let approveClosed = false
    await runApproveModalAction({
      orderId: 'ord-1',
      deliveryId: 'del-1',
      isBusy: false,
      submitFn: async () => {
        throw new Error('Status pesanan sudah berubah.')
      },
      setModalError: (msg) => {
        modalError = msg
      },
      onCommitted: async () => {
        approveClosed = true
      },
    })
    expect(modalError as string | null).toBe('Status pesanan sudah berubah.')
    expect(approveClosed).toBe(false)
  })
})





