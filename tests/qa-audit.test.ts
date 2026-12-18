import crypto from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterContextProvider,
  createMemoryHistory,
} from '@tanstack/react-router'
import { describe, expect, it } from 'bun:test'
import { getRouter } from '@/router'
import { buildHealthPayload } from '@/routes/api/health'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/components/theme-provider'
import { AppShell } from '@/components/layout/app-shell'
import { LandingNavbar } from '@/components/landing/landing-navbar'
import { HeroSection } from '@/components/landing/hero-section'
import { ExploreView } from '@/components/explore/explore-view'
import { PublicDesignerProfileView } from '@/components/profile/public-designer-profile-view'
import { DesignerProfileView } from '@/components/profile/designer-profile-view'
import { ClientProfileView } from '@/components/profile/client-profile-view'
import { BriefBuilderView } from '@/components/brief/brief-builder-view'
import { RoleOnboardingView } from '@/components/onboarding/role-onboarding-view'
import { OrdersHubView } from '@/components/orders/orders-hub-view'
import { OrderDetailView } from '@/components/orders/order-detail-view'
import { OrderPaymentView } from '@/components/orders/order-payment-view'
import { uploadChatAttachment } from '@/lib/media/chat-upload'
import { uploadDeliveryFinalFile } from '@/lib/media/delivery-upload'
import type { SessionUser } from '@/lib/schema/auth'
import { computeDesignerLedgerSummary } from '@/lib/schema/orders'
import type {
  DesignerProfileSummary,
  PortfolioWorkItem,
} from '@/lib/schema/profile'
import {
  DEV_AUTH_SECRET_PLACEHOLDER,
  getServerEnv,
  validateProductionRuntimeConfig,
} from '@/server/env'
import { isDevEmailPasswordEnabled } from '@/server/auth'
import type { ServerEnv } from '@/server/env'
import { completeOnboardingLogic } from '@/server/services/auth-guard'
import type { StoredUserRecord } from '@/server/services/auth-guard'
import { submitBriefApplicationLogic } from '@/server/services/brief'
import {
  authorizeOrderChatParticipantLogic,
  markOrderChatReadLogic,
  persistOrderChatMessageLogic,
} from '@/server/services/chat'
import type { ChatStoredMessageRecord } from '@/server/services/chat'
import {
  approveOrderDesignLogic,
  requestOrderRevisionLogic,
  startOrderWorkLogic,
  submitDeliveryVersionLogic,
  submitOrderReviewLogic,
} from '@/server/services/deliveries'
import type {
  DeliveryServiceDeps,
  DeliveryTx,
  LockedOrderForDelivery,
  StoredDeliveryRecord,
  StoredReviewRecord,
} from '@/server/services/deliveries'
import { verifyDokuWebhook } from '@/server/services/doku'
import {
  getClientFavoritesLogic,
  getExploreDesignersLogic,
  getExplorePageDataLogic,
} from '@/server/services/explore'
import {
  getPrivateAssetUrlLogic,
  requestUploadUrlLogic,
} from '@/server/services/media'
import {
  OrderError,
  acceptOfferLogic,
  cancelOrderLogic,
  declineOrderLogic,
  getOrderDetailLogic,
  getOrdersHubLogic,
  rejectOfferLogic,
  sendOfferLogic,
} from '@/server/services/orders'
import type {
  DetailSnapshot,
  HubSnapshot,
  OrderMutationTx,
  StoredOfferState,
  StoredOrderState,
} from '@/server/services/orders'
import {
  createOrReuseOrderPaymentLogic,
  processDokuWebhookLogic,
} from '@/server/services/payments'
import type {
  PaymentTx,
  StoredPaymentRecord,
} from '@/server/services/payments'
import {
  createPortfolioItemLogic,
  getPublicDesignerProfileLogic,
  toggleFavoriteLogic,
  updateDesignerProfileLogic,
} from '@/server/services/profile'
import { createChatRoomHub } from '@/server/ws/chat-room-hub'
import { isAllowedWsOrigin } from '@/server/ws/order-chat'
import type { WsServerEvent } from '@/lib/schema/chat'
import type { LedgerEntryType, RoomCategory } from '@/lib/schema/domain'

type OklchTuple = readonly [number, number, number]

function parseOklchVariables(blockText: string): Record<string, OklchTuple> {
  const vars: Record<string, OklchTuple> = {}
  const regex =
    /--([a-z0-9-]+)\s*:\s*oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)/gi
  for (const match of blockText.matchAll(regex)) {
    const name = match[1]
    const l = Number(match[2])
    const c = Number(match[3])
    const h = Number(match[4])
    if (name && Number.isFinite(l) && Number.isFinite(c) && Number.isFinite(h)) {
      vars[name] = [l, c, h]
    }
  }
  return vars
}

function oklchToLinearSrgb(tuple: OklchTuple): readonly [number, number, number] {
  const [L, C, hDeg] = tuple
  const h = (hDeg * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bOut = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return [
    Math.max(0, Math.min(1, r)),
    Math.max(0, Math.min(1, g)),
    Math.max(0, Math.min(1, bOut)),
  ]
}

function contrastRatio(fg: OklchTuple, bg: OklchTuple): number {
  const relLum = (c: OklchTuple) => {
    const [r, g, b] = oklchToLinearSrgb(c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const l1 = relLum(fg)
  const l2 = relLum(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function compositeOverSrgb(
  fg: OklchTuple,
  alpha: number,
  bg: OklchTuple,
): number {
  const linearToSrgb = (c: number) =>
    c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  const srgbToLinear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4

  const fgLin = oklchToLinearSrgb(fg)
  const bgLin = oklchToLinearSrgb(bg)
  const blended = fgLin.map((f, i) => {
    const fSrgb = linearToSrgb(f)
    const bSrgb = linearToSrgb(bgLin[i] ?? 0)
    return srgbToLinear(alpha * fSrgb + (1 - alpha) * bSrgb)
  })
  return (
    0.2126 * (blended[0] ?? 0) +
    0.7152 * (blended[1] ?? 0) +
    0.0722 * (blended[2] ?? 0)
  )
}

function compositeContrastRatio(params: {
  fg: OklchTuple
  fgAlpha?: number
  bg: OklchTuple
  bgTint?: OklchTuple
  bgTintAlpha?: number
}): number {
  const relLum = (c: OklchTuple) => {
    const [r, g, b] = oklchToLinearSrgb(c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const bgLum =
    params.bgTint && params.bgTintAlpha
      ? compositeOverSrgb(params.bgTint, params.bgTintAlpha, params.bg)
      : relLum(params.bg)
  const fgLum =
    params.fgAlpha !== undefined && params.fgAlpha < 1
      ? compositeOverSrgb(params.fg, params.fgAlpha, params.bg)
      : relLum(params.fg)
  return (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05)
}

function renderWithAppProviders(node: ReturnType<typeof createElement>): string {
  const router = getRouter()
  router.update({
    ...router.options,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return renderToStaticMarkup(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterContextProvider, {
        router,
        children: createElement(ThemeProvider, {
          defaultTheme: 'light',
          storageKey: 'ruang-desain-theme',
          children: createElement(TooltipProvider, {
            children: node,
          }),
        }),
      }),
    }),
  )
}

describe('Task 1: Light & Dark Mode Contrast Audit & Cross-Route Responsive Geometry', () => {
  it('enforces WCAG AA (>= 4.5:1) contrast across Light (:root) and Dark (.dark) OKLCH tokens in src/styles.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
    const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/)
    const darkMatch = css.match(/\.dark\s*\{([\s\S]*?)\n\}/)
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    const light = parseOklchVariables(rootMatch?.[1] ?? '')
    const dark = parseOklchVariables(darkMatch?.[1] ?? '')

    const pairsToVerify: Array<[string, OklchTuple | undefined, OklchTuple | undefined]> = [
      ['Light foreground on background', light.foreground, light.background],
      ['Light foreground on card', light.foreground, light.card],
      ['Light foreground on muted', light.foreground, light.muted],
      ['Light muted-foreground on background', light['muted-foreground'], light.background],
      ['Light muted-foreground on card', light['muted-foreground'], light.card],
      ['Light muted-foreground on muted', light['muted-foreground'], light.muted],
      ['Light terracotta on background', light.terracotta, light.background],
      ['Light terracotta on card', light.terracotta, light.card],
      ['Light terracotta on muted', light.terracotta, light.muted],
      ['Light destructive on card', light.destructive, light.card],
      ['Light primary-foreground on primary', light['primary-foreground'], light.primary],
      ['Dark foreground on background', dark.foreground, dark.background],
      ['Dark foreground on card', dark.foreground, dark.card],
      ['Dark muted-foreground on background', dark['muted-foreground'], dark.background],
      ['Dark muted-foreground on card', dark['muted-foreground'], dark.card],
      ['Dark muted-foreground on muted', dark['muted-foreground'], dark.muted],
      ['Dark terracotta on background', dark.terracotta, dark.background],
      ['Dark terracotta on card', dark.terracotta, dark.card],
      ['Dark terracotta on muted', dark.terracotta, dark.muted],
      ['Dark destructive on card', dark.destructive, dark.card],
      ['Dark primary-foreground on primary', dark['primary-foreground'], dark.primary],
    ]

    for (const [label, fg, bg] of pairsToVerify) {
      expect(fg, `${label}: missing foreground token`).toBeDefined()
      expect(bg, `${label}: missing background token`).toBeDefined()
      const ratio = contrastRatio(fg as OklchTuple, bg as OklchTuple)
      expect(ratio, `${label} ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('uses high-contrast inactive TabsTrigger labels and wraps mobile 360px explore TabsList cleanly', () => {
    const tabsSource = readFileSync(
      resolve(process.cwd(), 'src/components/ui/tabs.tsx'),
      'utf8',
    )
    expect(tabsSource).not.toContain('text-foreground/60')
    expect(tabsSource).toContain('text-muted-foreground')

    const filterBarSource = readFileSync(
      resolve(process.cwd(), 'src/components/explore/explore-filter-bar.tsx'),
      'utf8',
    )
    expect(filterBarSource).toContain('overflow-x-auto')
  })

  it('renders all primary marketplace pages with valid desktop/mobile container geometry, strict nav rules, zero asChild, and zero emojis', () => {
    const clientUser: SessionUser = {
      id: 'cli-1',
      name: 'Sinta Wijaya',
      email: 'sinta@ruangdesain.id',
      image: null,
      role: 'client',
    }
    const designerUser: SessionUser = {
      id: 'des-1',
      name: 'Arunika Studio',
      email: 'arunika@ruangdesain.id',
      image: null,
      role: 'designer',
    }

    const landingHtml = renderWithAppProviders(
      createElement('div', null, [
        createElement(LandingNavbar, { key: 'nav' }),
        createElement(HeroSection, { key: 'hero' }),
      ]),
    )
    expect(landingHtml).not.toContain('data-slot="bottom-navigation"')
    expect(landingHtml).not.toContain('asChild')
    expect(landingHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const exploreHtml = renderWithAppProviders(
      createElement(ExploreView, {
        viewer: clientUser,
        onUpdateSearch: () => {},
        data: {
          tab: 'designers',
          filters: {},
          designers: [],
          inspirations: [],
          favorites: [],
          availableCities: ['Jakarta'],
          availableStyles: ['Japandi'],
          favoritesRequiresAuth: false,
        },
      }),
    )
    expect(exploreHtml).toContain('max-w-7xl')
    expect(exploreHtml).toContain('data-slot="bottom-navigation"')
    expect(exploreHtml).toContain('Cari')
    expect(exploreHtml).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)

    const publicProfileHtml = renderWithAppProviders(
      createElement(PublicDesignerProfileView, {
        designerId: 'prof-1',
        viewer: clientUser,
        data: {
          profile: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            bio: 'Studio arsitektur & interior tropis.',
            city: 'Jakarta',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            startingPrice: 3_500_000,
            lastSeenAt: null,
          },
          portfolioItems: [],
          reviews: [],
          averageRating: null,
          reviewCount: 0,
        },
      }),
    )
    expect(publicProfileHtml).toContain('max-w-7xl')
    expect(publicProfileHtml).not.toContain('data-slot="bottom-navigation"')

    const onboardingHtml = renderWithAppProviders(
      createElement(AppShell, {
        user: { ...clientUser, role: null },
        pathname: '/onboarding',
        maxWidth: 'focused',
        children: createElement(RoleOnboardingView, {
          user: { ...clientUser, role: null },
          initialIntent: null,
        }),
      }),
    )
    expect(onboardingHtml).toContain('max-w-4xl')
    expect(onboardingHtml).not.toContain('data-slot="bottom-navigation"')

    const briefHtml = renderWithAppProviders(
      createElement(BriefBuilderView, {
        designerId: 'prof-1',
        viewer: clientUser,
        data: {
          designer: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            city: 'Jakarta',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            lastSeenAt: null,
          },
          savedFavorites: [],
        },
      }),
    )
    expect(briefHtml).toContain('max-w-4xl')
    expect(briefHtml).not.toContain('data-slot="bottom-navigation"')

    const designerOrdersHtml = renderWithAppProviders(
      createElement(OrdersHubView, {
        viewer: designerUser,
        data: {
          role: 'designer',
          items: [],
          ledger: { inEscrowBalance: 0, availableBalance: 0 },
        },
      }),
    )
    expect(designerOrdersHtml).toContain('max-w-4xl')
    expect(designerOrdersHtml).toContain('data-slot="bottom-navigation"')
    const navMatch = designerOrdersHtml.match(
      /aria-label="Navigasi utama"[\s\S]*?<\/div>/,
    )
    expect(navMatch?.[0] ?? '').not.toContain('>Cari<')
    expect(navMatch?.[0] ?? '').not.toContain('Favorit')

    const designerProfileHtml = renderWithAppProviders(
      createElement(DesignerProfileView, {
        data: {
          role: 'designer',
          user: designerUser,
          profile: {
            id: 'prof-1',
            userId: 'des-1',
            name: 'Arunika Studio',
            avatarUrl: null,
            bio: 'Interior minimalis.',
            city: 'Bandung',
            styles: ['Japandi'],
            roomTypes: ['living_room'],
            startingPrice: 3_500_000,
            lastSeenAt: null,
          },
          portfolioItems: [],
          reviews: [],
          averageRating: null,
          reviewCount: 0,
        },
      }),
    )
    expect(designerProfileHtml).toContain('max-w-4xl')
    expect(designerProfileHtml).toContain('data-slot="bottom-navigation"')

    const clientProfileHtml = renderWithAppProviders(
      createElement(ClientProfileView, {
        data: {
          role: 'client',
          user: clientUser,
          favoritesCount: 3,
        },
      }),
    )
    expect(clientProfileHtml).toContain('max-w-4xl')
    expect(clientProfileHtml).toContain('data-slot="bottom-navigation"')

    const detailHtml = renderWithAppProviders(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: null,
      }),
    )
    expect(detailHtml).toContain('max-w-4xl')
    expect(detailHtml).not.toContain('data-slot="bottom-navigation"')

    const paymentHtml = renderWithAppProviders(
      createElement(OrderPaymentView, {
        orderId: 'ord-1',
        viewer: clientUser,
        initialSummary: null,
        returnedFromDoku: false,
      }),
    )
    expect(paymentHtml).toContain('max-w-4xl')
    expect(paymentHtml).not.toContain('data-slot="bottom-navigation"')
  })
})

function buildDeliveryOrderFixture(
  overrides?: Partial<LockedOrderForDelivery>,
): LockedOrderForDelivery {
  const now = new Date('2026-11-30T10:00:00.000Z')
  return {
    id: 'ord-hard-1',
    clientId: 'cli-1',
    clientName: 'Sinta Wijaya',
    designerId: 'des-1',
    designerName: 'Arunika Studio',
    status: 'delivered',
    activeOfferId: 'off-1',
    activeOffer: {
      id: 'off-1',
      orderId: 'ord-hard-1',
      designerId: 'des-1',
      price: 5_000_000,
      durationDays: 5,
      deliverables: ['Denah 2D', 'Render 3D'],
      maxRevisions: 2,
      status: 'accepted',
      expiresAt: new Date('2026-12-05T10:00:00.000Z'),
      createdAt: now,
    },
    workStartedAt: now,
    deadlineAt: new Date('2026-12-05T10:00:00.000Z'),
    paymentExpiresAt: null,
    completedAt: null,
    revisionsUsed: 0,
    extraRevisionsGranted: 0,
    paidRevisionAddonsTotal: 0,
    paymentReceivedAmount: 5_000_000,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('Task 2: Upload Hardening & End-to-End Lifecycle Chain', () => {
  it('rejects inconsistent escrow sum in approveOrderDesignLogic and maps Drizzle cause 23505 to 409 CONFLICT', async () => {
    const mismatchedOrder = buildDeliveryOrderFixture({
      paymentReceivedAmount: 1_000_000,
    })
    const sampleDelivery: StoredDeliveryRecord = {
      id: 'del-1',
      orderId: mismatchedOrder.id,
      versionNumber: 1,
      versionLabel: 'Final',
      previewUrls: ['orders/ord-hard-1/delivery_preview/des-1/v1.webp'],
      finalFileKeys: ['orders/ord-hard-1/delivery_final/des-1/final.pdf'],
      designerNotes: 'Final upload',
      isFinalApproved: false,
      createdAt: new Date('2026-11-30T11:00:00.000Z'),
    }

    const clientUser: SessionUser = {
      id: 'cli-1',
      name: 'Sinta Wijaya',
      email: 'sinta@ruangdesain.id',
      image: null,
      role: 'client',
    }

    const baseTx: DeliveryTx = {
      findLockedOrderById: async () => ({ ...mismatchedOrder }),
      listOrderDeliveries: async () => [sampleDelivery],
      markOrderInProgress: async () => true,
      insertDeliveryAndMarkDelivered: async () => sampleDelivery,
      incrementRevisionAndInsertNote: async () => {
        throw new Error('unexpected')
      },
      approveOrderDesignInTx: async () => {},
      findReviewByOrderId: async () => null,
      insertOrderReview: async () => {
        throw new Error('unexpected')
      },
    }

    let approveErr: unknown = null
    try {
      await approveOrderDesignLogic(
        clientUser,
        { orderId: mismatchedOrder.id },
        {
          isDbConfigured: () => true,
          runInTransaction: async (cb) => cb(baseTx),
          now: () => new Date('2026-11-30T12:00:00.000Z'),
        },
      )
    } catch (err) {
      approveErr = err
    }
    expect(approveErr).toBeInstanceOf(OrderError)
    expect((approveErr as OrderError).statusCode).toBe(409)

    const completedOrder = buildDeliveryOrderFixture({ status: 'completed' })
    const wrappedPgError = Object.assign(
      new Error('Failed query: insert into "reviews"...'),
      {
        cause: {
          code: '23505',
          constraint: 'reviews_order_uidx',
        },
      },
    )

    let reviewErr: unknown = null
    try {
      await submitOrderReviewLogic(
        clientUser,
        { orderId: completedOrder.id, rating: 5, comment: 'Sangat puas' },
        {
          isDbConfigured: () => true,
          runInTransaction: async (cb) =>
            cb({
              ...baseTx,
              findLockedOrderById: async () => ({ ...completedOrder }),
              findReviewByOrderId: async () => null,
              insertOrderReview: async () => {
                throw wrappedPgError
              },
            }),
          now: () => new Date('2026-11-30T12:00:00.000Z'),
        },
      )
    } catch (err) {
      reviewErr = err
    }
    expect(reviewErr).toBeInstanceOf(OrderError)
    expect((reviewErr as OrderError).statusCode).toBe(409)
  })

  it('normalizes .zip uploads reported as empty or application/octet-stream while rejecting dangerous .exe and .svg', async () => {
    const requestedMimes: string[] = []
    const stubSignPut = async (input: {
      purpose: string
      orderId: string
      fileName: string
      mimeType: string
      sizeBytes: number
    }) => {
      requestedMimes.push(`${input.purpose}:${input.mimeType}`)
      return {
        uploadUrl: 'https://r2.example.test/presigned-put',
        objectKey: `orders/${input.orderId}/${input.purpose}/u-1/${input.fileName}`,
      }
    }
    const stubPutBlob = async () => {}

    const emptyZipFinal = new File([new Uint8Array([80, 75, 3, 4])], 'paket-akhir.zip', {
      type: '',
    })
    const finalResult = await uploadDeliveryFinalFile({
      orderId: 'ord-1',
      file: emptyZipFinal,
      deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
    })
    expect(finalResult.mimeType).toBe('application/zip')

    const octetZipChat = new File([new Uint8Array([80, 75, 3, 4])], 'referensi.ZIP', {
      type: 'application/octet-stream',
    })
    const chatResult = await uploadChatAttachment({
      orderId: 'ord-1',
      file: octetZipChat,
      kind: 'file',
      deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
    })
    expect(chatResult.attachmentMime).toBe('application/zip')
    expect(requestedMimes).toEqual([
      'delivery_final:application/zip',
      'chat_file:application/zip',
    ])

    const malwareExe = new File([new Uint8Array([77, 90])], 'malware.exe', {
      type: 'application/octet-stream',
    })
    const vectorSvg = new File(['<svg></svg>'], 'vector.svg', {
      type: 'image/svg+xml',
    })
    const sneakySvg = new File(['<svg></svg>'], 'vector.svg', {
      type: 'application/octet-stream',
    })

    await expect(
      uploadDeliveryFinalFile({
        orderId: 'ord-1',
        file: malwareExe,
        deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
      }),
    ).rejects.toThrow()
    await expect(
      uploadChatAttachment({
        orderId: 'ord-1',
        file: malwareExe,
        kind: 'file',
        deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
      }),
    ).rejects.toThrow()
    await expect(
      uploadDeliveryFinalFile({
        orderId: 'ord-1',
        file: vectorSvg,
        deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
      }),
    ).rejects.toThrow()
    await expect(
      uploadChatAttachment({
        orderId: 'ord-1',
        file: sneakySvg,
        kind: 'file',
        deps: { requestUploadUrl: stubSignPut, putBlobToR2: stubPutBlob },
      }),
    ).rejects.toThrow()
  })

  it('executes the complete end-to-end marketplace lifecycle over one shared stateful store', async () => {
    let seq = 1
    let currentTime = new Date('2026-11-30T08:00:00.000Z')
    const advanceClock = (minutes: number) => {
      currentTime = new Date(currentTime.getTime() + minutes * 60_000)
      return currentTime
    }
    const now = () => currentTime

    const dokuEnv = {
      DOKU_CLIENT_ID: 'BRN-E2E-1234',
      DOKU_SECRET_KEY: 'SK-E2E-supersecret-key',
      DOKU_IS_PRODUCTION: false,
      DOKU_NOTIFICATION_PATH: '/api/payments/webhook/doku',
      BETTER_AUTH_URL: 'https://ruangdesain.id',
    } as const

    const users = new Map<string, StoredUserRecord>([
      [
        'des-user-1',
        {
          id: 'des-user-1',
          name: 'Nadia Kusuma',
          email: 'nadia@arunika.id',
          image: null,
          role: null,
        },
      ],
      [
        'cli-user-1',
        {
          id: 'cli-user-1',
          name: 'Bima Pratama',
          email: 'bima@klien.id',
          image: null,
          role: null,
        },
      ],
    ])
    const profiles = new Map<string, DesignerProfileSummary>()
    const portfolio: PortfolioWorkItem[] = []
    const favorites = new Set<string>()
    const briefs = new Map<
      string,
      {
        id: string
        clientId: string
        designerUserId: string
        roomCategory: RoomCategory
        lengthM: number
        widthM: number
        ceilingHeightM: number
        floorAreaM2: number
        roomPhotoKeys: string[]
        sketchKey: string | null
        stylePreference: string
        budgetMin: number | null
        budgetMax: number | null
        constraintsNotes: string | null
        inspirationUrls: string[]
        createdAt: Date
      }
    >()
    const orders = new Map<string, StoredOrderState>()
    const offers = new Map<string, StoredOfferState>()
    const payments = new Map<string, StoredPaymentRecord>()
    const ledgerEntries: Array<{
      id: string
      orderId: string
      designerId: string
      entryType: LedgerEntryType
      amount: number
      notes: string
      createdAt: Date
    }> = []
    const messages: ChatStoredMessageRecord[] = []
    const deliveries: StoredDeliveryRecord[] = []
    const reviews: StoredReviewRecord[] = []

    const roomHub = createChatRoomHub()
    const clientWsEvents: WsServerEvent[] = []
    const designerWsEvents: WsServerEvent[] = []

    const onboardingDeps = {
      findUserById: async (userId: string) => users.get(userId) ?? null,
      claimRoleOnce: async (
        userId: string,
        role: 'client' | 'designer',
      ) => {
        const rec = users.get(userId)
        if (!rec || rec.role !== null) return null
        const updated = { ...rec, role }
        users.set(userId, updated)
        return updated
      },
      ensureDesignerProfile: async (userId: string, ts: Date) => {
        const rec = users.get(userId)!
        if (![...profiles.values()].some((p) => p.userId === userId)) {
          const profId = `prof-${seq++}`
          profiles.set(profId, {
            id: profId,
            userId,
            name: rec.name,
            avatarUrl: rec.image,
            bio: null,
            city: null,
            startingPrice: null,
            styles: [],
            roomTypes: [],
            lastSeenAt: ts.toISOString(),
          })
        }
      },
      now,
    }

    // 1. Onboarding Designer & Client
    const designerOnboarding = await completeOnboardingLogic(
      { userId: 'des-user-1', role: 'designer' },
      onboardingDeps,
    )
    const clientOnboarding = await completeOnboardingLogic(
      { userId: 'cli-user-1', role: 'client' },
      onboardingDeps,
    )
    const designerUser = designerOnboarding.user
    const clientUser = clientOnboarding.user
    expect(designerUser.role).toBe('designer')
    expect(clientUser.role).toBe('client')

    // 2. Designer saves studio profile & creates 1 portfolio work
    const ensureDesignerProfile = async (
      u: SessionUser,
    ): Promise<DesignerProfileSummary> => {
      const existing = [...profiles.values()].find((p) => p.userId === u.id)
      if (!existing) throw new Error('missing designer profile')
      return existing
    }

    const savedProfile = await updateDesignerProfileLogic(
      designerUser,
      {
        bio: 'Desainer interior residensial bergaya Japandi hangat.',
        city: 'Jakarta Selatan',
        startingPrice: 3_500_000,
        styles: ['Japandi', 'Warm Minimalist'],
        roomTypes: ['living_room', 'bedroom'],
      },
      {
        ensureDesignerProfile,
        saveProfile: async (profileId, input, ts) => {
          const current = profiles.get(profileId)!
          const updated: DesignerProfileSummary = {
            ...current,
            bio: input.bio ?? null,
            city: input.city ?? null,
            startingPrice: input.startingPrice ?? null,
            styles: [...input.styles],
            roomTypes: [...input.roomTypes],
            lastSeenAt: ts.toISOString(),
          }
          profiles.set(profileId, updated)
          return updated
        },
        now,
      },
    )
    expect(savedProfile.city).toBe('Jakarta Selatan')

    const createdWork = await createPortfolioItemLogic(
      designerUser,
      {
        title: 'Ruang Keluarga Kemang',
        description: 'Sentuhan oak alami dan pencahayaan indirect hangat.',
        imageUrl: 'https://cdn.ruangdesain.id/portfolio/des-user-1/kemang.webp',
        category: 'living_room',
        completionYear: 2026,
        isCover: true,
        sortOrder: 0,
      },
      {
        ensureDesignerProfile,
        listPortfolioForDesigner: async (profileId) =>
          portfolio
            .filter((item) => item.designerId === profileId)
            .map((item) => ({
              id: item.id,
              sortOrder: item.sortOrder,
              isCover: item.isCover,
            })),
        clearCoverForDesigner: async (profileId) => {
          for (const item of portfolio) {
            if (item.designerId === profileId) item.isCover = false
          }
        },
        insertPortfolioItem: async (values) => {
          const item: PortfolioWorkItem = {
            id: `work-${seq++}`,
            designerId: values.designerId,
            title: values.title,
            description: values.description,
            imageUrl: values.imageUrl,
            category: values.category,
            completionYear: values.completionYear,
            isCover: values.isCover,
            sortOrder: values.sortOrder,
            isFavorited: false,
            createdAt: now().toISOString(),
          }
          portfolio.push(item)
          return item
        },
      },
    )
    expect(createdWork.isCover).toBe(true)

    // 3. Client bookmarks inspiration on Explore & verifies Explore feed
    const favToggle = await toggleFavoriteLogic(
      clientUser,
      { portfolioItemId: createdWork.id },
      {
        portfolioExists: async (id) => portfolio.some((w) => w.id === id),
        hasFavorite: async (userId, workId) =>
          favorites.has(`${userId}:${workId}`),
        insertFavorite: async (userId, workId) => {
          favorites.add(`${userId}:${workId}`)
        },
        deleteFavorite: async (userId, workId) => {
          favorites.delete(`${userId}:${workId}`)
        },
      },
    )
    expect(favToggle.favorited).toBe(true)

    const exploreDeps = {
      isDbConfigured: () => true,
      now,
      loadSnapshot: async (viewerClientId: string | null) => {
        const designerList = [...profiles.values()]
        return {
          designers: designerList.map((p) => ({
            id: p.id,
            userId: p.userId,
            name: p.name,
            avatarUrl: p.avatarUrl,
            bio: p.bio,
            city: p.city,
            startingPrice: p.startingPrice,
            styles: p.styles,
            roomTypes: p.roomTypes,
            lastSeenAt: p.lastSeenAt,
          })),
          portfolioItems: portfolio.map((w) => ({
            id: w.id,
            designerId: w.designerId,
            title: w.title,
            description: w.description,
            imageUrl: w.imageUrl,
            category: w.category,
            completionYear: w.completionYear,
            isCover: w.isCover,
            sortOrder: w.sortOrder,
            createdAt: w.createdAt,
          })),
          reviewStats: designerList.map((p) => {
            const designerRevs = reviews.filter((r) => r.designerId === p.userId)
            const avg =
              designerRevs.length > 0
                ? designerRevs.reduce((s, r) => s + r.rating, 0) /
                  designerRevs.length
                : null
            return {
              designerUserId: p.userId,
              reviewCount: designerRevs.length,
              averageRating: avg,
            }
          }),
          favoritePortfolioIds: viewerClientId
            ? [...favorites]
                .filter((k) => k.startsWith(`${viewerClientId}:`))
                .map((k) => k.split(':')[1] ?? '')
            : [],
        }
      },
    }

    const exploreFeed = await getExplorePageDataLogic(
      { tab: 'inspirations' },
      clientUser,
      exploreDeps,
    )
    expect(exploreFeed.inspirations).toHaveLength(1)
    expect(exploreFeed.inspirations[0]?.isFavorited).toBe(true)
    expect(exploreFeed.favorites).toHaveLength(1)

    // 4. Client submits 3-step Spatial Brief -> Order enters 'applied'
    const briefSubmission = await submitBriefApplicationLogic(
      clientUser,
      {
        designerId: savedProfile.id,
        roomCategory: 'living_room',
        lengthM: 5.5,
        widthM: 4.0,
        ceilingHeightM: 3.1,
        roomPhotoKeys: [
          `briefs/${clientUser.id}/foto-1.webp`,
          `briefs/${clientUser.id}/foto-2.webp`,
        ],
        sketchKey: `briefs/${clientUser.id}/denah.pdf`,
        stylePreference: 'Japandi Hangat',
        budgetMin: 3_000_000,
        budgetMax: 6_000_000,
        constraintsNotes: 'Pertahankan jendela menghadap taman.',
        inspirationUrls: [createdWork.imageUrl],
      },
      {
        isDbConfigured: () => true,
        findTargetDesigner: async (profId) => {
          const p = profiles.get(profId)
          if (!p) return null
          return {
            id: p.id,
            userId: p.userId,
            name: p.name,
            avatarUrl: p.avatarUrl,
            city: p.city,
            styles: p.styles,
            roomTypes: p.roomTypes,
            lastSeenAt: p.lastSeenAt,
          }
        },
        createBriefAndOrder: async (payload) => {
          const ts = now()
          const briefId = `brf-${seq++}`
          const orderId = `ord-${seq++}`
          briefs.set(briefId, {
            id: briefId,
            clientId: payload.clientId,
            designerUserId: payload.designerUserId,
            roomCategory: payload.roomCategory,
            lengthM: Number(payload.lengthM),
            widthM: Number(payload.widthM),
            ceilingHeightM: Number(payload.ceilingHeightM),
            floorAreaM2: Number(payload.floorAreaM2),
            roomPhotoKeys: payload.roomPhotos,
            sketchKey: payload.sketchUrl,
            stylePreference: payload.stylePreference,
            budgetMin: payload.budgetMin,
            budgetMax: payload.budgetMax,
            constraintsNotes: payload.constraintsNotes,
            inspirationUrls: payload.inspirationUrls,
            createdAt: ts,
          })
          orders.set(orderId, {
            id: orderId,
            briefId,
            clientId: payload.clientId,
            designerId: payload.designerUserId,
            status: 'applied',
            declineReason: null,
            activeOfferId: null,
            workStartedAt: null,
            deadlineAt: null,
            paymentExpiresAt: null,
            completedAt: null,
            revisionsUsed: 0,
            createdAt: ts,
            updatedAt: ts,
          })
          return { briefId, orderId }
        },
      },
    )
    expect(briefSubmission.status).toBe('applied')
    const orderId = briefSubmission.orderId

    // 5. Pre-payment Chat exchange + read receipt + live WS broadcast
    roomHub.join(orderId, clientUser.id, {
      id: 'ws-cli-1',
      sendText: (txt) => clientWsEvents.push(JSON.parse(txt) as WsServerEvent),
    })
    roomHub.join(orderId, designerUser.id, {
      id: 'ws-des-1',
      sendText: (txt) => designerWsEvents.push(JSON.parse(txt) as WsServerEvent),
    })

    const chatDeps = {
      isDbConfigured: () => true,
      loadOrderParticipant: async (oid: string) => {
        const o = orders.get(oid)
        if (!o) return null
        const activeOffer = o.activeOfferId ? offers.get(o.activeOfferId) : null
        return {
          id: o.id,
          clientId: o.clientId,
          clientName: clientUser.name,
          clientAvatarUrl: null,
          designerId: o.designerId,
          designerName: designerUser.name,
          designerAvatarUrl: null,
          designerLastSeenAt: null,
          status: o.status,
          activeOfferExpiresAt: activeOffer?.expiresAt
            ? new Date(activeOffer.expiresAt)
            : null,
          paymentExpiresAt: o.paymentExpiresAt ? new Date(o.paymentExpiresAt) : null,
          createdAt: new Date(o.createdAt),
          updatedAt: new Date(o.updatedAt),
        }
      },
      insertMessage: async (data: {
        orderId: string
        senderId: string
        messageType: 'text' | 'image' | 'file'
        content: string
        attachmentKey: string | null
        attachmentName: string | null
        attachmentMime: string | null
        attachmentSize: number | null
        createdAt: Date
      }): Promise<ChatStoredMessageRecord> => {
        const rec: ChatStoredMessageRecord = {
          id: `msg-${seq++}`,
          orderId: data.orderId,
          senderId: data.senderId,
          messageType: data.messageType,
          content: data.content,
          attachmentKey: data.attachmentKey,
          attachmentName: data.attachmentName,
          attachmentMime: data.attachmentMime,
          attachmentSize: data.attachmentSize,
          readAt: null,
          createdAt: data.createdAt,
        }
        messages.push(rec)
        return rec
      },
      markUnreadMessagesAsRead: async (
        oid: string,
        readerUserId: string,
        readAt: Date,
      ) => {
        const updatedIds: string[] = []
        for (const msg of messages) {
          if (
            msg.orderId === oid &&
            msg.senderId !== readerUserId &&
            msg.readAt === null
          ) {
            msg.readAt = readAt
            updatedIds.push(msg.id)
          }
        }
        return updatedIds
      },
      touchDesignerLastSeen: async () => {},
      isR2Configured: () => false,
      roomHub,
      now,
    }

    advanceClock(5)
    const sentChat = await persistOrderChatMessageLogic(
      clientUser,
      {
        orderId,
        messageType: 'text',
        content: 'Halo Kak Nadia, apakah sofa existing bisa dipertahankan?',
      },
      chatDeps,
    )
    expect(sentChat.deliveryStatus).toBe('sent')
    expect(
      designerWsEvents.some(
        (ev) => ev.type === 'message_new' && ev.message.id === sentChat.id,
      ),
    ).toBe(true)

    advanceClock(1)
    const readRes = await markOrderChatReadLogic(
      designerUser,
      { orderId },
      chatDeps,
    )
    expect(readRes.messageIds).toContain(sentChat.id)
    expect(
      clientWsEvents.some(
        (ev) =>
          ev.type === 'read_receipt' && ev.messageIds.includes(sentChat.id),
      ),
    ).toBe(true)

    // 6. Designer quotes offer -> Client accepts -> 'awaiting_payment'
    const makeOrderMutationTx = (): OrderMutationTx => ({
      findLockedOrder: async (oid) => {
        const o = orders.get(oid)
        return o ? { ...o } : null
      },
      findOfferById: async (offId) => {
        const off = offers.get(offId)
        return off ? { ...off } : null
      },
      markExpired: async () => {},
      supersedePendingOffers: async (oid) => {
        for (const off of offers.values()) {
          if (off.orderId === oid && off.status === 'pending') {
            off.status = 'superseded'
          }
        }
      },
      insertOffer: async (data) => {
        const off: StoredOfferState = {
          id: `off-${seq++}`,
          orderId: data.orderId,
          designerId: data.designerId,
          price: data.price,
          durationDays: data.durationDays,
          deliverables: [...data.deliverables],
          maxRevisions: data.maxRevisions,
          status: 'pending',
          expiresAt: data.expiresAt,
          createdAt: now(),
        }
        offers.set(off.id, off)
        return { ...off }
      },
      updateOfferStatus: async (offId, status) => {
        const off = offers.get(offId)
        if (off) off.status = status
      },
      updateOrderState: async (oid, patch) => {
        const current = orders.get(oid)!
        orders.set(oid, {
          ...current,
          status: patch.status,
          activeOfferId:
            patch.activeOfferId !== undefined
              ? patch.activeOfferId
              : current.activeOfferId,
          declineReason:
            patch.declineReason !== undefined
              ? patch.declineReason
              : current.declineReason,
          paymentExpiresAt:
            patch.paymentExpiresAt !== undefined
              ? patch.paymentExpiresAt
              : current.paymentExpiresAt,
          updatedAt: patch.updatedAt,
        })
      },
    })

    const orderMutationDeps = {
      isDbConfigured: () => true,
      runInTransaction: async <T>(cb: (tx: OrderMutationTx) => Promise<T>) =>
        cb(makeOrderMutationTx()),
      now,
    }

    advanceClock(5)
    const sentOffer = await sendOfferLogic(
      designerUser,
      {
        orderId,
        price: 5_000_000,
        durationDays: 7,
        deliverables: ['Denah 2D Lengkap', 'Render 3D Fotorealistik', 'Daftar Palet Material'],
        maxRevisions: 2,
      },
      orderMutationDeps,
    )
    expect(orders.get(orderId)?.status).toBe('offered')

    advanceClock(2)
    const acceptedOffer = await acceptOfferLogic(
      clientUser,
      { orderId, offerId: sentOffer.id },
      orderMutationDeps,
    )
    expect(acceptedOffer.status).toBe('awaiting_payment')

    // 7. DOKU Checkout creation & HMAC-SHA256 webhook settlement -> 'consultation' & ledger +5_000_000
    const makePaymentTx = (): PaymentTx => ({
      findLockedOrderById: async (oid) => {
        const o = orders.get(oid)
        if (!o) return null
        const b = briefs.get(o.briefId)!
        return {
          id: o.id,
          clientId: o.clientId,
          clientName: clientUser.name,
          clientEmail: clientUser.email,
          designerId: o.designerId,
          designerName: designerUser.name,
          designerProfileId: savedProfile.id,
          roomCategory: b.roomCategory,
          status: o.status,
          activeOfferId: o.activeOfferId,
          paymentExpiresAt: o.paymentExpiresAt ? new Date(o.paymentExpiresAt) : null,
          updatedAt: new Date(o.updatedAt),
          createdAt: new Date(o.createdAt),
        }
      },
      findLockedOfferById: async (offId) => {
        const off = offers.get(offId)
        if (!off) return null
        return {
          id: off.id,
          orderId: off.orderId,
          designerId: off.designerId,
          price: off.price,
          durationDays: off.durationDays,
          deliverables: off.deliverables,
          maxRevisions: off.maxRevisions,
          status: off.status,
          expiresAt: new Date(off.expiresAt).toISOString(),
          createdAt: new Date(off.createdAt).toISOString(),
        }
      },
      findPendingPaymentByOrder: async (oid) => {
        for (const p of payments.values()) {
          if (p.orderId === oid && p.status === 'pending') return { ...p }
        }
        return null
      },
      findOrderIdByInvoiceNumber: async (inv) => {
        for (const p of payments.values()) {
          if (p.invoiceNumber === inv) return p.orderId
        }
        return null
      },
      findLockedPaymentByInvoice: async (inv) => {
        for (const p of payments.values()) {
          if (p.invoiceNumber === inv) return { ...p }
        }
        return null
      },
      markOrderAndPendingPaymentsExpired: async () => {},
      insertPendingPayment: async (data) => {
        const rec: StoredPaymentRecord = {
          id: `pay-${seq++}`,
          orderId: data.orderId,
          offerId: data.offerId,
          invoiceNumber: data.invoiceNumber,
          amount: data.amount,
          dokuPaymentUrl: data.dokuPaymentUrl,
          dokuSessionId: data.dokuSessionId,
          paymentMethod: null,
          status: 'pending',
          expiresAt: data.expiresAt,
          paidAt: null,
          rawNotification: null,
          createdAt: now(),
          updatedAt: now(),
        }
        payments.set(rec.id, rec)
        return { ...rec }
      },
      markPaymentPaid: async (paymentId, patch) => {
        const p = payments.get(paymentId)!
        payments.set(paymentId, {
          ...p,
          status: 'paid',
          paidAt: patch.paidAt,
          paymentMethod: patch.paymentMethod,
          rawNotification: patch.rawNotification,
          updatedAt: patch.updatedAt,
        })
      },
      markPaymentExpired: async () => {},
      updatePaymentNotificationOnly: async () => {},
      updateOrderToConsultation: async (oid, ts) => {
        const current = orders.get(oid)!
        orders.set(oid, {
          ...current,
          status: 'consultation',
          updatedAt: ts,
        })
      },
      insertPaymentReceivedLedger: async (data) => {
        ledgerEntries.push({
          id: `led-${seq++}`,
          orderId: data.orderId,
          designerId: data.designerId,
          entryType: 'payment_received',
          amount: data.amount,
          notes: data.notes,
          createdAt: data.createdAt,
        })
      },
    })

    advanceClock(2)
    const createdPayment = await createOrReuseOrderPaymentLogic(
      clientUser,
      orderId,
      {
        isDbConfigured: () => true,
        runInTransaction: async (cb) => cb(makePaymentTx()),
        generateInvoiceNumber: () => 'RDS-E2E-001',
        getAppBaseUrl: () => dokuEnv.BETTER_AUTH_URL,
        createCheckoutInvoice: async (params) => ({
          invoiceNumber: params.invoiceNumber,
          paymentUrl: `https://sandbox.doku.com/checkout/${params.invoiceNumber}`,
          sessionId: 'doku-sess-e2e-1',
          expiresAt: new Date(now().getTime() + 24 * 3_600_000),
        }),
        now,
      },
    )
    expect(createdPayment.invoiceNumber).toBe('RDS-E2E-001')

    advanceClock(3)
    const webhookPayload = JSON.stringify({
      order: { invoice_number: 'RDS-E2E-001', amount: 5_000_000 },
      transaction: { status: 'SUCCESS' },
      channel: { id: 'VIRTUAL_ACCOUNT_BCA' },
      additional_info: { order_id: orderId },
    })
    const reqId = 'doku-req-e2e-1'
    const reqTimestamp = `${now().toISOString().slice(0, 19)}Z`
    const digest = crypto
      .createHash('sha256')
      .update(webhookPayload, 'utf8')
      .digest('base64')
    const componentStr = [
      `Client-Id:${dokuEnv.DOKU_CLIENT_ID}`,
      `Request-Id:${reqId}`,
      `Request-Timestamp:${reqTimestamp}`,
      `Request-Target:${dokuEnv.DOKU_NOTIFICATION_PATH}`,
      `Digest:${digest}`,
    ].join('\n')
    const signature = `HMACSHA256=${crypto
      .createHmac('sha256', dokuEnv.DOKU_SECRET_KEY)
      .update(componentStr, 'utf8')
      .digest('base64')}`

    const webhookResult = await processDokuWebhookLogic(
      {
        'Client-Id': dokuEnv.DOKU_CLIENT_ID,
        'Request-Id': reqId,
        'Request-Timestamp': reqTimestamp,
        Signature: signature,
      },
      webhookPayload,
      {
        isDbConfigured: () => true,
        verifyWebhook: (hdrs, body) =>
          verifyDokuWebhook(hdrs, body, { env: dokuEnv, now }),
        runInTransaction: async (cb) => cb(makePaymentTx()),
        now,
      },
    )
    expect(webhookResult.httpStatus).toBe(200)
    expect(orders.get(orderId)?.status).toBe('consultation')
    expect(computeDesignerLedgerSummary(ledgerEntries)).toEqual({
      inEscrowBalance: 5_000_000,
      availableBalance: 0,
    })

    // 8. Designer starts work -> uploads v1 -> Client requests revision -> Designer uploads Final
    const makeDeliveryTx = (): DeliveryTx => ({
      findLockedOrderById: async (oid) => {
        const o = orders.get(oid)
        if (!o) return null
        const off = o.activeOfferId ? offers.get(o.activeOfferId) : null
        const paidSum = ledgerEntries
          .filter((e) => e.orderId === oid && e.entryType === 'payment_received')
          .reduce((sum, e) => sum + e.amount, 0)
        return {
          id: o.id,
          clientId: o.clientId,
          clientName: clientUser.name,
          designerId: o.designerId,
          designerName: designerUser.name,
          status: o.status,
          activeOfferId: o.activeOfferId,
          activeOffer: off
            ? {
                id: off.id,
                orderId: off.orderId,
                designerId: off.designerId,
                price: off.price,
                durationDays: off.durationDays,
                deliverables: off.deliverables,
                maxRevisions: off.maxRevisions,
                status: off.status,
                expiresAt: new Date(off.expiresAt),
                createdAt: new Date(off.createdAt),
              }
            : null,
          workStartedAt: o.workStartedAt ? new Date(o.workStartedAt) : null,
          deadlineAt: o.deadlineAt ? new Date(o.deadlineAt) : null,
          paymentExpiresAt: o.paymentExpiresAt ? new Date(o.paymentExpiresAt) : null,
          completedAt: o.completedAt ? new Date(o.completedAt) : null,
          revisionsUsed: o.revisionsUsed,
          extraRevisionsGranted: 0,
          paidRevisionAddonsTotal: 0,
          paymentReceivedAmount: paidSum,
          createdAt: new Date(o.createdAt),
          updatedAt: new Date(o.updatedAt),
        }
      },
      listOrderDeliveries: async (oid) =>
        deliveries
          .filter((d) => d.orderId === oid)
          .sort((a, b) => a.versionNumber - b.versionNumber),
      markOrderInProgress: async (oid, patch) => {
        const o = orders.get(oid)
        if (!o || o.status !== 'consultation') return false
        orders.set(oid, {
          ...o,
          status: 'in_progress',
          workStartedAt: patch.workStartedAt,
          deadlineAt: patch.deadlineAt,
          updatedAt: patch.updatedAt,
        })
        return true
      },
      insertDeliveryAndMarkDelivered: async (payload) => {
        const rec: StoredDeliveryRecord = {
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
        deliveries.push(rec)
        const o = orders.get(payload.orderId)!
        orders.set(payload.orderId, {
          ...o,
          status: 'delivered',
          updatedAt: payload.createdAt,
        })
        return rec
      },
      incrementRevisionAndInsertNote: async (payload) => {
        const o = orders.get(payload.orderId)!
        orders.set(payload.orderId, {
          ...o,
          status: 'revision_requested',
          revisionsUsed: payload.nextRevisionsUsed,
          updatedAt: payload.createdAt,
        })
        const msg: ChatStoredMessageRecord = {
          id: `msg-${seq++}`,
          orderId: payload.orderId,
          senderId: payload.senderId,
          messageType: 'revision_note',
          content: payload.revisionNote,
          attachmentKey: null,
          attachmentName: null,
          attachmentMime: null,
          attachmentSize: null,
          readAt: null,
          createdAt: payload.createdAt,
        }
        messages.push(msg)
        return {
          id: msg.id,
          orderId: msg.orderId,
          senderId: msg.senderId,
          messageType: 'revision_note',
          content: msg.content,
          createdAt: msg.createdAt,
        }
      },
      approveOrderDesignInTx: async (payload) => {
        for (const d of deliveries) {
          if (d.orderId === payload.orderId) {
            d.isFinalApproved = d.id === payload.deliveryId
          }
        }
        const o = orders.get(payload.orderId)!
        orders.set(payload.orderId, {
          ...o,
          status: 'completed',
          completedAt: payload.completedAt,
          updatedAt: payload.completedAt,
        })
        ledgerEntries.push({
          id: `led-${seq++}`,
          orderId: payload.orderId,
          designerId: payload.designerId,
          entryType: 'escrow_release',
          amount: payload.amount,
          notes: payload.notes,
          createdAt: payload.completedAt,
        })
      },
      findReviewByOrderId: async (oid) =>
        reviews.find((r) => r.orderId === oid) ?? null,
      insertOrderReview: async (payload) => {
        const rec: StoredReviewRecord = {
          id: `rev-${seq++}`,
          orderId: payload.orderId,
          clientId: payload.clientId,
          designerId: payload.designerId,
          rating: payload.rating,
          comment: payload.comment,
          createdAt: payload.createdAt,
        }
        reviews.push(rec)
        return rec
      },
    })

    const deliveryDeps: DeliveryServiceDeps = {
      isDbConfigured: () => true,
      now,
      roomHub,
      runInTransaction: async (cb) => cb(makeDeliveryTx()),
    }

    advanceClock(10)
    const started = await startOrderWorkLogic(
      designerUser,
      { orderId },
      deliveryDeps,
    )
    expect(started.status).toBe('in_progress')
    expect(new Date(started.deadlineAt).getTime()).toBeGreaterThan(now().getTime())

    const v1FinalKey = `orders/${orderId}/delivery_final/${designerUser.id}/paket-v1.pdf`
    const v1 = await submitDeliveryVersionLogic(
      designerUser,
      {
        orderId,
        previewKeys: [`orders/${orderId}/delivery_preview/${designerUser.id}/v1.webp`],
        finalFileKeys: [v1FinalKey],
        designerNotes: 'Konsep awal ruang keluarga Japandi.',
        markAsFinal: false,
      },
      deliveryDeps,
    )
    expect(v1.versionLabel).toBe('v1')

    advanceClock(15)
    const revReq = await requestOrderRevisionLogic(
      clientUser,
      {
        orderId,
        revisionNote: 'Tolong tambahkan aksen kayu pada rak TV sisi utara.',
      },
      deliveryDeps,
    )
    expect(revReq.orderStatus).toBe('revision_requested')
    expect(revReq.revisionsUsed).toBe(1)
    expect(
      designerWsEvents.some(
        (ev) =>
          ev.type === 'message_new' && ev.message.messageType === 'revision_note',
      ),
    ).toBe(true)

    advanceClock(30)
    const finalFileKey = `orders/${orderId}/delivery_final/${designerUser.id}/master-final.zip`
    const finalDeliv = await submitDeliveryVersionLogic(
      designerUser,
      {
        orderId,
        previewKeys: [`orders/${orderId}/delivery_preview/${designerUser.id}/final.webp`],
        finalFileKeys: [finalFileKey],
        designerNotes: 'Revisi rak TV selesai, siap review final.',
        markAsFinal: true,
      },
      deliveryDeps,
    )
    expect(finalDeliv.versionLabel).toBe('Final')

    const orderDetailDeps = {
      isDbConfigured: () => true,
      isR2Configured: () => true,
      signGetUrl: async (key: string) => `https://signed.r2.test/${key}`,
      now,
      loadDetailSnapshot: async (oid: string): Promise<DetailSnapshot | null> => {
        const o = orders.get(oid)
        if (!o) return null
        const b = briefs.get(o.briefId)!
        const rev = reviews.find((r) => r.orderId === oid) ?? null
        return {
          order: {
            id: o.id,
            briefId: o.briefId,
            clientId: o.clientId,
            clientName: clientUser.name,
            clientAvatarUrl: null,
            designerId: o.designerId,
            designerProfileId: savedProfile.id,
            designerName: designerUser.name,
            designerAvatarUrl: null,
            designerLastSeenAt: now(),
            status: o.status,
            declineReason: o.declineReason,
            activeOfferId: o.activeOfferId,
            workStartedAt: o.workStartedAt,
            deadlineAt: o.deadlineAt,
            paymentExpiresAt: o.paymentExpiresAt ?? null,
            completedAt: o.completedAt,
            revisionsUsed: o.revisionsUsed,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          },
          brief: {
            id: b.id,
            roomCategory: b.roomCategory,
            lengthM: b.lengthM,
            widthM: b.widthM,
            ceilingHeightM: b.ceilingHeightM,
            floorAreaM2: b.floorAreaM2,
            roomPhotoKeys: b.roomPhotoKeys,
            sketchKey: b.sketchKey,
            stylePreference: b.stylePreference,
            budgetMin: b.budgetMin,
            budgetMax: b.budgetMax,
            constraintsNotes: b.constraintsNotes,
            inspirationUrls: b.inspirationUrls,
            createdAt: b.createdAt,
          },
          offers: [...offers.values()].filter((off) => off.orderId === oid),
          messagesPreview: messages
            .filter((m) => m.orderId === oid)
            .map((m) => ({
              id: m.id,
              senderId: m.senderId,
              senderName: m.senderId === clientUser.id ? clientUser.name : designerUser.name,
              messageType: m.messageType,
              content: m.content,
              attachmentKey: m.attachmentKey,
              attachmentName: m.attachmentName,
              attachmentMime: m.attachmentMime,
              attachmentSize: m.attachmentSize,
              createdAt: m.createdAt,
              readAt: m.readAt,
            })),
          unreadCount: 0,
          deliveries: deliveries.filter((d) => d.orderId === oid),
          review: rev,
        }
      },
    }

    // Verify Client CANNOT download final file before approval (both detail loader & getPrivateAssetUrlLogic)
    const detailWhileDelivered = await getOrderDetailLogic(
      clientUser,
      orderId,
      orderDetailDeps,
    )
    expect(detailWhileDelivered?.deliveries).toHaveLength(2)
    expect(
      detailWhileDelivered?.deliveries?.every(
        (d) => d.signedFinalUrls.length === 0,
      ),
    ).toBe(true)
    let lockedFinalErr: unknown = null
    try {
      await getPrivateAssetUrlLogic(
        clientUser,
        { objectKey: finalFileKey, orderId },
        {
          isConfigured: () => true,
          signGetUrl: async (k) => `https://signed.r2.test/${k}`,
          findOrderById: async (oid) => {
            const o = orders.get(oid)
            if (!o) return null
            const b = briefs.get(o.briefId)!
            return {
              id: o.id,
              clientId: o.clientId,
              designerId: o.designerId,
              status: o.status,
              briefRoomPhotos: b.roomPhotoKeys,
              briefSketchUrl: b.sketchKey,
            }
          },
        },
      )
    } catch (err) {
      lockedFinalErr = err
    }
    expect((lockedFinalErr as { statusCode?: number }).statusCode).toBe(403)

    // 9. Client approves Final -> 'completed', escrow released, final URLs unlocked
    advanceClock(5)
    const approved = await approveOrderDesignLogic(
      clientUser,
      { orderId },
      deliveryDeps,
    )
    expect(approved.status).toBe('completed')
    expect(approved.releasedAmount).toBe(5_000_000)
    expect(computeDesignerLedgerSummary(ledgerEntries)).toEqual({
      inEscrowBalance: 0,
      availableBalance: 5_000_000,
    })

    const detailAfterApproval = await getOrderDetailLogic(
      clientUser,
      orderId,
      orderDetailDeps,
    )
    const unlockedFinal = detailAfterApproval?.deliveries?.find(
      (d) => d.id === finalDeliv.deliveryId,
    )
    expect(unlockedFinal?.isFinalApproved).toBe(true)
    expect(unlockedFinal?.signedFinalUrls).toEqual([
      `https://signed.r2.test/${finalFileKey}`,
    ])

    // 10. Client submits 5-star review -> verified on Public Profile, Explore & Designer Orders Hub
    advanceClock(5)
    const review = await submitOrderReviewLogic(
      clientUser,
      {
        orderId,
        rating: 5,
        comment: 'Eksekusi Japandi luar biasa rapi dan komunikatif.',
      },
      deliveryDeps,
    )
    expect(review.rating).toBe(5)

    const publicProfile = await getPublicDesignerProfileLogic(
      savedProfile.id,
      clientUser,
      {
        isDbConfigured: () => true,
        findPublicDesigner: async (profId) => profiles.get(profId) ?? null,
        findPortfolioByDesignerId: async (profId) =>
          portfolio.filter((w) => w.designerId === profId),
        findReviewsByDesignerUserId: async (desUid) =>
          reviews
            .filter((r) => r.designerId === desUid)
            .map((r) => ({
              id: r.id,
              orderId: r.orderId,
              clientName: clientUser.name,
              clientAvatarUrl: null,
              roomCategory: briefs.get(orders.get(r.orderId)!.briefId)!.roomCategory,
              rating: r.rating,
              comment: r.comment,
              createdAt: r.createdAt.toISOString(),
            })),
        findClientFavoriteIds: async () => new Set(),
      },
    )
    expect(publicProfile?.averageRating).toBe(5)
    expect(publicProfile?.reviewCount).toBe(1)

    const exploreDesigners = await getExploreDesignersLogic({}, exploreDeps)
    expect(exploreDesigners[0]?.averageRating).toBe(5)
    expect(exploreDesigners[0]?.reviewCount).toBe(1)

    const designerHub = await getOrdersHubLogic(designerUser, {
      isDbConfigured: () => true,
      now,
      loadHubSnapshot: async (viewer): Promise<HubSnapshot> => ({
        orders: [...orders.values()]
          .filter((o) => o.designerId === viewer.id)
          .map((o) => {
            const b = briefs.get(o.briefId)!
            const off = o.activeOfferId ? offers.get(o.activeOfferId) : null
            return {
              id: o.id,
              briefId: o.briefId,
              status: o.status,
              roomCategory: b.roomCategory,
              counterpartyUserId: clientUser.id,
              counterpartyName: clientUser.name,
              counterpartyAvatarUrl: null,
              designerProfileId: savedProfile.id,
              offeredPrice: off?.price ?? null,
              offeredDurationDays: off?.durationDays ?? null,
              unreadCount: 0,
              activeOfferId: o.activeOfferId,
              activeOfferStatus: off?.status ?? null,
              activeOfferExpiresAt: off?.expiresAt ?? null,
              deadlineAt: o.deadlineAt,
              paymentExpiresAt: o.paymentExpiresAt ?? null,
              createdAt: o.createdAt,
              updatedAt: o.updatedAt,
            }
          }),
        ledgerEntries: ledgerEntries
          .filter((e) => e.designerId === viewer.id)
          .map((e) => ({ entryType: e.entryType, amount: e.amount })),
      }),
    })
    expect(designerHub.ledger).toEqual({
      inEscrowBalance: 0,
      availableBalance: 5_000_000,
    })
    expect(designerHub.items[0]?.status).toBe('completed')
  })
})

describe('Task 3: Security Audit, Production Config Guardrails & Client Bundle Isolation', () => {
  it('validates production runtime environment strictly while allowing local defaults in dev/test', () => {
    const devEnv: ServerEnv = {
      ...getServerEnv(),
      DATABASE_URL: 'postgresql://username:password@localhost:5432/mydb',
      BETTER_AUTH_SECRET: DEV_AUTH_SECRET_PLACEHOLDER,
      BETTER_AUTH_URL: 'http://localhost:3000',
    }
    expect(() => validateProductionRuntimeConfig(devEnv, 'development')).not.toThrow()
    expect(() => validateProductionRuntimeConfig(devEnv, 'test')).not.toThrow()

    const validProdEnv: ServerEnv = {
      ...devEnv,
      DATABASE_URL: 'postgresql://user:strongpass@ep-cool-host.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
      BETTER_AUTH_SECRET: 'b'.repeat(48),
      BETTER_AUTH_URL: 'https://ruangdesain.id',
    }
    expect(() =>
      validateProductionRuntimeConfig(validProdEnv, 'production'),
    ).not.toThrow()

    expect(() =>
      validateProductionRuntimeConfig(
        { ...validProdEnv, BETTER_AUTH_SECRET: DEV_AUTH_SECRET_PLACEHOLDER },
        'production',
      ),
    ).toThrow(/BETTER_AUTH_SECRET/i)

    expect(() =>
      validateProductionRuntimeConfig(
        { ...validProdEnv, BETTER_AUTH_SECRET: 'too-short' },
        'production',
      ),
    ).toThrow(/BETTER_AUTH_SECRET/i)

    expect(() =>
      validateProductionRuntimeConfig(
        {
          ...validProdEnv,
          DATABASE_URL: 'postgresql://placeholder:placeholder@localhost:5432/neondb',
        },
        'production',
      ),
    ).toThrow(/DATABASE_URL/i)

    expect(() =>
      validateProductionRuntimeConfig(
        { ...validProdEnv, DATABASE_URL: '   ' },
        'production',
      ),
    ).toThrow(/DATABASE_URL/i)

    expect(() =>
      validateProductionRuntimeConfig(
        { ...validProdEnv, BETTER_AUTH_URL: 'http://localhost:3000' },
        'production',
      ),
    ).toThrow(/BETTER_AUTH_URL|https/i)
  })

  it('keeps server-only static imports out of every file in src/server/functions/*.ts', () => {
    const fnDir = resolve(process.cwd(), 'src/server/functions')
    const fnFiles = readdirSync(fnDir).filter((f) => f.endsWith('.ts'))
    expect(fnFiles.length).toBeGreaterThanOrEqual(10)

    const forbiddenStaticImport =
      /^\s*import\s+(?!type\b)[\s\S]*?\sfrom\s+['"](@\/server\/db|@\/server\/env|@\/server\/auth|@\/server\/services|drizzle-orm|@aws-sdk)/m

    for (const file of fnFiles) {
      const source = readFileSync(resolve(fnDir, file), 'utf8')
      expect(
        forbiddenStaticImport.test(source),
        `Static server-only import leaked in src/server/functions/${file}`,
      ).toBe(false)
    }
  })

  it('gates TanStackDevtools cleanly behind import.meta.env.DEV in src/routes/__root.tsx', () => {
    const rootSource = readFileSync(
      resolve(process.cwd(), 'src/routes/__root.tsx'),
      'utf8',
    )
    expect(rootSource).toMatch(
      /import\.meta\.env\.DEV[\s\S]*?<TanStackDevtools/,
    )
  })

  it('denies unauthenticated, wrong-role, cross-user IDOR, invalid R2/DOKU, and CSWSH attempts', async () => {
    const clientUser: SessionUser = {
      id: 'cli-sec-1',
      name: 'Klien Satu',
      email: 'klien1@ruangdesain.id',
      image: null,
      role: 'client',
    }
    const designerUser: SessionUser = {
      id: 'des-sec-1',
      name: 'Desainer Satu',
      email: 'des1@ruangdesain.id',
      image: null,
      role: 'designer',
    }
    const outsiderClient: SessionUser = {
      id: 'cli-outsider',
      name: 'Penyusup Klien',
      email: 'outsider-cli@ruangdesain.id',
      image: null,
      role: 'client',
    }
    const outsiderDesigner: SessionUser = {
      id: 'des-outsider',
      name: 'Penyusup Desainer',
      email: 'outsider-des@ruangdesain.id',
      image: null,
      role: 'designer',
    }

    const now = new Date('2026-11-30T10:00:00.000Z')
    const orderState: StoredOrderState = {
      id: 'ord-sec-1',
      briefId: 'brf-sec-1',
      clientId: clientUser.id,
      designerId: designerUser.id,
      status: 'offered',
      declineReason: null,
      activeOfferId: 'off-sec-1',
      workStartedAt: null,
      deadlineAt: null,
      paymentExpiresAt: null,
      completedAt: null,
      revisionsUsed: 0,
      createdAt: now,
      updatedAt: now,
    }
    const offerState: StoredOfferState = {
      id: 'off-sec-1',
      orderId: orderState.id,
      designerId: designerUser.id,
      price: 4_500_000,
      durationDays: 5,
      deliverables: ['Denah 2D'],
      maxRevisions: 1,
      status: 'pending',
      expiresAt: new Date(now.getTime() + 48 * 3_600_000),
      createdAt: now,
    }

    const expectStatusCode = async (
      fn: () => Promise<unknown>,
      expectedStatuses: readonly number[],
    ) => {
      let caught: unknown = null
      try {
        await fn()
      } catch (err) {
        caught = err
      }
      expect(caught).not.toBeNull()
      const status = (caught as { statusCode?: number }).statusCode
      expect(expectedStatuses).toContain(status ?? -1)
    }

    // Brief guards
    const validBriefInput = {
      designerId: 'prof-sec-1',
      roomCategory: 'bedroom' as const,
      lengthM: 4,
      widthM: 3.5,
      ceilingHeightM: 3,
      roomPhotoKeys: [
        `briefs/${clientUser.id}/a.webp`,
        `briefs/${clientUser.id}/b.webp`,
      ],
      sketchKey: null,
      stylePreference: 'Minimalist',
      budgetMin: 2_000_000,
      budgetMax: 5_000_000,
      constraintsNotes: null,
      inspirationUrls: [],
    }
    await expectStatusCode(
      () => submitBriefApplicationLogic(null, validBriefInput),
      [401],
    )
    await expectStatusCode(
      () => submitBriefApplicationLogic(designerUser, validBriefInput),
      [403],
    )

    // Profile & Favorites guards
    await expectStatusCode(
      () =>
        updateDesignerProfileLogic(
          clientUser,
          {
            bio: 'x',
            city: 'Jakarta',
            startingPrice: 1_000_000,
            styles: ['Japandi'],
            roomTypes: ['living_room'],
          },
          {
            ensureDesignerProfile: async () => {
              throw new Error('should not run')
            },
            saveProfile: async () => {
              throw new Error('should not run')
            },
          },
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        createPortfolioItemLogic(
          clientUser,
          {
            title: 'Unauthorized work',
            description: null,
            imageUrl: 'https://cdn.ruangdesain.id/p.webp',
            category: 'bedroom',
            completionYear: 2026,
            isCover: false,
            sortOrder: 0,
          },
          {
            ensureDesignerProfile: async () => {
              throw new Error('should not run')
            },
            listPortfolioForDesigner: async () => [],
            clearCoverForDesigner: async () => {},
            insertPortfolioItem: async () => {
              throw new Error('should not run')
            },
          },
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        toggleFavoriteLogic(
          designerUser,
          { portfolioItemId: 'work-1' },
          {
            portfolioExists: async () => true,
            hasFavorite: async () => false,
            insertFavorite: async () => {},
            deleteFavorite: async () => {},
          },
        ),
      [403],
    )
    await expectStatusCode(() => getClientFavoritesLogic(null, {}), [401])
    await expectStatusCode(
      () => getClientFavoritesLogic(designerUser, {}),
      [403],
    )

    // Order mutations role & IDOR guards
    const orderMutDeps = {
      isDbConfigured: () => true,
      now: () => now,
      runInTransaction: async <T>(cb: (tx: OrderMutationTx) => Promise<T>) =>
        cb({
          findLockedOrder: async (oid) =>
            oid === orderState.id ? { ...orderState } : null,
          findOfferById: async (offId) =>
            offId === offerState.id ? { ...offerState } : null,
          markExpired: async () => {},
          supersedePendingOffers: async () => {},
          insertOffer: async () => offerState,
          updateOfferStatus: async () => {},
          updateOrderState: async () => {},
        }),
    }
    const offerPayload = {
      orderId: orderState.id,
      price: 4_500_000,
      durationDays: 5,
      deliverables: ['Denah 2D'],
      maxRevisions: 1,
    }
    await expectStatusCode(
      () => sendOfferLogic(clientUser, offerPayload, orderMutDeps),
      [403],
    )
    await expectStatusCode(
      () => sendOfferLogic(outsiderDesigner, offerPayload, orderMutDeps),
      [403],
    )
    await expectStatusCode(
      () =>
        declineOrderLogic(
          clientUser,
          { orderId: orderState.id, declineReason: null },
          orderMutDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        acceptOfferLogic(
          designerUser,
          { orderId: orderState.id, offerId: offerState.id },
          orderMutDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        acceptOfferLogic(
          outsiderClient,
          { orderId: orderState.id, offerId: offerState.id },
          orderMutDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        rejectOfferLogic(
          designerUser,
          { orderId: orderState.id, offerId: offerState.id },
          orderMutDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () => cancelOrderLogic(outsiderClient, { orderId: orderState.id }, orderMutDeps),
      [403],
    )

    // Payment creation guard
    await expectStatusCode(
      () => createOrReuseOrderPaymentLogic(designerUser, orderState.id),
      [403],
    )

    // Delivery / revision / approval / review role & IDOR guards
    const deliveredLock: LockedOrderForDelivery = {
      id: orderState.id,
      clientId: clientUser.id,
      clientName: clientUser.name,
      designerId: designerUser.id,
      designerName: designerUser.name,
      status: 'delivered',
      activeOfferId: offerState.id,
      activeOffer: {
        ...offerState,
        expiresAt: new Date(offerState.expiresAt),
        createdAt: new Date(offerState.createdAt),
      },
      workStartedAt: now,
      deadlineAt: offerState.expiresAt as Date,
      paymentExpiresAt: null,
      completedAt: null,
      revisionsUsed: 0,
      extraRevisionsGranted: 0,
      paidRevisionAddonsTotal: 0,
      paymentReceivedAmount: 4_500_000,
      createdAt: now,
      updatedAt: now,
    }
    const deliveryDeps: DeliveryServiceDeps = {
      isDbConfigured: () => true,
      now: () => now,
      runInTransaction: async (cb) =>
        cb({
          findLockedOrderById: async () => deliveredLock,
          listOrderDeliveries: async () => [],
          markOrderInProgress: async () => false,
          insertDeliveryAndMarkDelivered: async () => {
            throw new Error('should not run')
          },
          incrementRevisionAndInsertNote: async () => {
            throw new Error('should not run')
          },
          approveOrderDesignInTx: async () => {},
          findReviewByOrderId: async () => null,
          insertOrderReview: async () => {
            throw new Error('should not run')
          },
        }),
    }
    await expectStatusCode(
      () => startOrderWorkLogic(clientUser, { orderId: orderState.id }, deliveryDeps),
      [403],
    )
    await expectStatusCode(
      () =>
        submitDeliveryVersionLogic(
          clientUser,
          {
            orderId: orderState.id,
            previewKeys: [`orders/${orderState.id}/delivery_preview/${designerUser.id}/p.webp`],
            finalFileKeys: [`orders/${orderState.id}/delivery_final/${designerUser.id}/f.pdf`],
            designerNotes: null,
            markAsFinal: false,
          },
          deliveryDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        requestOrderRevisionLogic(
          outsiderClient,
          { orderId: orderState.id, revisionNote: 'Harusnya ditolak IDOR.' },
          deliveryDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () => approveOrderDesignLogic(designerUser, { orderId: orderState.id }, deliveryDeps),
      [403],
    )
    await expectStatusCode(
      () =>
        submitOrderReviewLogic(
          outsiderClient,
          { orderId: orderState.id, rating: 5, comment: 'IDOR review' },
          deliveryDeps,
        ),
      [403],
    )

    // Chat & R2 upload/download IDOR + final download lock
    const chatParticipantDeps = {
      isDbConfigured: () => true,
      loadOrderParticipant: async () => ({
        id: orderState.id,
        clientId: clientUser.id,
        clientName: clientUser.name,
        clientAvatarUrl: null,
        designerId: designerUser.id,
        designerName: designerUser.name,
        designerAvatarUrl: null,
        designerLastSeenAt: null,
        status: 'delivered' as const,
        activeOfferExpiresAt: offerState.expiresAt as Date,
        paymentExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      }),
    }
    await expectStatusCode(
      () =>
        authorizeOrderChatParticipantLogic(
          outsiderClient,
          orderState.id,
          chatParticipantDeps,
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        persistOrderChatMessageLogic(
          outsiderClient,
          { orderId: orderState.id, messageType: 'text', content: 'IDOR message' },
          chatParticipantDeps,
        ),
      [403],
    )
    const mediaOrder = {
      id: orderState.id,
      clientId: clientUser.id,
      designerId: designerUser.id,
      status: 'delivered' as const,
      briefRoomPhotos: [`briefs/${clientUser.id}/r1.webp`],
      briefSketchUrl: null,
    }
    await expectStatusCode(
      () =>
        requestUploadUrlLogic(
          clientUser,
          {
            purpose: 'delivery_final',
            orderId: orderState.id,
            fileName: 'final.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1024,
          },
          {
            isConfigured: () => true,
            findOrderById: async () => mediaOrder,
            signPutUrl: async () => ({
              uploadUrl: 'https://r2.test/put',
              objectKey: 'k',
            }),
          },
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        requestUploadUrlLogic(
          outsiderClient,
          {
            purpose: 'chat_file',
            orderId: orderState.id,
            fileName: 'note.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1024,
          },
          {
            isConfigured: () => true,
            findOrderById: async () => mediaOrder,
            signPutUrl: async () => ({
              uploadUrl: 'https://r2.test/put',
              objectKey: 'k',
            }),
          },
        ),
      [403],
    )
    await expectStatusCode(
      () =>
        getPrivateAssetUrlLogic(
          clientUser,
          {
            objectKey: `orders/${orderState.id}/delivery_final/${designerUser.id}/final.pdf`,
            orderId: orderState.id,
          },
          {
            isConfigured: () => true,
            findOrderById: async () => mediaOrder,
            signGetUrl: async (k) => `https://r2.test/${k}`,
          },
        ),
      [403],
    )

    // DOKU Webhook forged HMAC & expired timestamp rejection
    const dokuEnv = {
      DOKU_CLIENT_ID: 'BRN-SEC-1',
      DOKU_SECRET_KEY: 'SK-SEC-KEY-12345',
      DOKU_NOTIFICATION_PATH: '/api/payments/webhook/doku',
      BETTER_AUTH_URL: 'https://ruangdesain.id',
    }
    const rawWebhookBody = JSON.stringify({
      order: { invoice_number: 'RDS-SEC-1', amount: 4_500_000 },
      transaction: { status: 'SUCCESS' },
    })
    const forgedResult = await processDokuWebhookLogic(
      {
        'Client-Id': dokuEnv.DOKU_CLIENT_ID,
        'Request-Id': 'req-forged',
        'Request-Timestamp': `${now.toISOString().slice(0, 19)}Z`,
        Signature: 'HMACSHA256=forged_invalid_signature_base64==',
      },
      rawWebhookBody,
      {
        isDbConfigured: () => true,
        verifyWebhook: (h, b) => verifyDokuWebhook(h, b, { env: dokuEnv, now: () => now }),
      },
    )
    expect(forgedResult.httpStatus).toBe(400)

    const staleTimestamp = new Date(now.getTime() - 400_000)
    const staleResult = await processDokuWebhookLogic(
      {
        'Client-Id': dokuEnv.DOKU_CLIENT_ID,
        'Request-Id': 'req-stale',
        'Request-Timestamp': `${staleTimestamp.toISOString().slice(0, 19)}Z`,
        Signature: 'HMACSHA256=irrelevant==',
      },
      rawWebhookBody,
      {
        isDbConfigured: () => true,
        verifyWebhook: (h, b) => verifyDokuWebhook(h, b, { env: dokuEnv, now: () => now }),
      },
    )
    expect(staleResult.httpStatus).toBe(400)

    // WebSocket CSWSH Origin Guard
    const sameOriginReq = new Request('https://ruangdesain.id/api/ws/chat?orderId=ord-1', {
      headers: { origin: 'https://ruangdesain.id' },
    })
    const evilOriginReq = new Request('https://ruangdesain.id/api/ws/chat?orderId=ord-1', {
      headers: { origin: 'https://evil.attacker.example' },
    })
    expect(isAllowedWsOrigin(sameOriginReq, 'https://ruangdesain.id')).toBe(true)
    expect(isAllowedWsOrigin(evilOriginReq, 'https://ruangdesain.id')).toBe(false)
  })
})

describe('Task 4: Render Deployment Readiness (/api/health & render.yaml)', () => {
  it('buildHealthPayload emits clean status, service name, valid ISO timestamp, and zero secrets', () => {
    const fixedNow = new Date('2026-11-30T10:15:00.000Z')
    const payload = buildHealthPayload(fixedNow)
    expect(payload).toEqual({
      status: 'ok',
      service: 'ruang-desain',
      timestamp: '2026-11-30T10:15:00.000Z',
    })
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toMatch(/DATABASE_URL|SECRET|KEY|TOKEN|PASSWORD/i)
  })

  it('documents NITRO_PRESET=render-com, healthCheckPath /api/health, HOST 0.0.0.0, and every .env.example variable in render.yaml', () => {
    const renderYaml = readFileSync(resolve(process.cwd(), 'render.yaml'), 'utf8')
    const envExample = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8')

    expect(renderYaml).toContain('runtime: node')
    expect(renderYaml).toContain('healthCheckPath: /api/health')
    expect(renderYaml).toMatch(/key:\s*NITRO_PRESET\s*\n\s*value:\s*render-com/)
    expect(renderYaml).toMatch(/key:\s*HOST\s*\n\s*value:\s*['"]?0\.0\.0\.0['"]?/)
    expect(renderYaml).toMatch(/key:\s*NODE_ENV\s*\n\s*value:\s*production/)
    expect(renderYaml).toContain('startCommand: bun --bun run start')

    const envKeys = envExample
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map((line) => line.split('=')[0]?.trim() ?? '')
      .filter((key) => key.length > 0)

    expect(envKeys.length).toBeGreaterThanOrEqual(14)
    for (const key of envKeys) {
      expect(
        renderYaml,
        `render.yaml missing documented .env.example key: ${key}`,
      ).toMatch(new RegExp(`key:\\s*${key}\\b`))
    }
  })
})

describe('Final Review Fixes (Important & Minor Contrast + Upload Parity)', () => {
  it('fixes Light TestimonialSection accent on bg-navy, Dark terracotta-foreground, and destructive surface contrast across Light/Dark themes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
    const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/)
    const darkMatch = css.match(/\.dark\s*\{([\s\S]*?)\n\}/)
    const light = parseOklchVariables(rootMatch?.[1] ?? '')
    const dark = parseOklchVariables(darkMatch?.[1] ?? '')

    const testimonialSource = readFileSync(
      resolve(process.cwd(), 'src/components/landing/testimonial-section.tsx'),
      'utf8',
    )
    expect(testimonialSource).toContain('bg-navy')
    expect(testimonialSource).not.toContain('text-terracotta')
    expect(testimonialSource).toContain('text-beige')

    const footerSource = readFileSync(
      resolve(process.cwd(), 'src/components/landing/landing-footer.tsx'),
      'utf8',
    )
    expect(footerSource).not.toContain('text-white/40')

    const checkedPairs: Array<{ label: string; ratio: number }> = [
      {
        label: 'Light beige on navy (TestimonialSection heading)',
        ratio: contrastRatio(light.beige, light.navy),
      },
      {
        label: 'Dark terracotta-foreground on Dark terracotta',
        ratio: contrastRatio(dark['terracotta-foreground'], dark.terracotta),
      },
      {
        label: 'Light white/60 copyright on Light navy-dark',
        ratio: compositeContrastRatio({
          fg: [1, 0, 0],
          fgAlpha: 0.6,
          bg: light['navy-dark'],
        }),
      },
      {
        label: 'Light destructive on background',
        ratio: contrastRatio(light.destructive, light.background),
      },
      {
        label: 'Light destructive on muted',
        ratio: contrastRatio(light.destructive, light.muted),
      },
      {
        label: 'Light destructive on bg-destructive/10 over card',
        ratio: compositeContrastRatio({
          fg: light.destructive,
          bg: light.card,
          bgTint: light.destructive,
          bgTintAlpha: 0.1,
        }),
      },
      {
        label: 'Light destructive/90 Alert description on card',
        ratio: compositeContrastRatio({
          fg: light.destructive,
          fgAlpha: 0.9,
          bg: light.card,
        }),
      },
      {
        label: 'Dark destructive on background',
        ratio: contrastRatio(dark.destructive, dark.background),
      },
      {
        label: 'Dark destructive on muted',
        ratio: contrastRatio(dark.destructive, dark.muted),
      },
      {
        label: 'Dark destructive on bg-destructive/20 over card',
        ratio: compositeContrastRatio({
          fg: dark.destructive,
          bg: dark.card,
          bgTint: dark.destructive,
          bgTintAlpha: 0.2,
        }),
      },
      {
        label: 'Dark destructive/90 Alert description on card',
        ratio: compositeContrastRatio({
          fg: dark.destructive,
          fgAlpha: 0.9,
          bg: dark.card,
        }),
      },
    ]

    for (const item of checkedPairs) {
      expect(item.ratio, `${item.label} ratio=${item.ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  })

  it('applies normalizeUploadedDocumentMime and MAX_DOC_UPLOAD_BYTES in BriefBuilderView handleUploadSketch', () => {
    const briefViewSource = readFileSync(
      resolve(process.cwd(), 'src/components/brief/brief-builder-view.tsx'),
      'utf8',
    )
    expect(briefViewSource).toContain('normalizeUploadedDocumentMime')
    expect(briefViewSource).toContain('MAX_DOC_UPLOAD_BYTES')
    expect(briefViewSource).toContain('key="brief-next-btn"')
    expect(briefViewSource).toContain('key="brief-submit-btn"')
  })

  it('automatically sets nativeButton=false on Button when polymorphic render targets a non-button element such as <a>', () => {
    const linkButtonHtml = renderToStaticMarkup(
      createElement(Button, {
        render: createElement('a', { href: '/explore' }),
        children: 'Cari Desainer',
      }),
    )
    expect(linkButtonHtml).toContain('<a ')
    expect(linkButtonHtml).not.toContain('type="button"')
    expect(linkButtonHtml).toContain('role="button"')

    const nativeButtonHtml = renderToStaticMarkup(
      createElement(Button, {
        children: 'Simpan',
      }),
    )
    expect(nativeButtonHtml).toContain('<button ')
    expect(nativeButtonHtml).toContain('type="button"')
  })

  it('enables dev email/password auth strictly on local development and gates DevTestAuthDialog behind import.meta.env.DEV', () => {
    expect(
      isDevEmailPasswordEnabled(
        { BETTER_AUTH_URL: 'http://localhost:3000' },
        'development',
      ),
    ).toBe(true)
    expect(
      isDevEmailPasswordEnabled(
        { BETTER_AUTH_URL: 'http://localhost:3000' },
        'production',
      ),
    ).toBe(false)
    expect(
      isDevEmailPasswordEnabled(
        { BETTER_AUTH_URL: 'https://ruangdesain.id' },
        'development',
      ),
    ).toBe(false)

    const navbarSource = readFileSync(
      resolve(process.cwd(), 'src/components/landing/landing-navbar.tsx'),
      'utf8',
    )
    expect(navbarSource).toMatch(
      /import\.meta\.env\.DEV[\s\S]*?<DevTestAuthDialog/,
    )
  })
})
