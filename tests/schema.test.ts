import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import {
  ORDER_STATUSES,
  MESSAGE_TYPES,
  REVISION_ADDON_STATUSES,
  chatMessageInputSchema,
  designerProfileInputSchema,
  favoriteToggleSchema,
  orderStatusSchema,
  portfolioItemInputSchema,
  reviewInputSchema,
} from '@/lib/schema/domain'
import {
  briefs,
  designerProfiles,
  favorites,
  ledgerEntries,
  messages,
  orders,
  payments,
  portfolioItems,
  reviews,
  revisionAddons,
} from '@/server/db/schema/index'
import { getSampleSeedDataset, seedDatabase } from '@/server/db/seed'
import { isDatabaseConfigured } from '@/server/services/landing'

describe('Task 1: Isomorphic Domain Schemas', () => {
  it('exposes all 13 PRD order lifecycle statuses including rejected', () => {
    expect(ORDER_STATUSES).toEqual([
      'applied',
      'offered',
      'declined',
      'rejected',
      'awaiting_payment',
      'consultation',
      'in_progress',
      'delivered',
      'revision_requested',
      'completed',
      'expired',
      'cancelled',
      'payment_expired',
    ])
    expect(orderStatusSchema.safeParse('rejected').success).toBe(true)
    expect(orderStatusSchema.safeParse('unknown').success).toBe(false)
  })

  it('validates review ratings strictly within integer 1..5', () => {
    expect(
      reviewInputSchema.safeParse({
        orderId: 'ord-1',
        rating: 5,
        comment: 'Desain ruang kerja rapi dan sesuai ukuran.',
      }).success,
    ).toBe(true)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 0 }).success).toBe(false)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 6 }).success).toBe(false)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 4.5 }).success).toBe(false)
  })

  it('validates portfolio completionYear bounds and optional city', () => {
    expect(
      designerProfileInputSchema.safeParse({
        bio: 'Fokus hunian tropis modern.',
        city: 'Bandung',
        startingPrice: 2500000,
        styles: ['Japandi'],
        roomTypes: ['bedroom'],
      }).success,
    ).toBe(true)

    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Kamar Tidur Utama',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 2025,
      }).success,
    ).toBe(true)
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Tahun Invalid',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 1800,
      }).success,
    ).toBe(false)
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Tahun Masa Depan',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 2099,
      }).success,
    ).toBe(false)
  })

  it('requires positive R2 metadata for chat image/file messages while permitting plain text', () => {
    expect(MESSAGE_TYPES).toContain('file')
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'text',
        content: 'Boleh kirim denah ukuran kamar?',
      }).success,
    ).toBe(true)
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'file',
        content: 'Terlampir denah PDF.',
        attachmentKey: 'orders/ord-1/chat/denah.pdf',
        attachmentName: 'denah.pdf',
        attachmentMime: 'application/pdf',
        attachmentSize: 245760,
      }).success,
    ).toBe(true)
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'file',
        content: 'File rusak',
        attachmentKey: '',
        attachmentSize: 0,
      }).success,
    ).toBe(false)
    expect(favoriteToggleSchema.safeParse({ portfolioItemId: 'port-1' }).success).toBe(true)
  })
})

describe('Task 2: Modular Drizzle Schemas & Constraints', () => {
  it('adds city, lastSeenAt, completionYear, and favorites with snake_case DB columns', () => {
    const profileCols = getTableColumns(designerProfiles)
    expect(profileCols.city.name).toBe('city')
    expect(profileCols.lastSeenAt.name).toBe('last_seen_at')

    const portfolioCols = getTableColumns(portfolioItems)
    expect(portfolioCols.completionYear.name).toBe('completion_year')

    expect(getTableName(favorites)).toBe('favorites')
    const favCols = getTableColumns(favorites)
    expect(favCols.userId.name).toBe('user_id')
    expect(favCols.portfolioItemId.name).toBe('portfolio_item_id')
    const favConfig = getTableConfig(favorites)
    expect(favConfig.indexes.some((idx) => idx.config.unique)).toBe(true)
  })

  it('adds declineReason, reviews table with unique order index and 1..5 check, and message R2/readAt columns', () => {
    const briefCols = getTableColumns(briefs)
    expect(briefCols.floorAreaM2.name).toBe('floor_area_m2')

    const orderCols = getTableColumns(orders)
    expect(orderCols.declineReason.name).toBe('decline_reason')

    expect(getTableName(reviews)).toBe('reviews')
    const revCols = getTableColumns(reviews)
    expect(revCols.orderId.name).toBe('order_id')
    expect(revCols.rating.name).toBe('rating')
    const revConfig = getTableConfig(reviews)
    expect(revConfig.indexes.some((idx) => idx.config.unique)).toBe(true)
    expect(revConfig.checks.some((c) => c.name === 'reviews_rating_range')).toBe(true)

    const msgCols = getTableColumns(messages)
    expect(msgCols.attachmentKey.name).toBe('attachment_key')
    expect(msgCols.attachmentName.name).toBe('attachment_name')
    expect(msgCols.attachmentMime.name).toBe('attachment_mime')
    expect(msgCols.attachmentSize.name).toBe('attachment_size')
    expect(msgCols.readAt.name).toBe('read_at')
    const msgConfig = getTableConfig(messages)
    expect(
      msgConfig.checks.some((c) => c.name === 'messages_attachment_size_positive'),
    ).toBe(true)
  })
})

describe('Task 3: Generated Migration Integrity', () => {
  it('generates migration SQL containing favorites, reviews, and altered columns', () => {
    const drizzleDir = join(process.cwd(), 'drizzle')
    const sqlFiles = readdirSync(drizzleDir).filter((f) => f.endsWith('.sql')).sort()
    expect(sqlFiles.length).toBeGreaterThanOrEqual(2)
    const phaseSql = sqlFiles
      .slice(1)
      .map((f) => readFileSync(join(drizzleDir, f), 'utf8'))
      .join('\n')

    expect(phaseSql).toContain('CREATE TABLE "favorites"')
    expect(phaseSql).toContain('CREATE TABLE "reviews"')
    expect(phaseSql).toContain('"city"')
    expect(phaseSql).toContain('"last_seen_at"')
    expect(phaseSql).toContain('"completion_year"')
    expect(phaseSql).toContain('"decline_reason"')
    expect(phaseSql).toContain('"attachment_key"')
    expect(phaseSql).toContain('"read_at"')
    expect(phaseSql).toContain('reviews_rating_range')
  })
})

describe('Task 4: Environment Template & Idempotent Seed', () => {
  it('documents all serverEnvSchema keys in .env.example', () => {
    const envExample = readFileSync(join(process.cwd(), '.env.example'), 'utf8')
    const expectedKeys = [
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'BETTER_AUTH_URL',
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'DOKU_CLIENT_ID',
      'DOKU_SECRET_KEY',
      'DOKU_IS_PRODUCTION',
      'DOKU_NOTIFICATION_PATH',
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET_NAME',
      'R2_PUBLIC_URL',
    ]
    for (const key of expectedKeys) {
      expect(envExample).toContain(`${key}=`)
    }
  })

  it('produces schema-valid deterministic seed records without fake ratings', () => {
    const data = getSampleSeedDataset()
    expect(data.admin.role).toBe('admin')
    expect(data.admin.email).toBe('admin@ruangdesain.id')
    expect(data.designers.length).toBeGreaterThanOrEqual(4)
    expect(data.portfolioItems.length).toBeGreaterThanOrEqual(6)

    for (const designer of data.designers) {
      expect(designerProfileInputSchema.safeParse(designer.profile).success).toBe(true)
    }
    for (const item of data.portfolioItems) {
      expect(portfolioItemInputSchema.safeParse(item).success).toBe(true)
    }
    for (const rev of data.reviews) {
      expect(reviewInputSchema.safeParse(rev).success).toBe(true)
    }
  })

  it('refuses seeding when DATABASE_URL is a dummy placeholder outside production', async () => {
    await expect(
      seedDatabase(undefined, {
        DATABASE_URL: 'postgresql://username:password@localhost:5432/mydb',
        nodeEnv: 'development',
      }),
    ).rejects.toThrow('DATABASE_URL')
  })
})

describe('Final Review Fixes (Important Findings)', () => {
  it('rejects non-HTTP imageUrl protocols such as javascript: and data:', () => {
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'XSS Scheme',
        imageUrl: 'javascript:alert(1)',
        category: 'bedroom',
      }).success,
    ).toBe(false)
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Data URI',
        imageUrl: 'data:image/png;base64,AAAA',
        category: 'bedroom',
      }).success,
    ).toBe(false)
  })

  it('validates chat image attachments, rejects partial/negative metadata, and allows explicit null text attachments', () => {
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'text',
        content: 'Tanpa lampiran',
        attachmentKey: null,
        attachmentName: null,
        attachmentMime: null,
        attachmentSize: null,
      }).success,
    ).toBe(true)

    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'image',
        content: 'Foto referensi',
        attachmentKey: 'orders/ord-1/chat/ref.webp',
        attachmentName: 'ref.webp',
        attachmentMime: 'image/webp',
        attachmentSize: 102400,
      }).success,
    ).toBe(true)

    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'image',
        content: 'Kurang nama file',
        attachmentKey: 'orders/ord-1/chat/ref.webp',
        attachmentMime: 'image/webp',
        attachmentSize: 1024,
      }).success,
    ).toBe(false)

    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'file',
        content: 'Ukuran negatif',
        attachmentKey: 'orders/ord-1/chat/a.pdf',
        attachmentName: 'a.pdf',
        attachmentMime: 'application/pdf',
        attachmentSize: -5,
      }).success,
    ).toBe(false)
  })

  it('enforces exact unique index names/columns, portfolio completion_year DB check, and migration SQL presence', () => {
    const favConfig = getTableConfig(favorites)
    const favUnique = favConfig.indexes.find(
      (idx) => idx.config.name === 'favorites_user_portfolio_uidx',
    )
    expect(favUnique?.config.unique).toBe(true)
    expect(
      favUnique?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['user_id', 'portfolio_item_id'])

    const revConfig = getTableConfig(reviews)
    const revUnique = revConfig.indexes.find(
      (idx) => idx.config.name === 'reviews_order_uidx',
    )
    expect(revUnique?.config.unique).toBe(true)
    expect(
      revUnique?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['order_id'])

    const portConfig = getTableConfig(portfolioItems)
    expect(
      portConfig.checks.some((c) => c.name === 'portfolio_items_completion_year_range'),
    ).toBe(true)

    const drizzleDir = join(process.cwd(), 'drizzle')
    const phaseSql = readdirSync(drizzleDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .slice(1)
      .map((f) => readFileSync(join(drizzleDir, f), 'utf8'))
      .join('\n')

    expect(phaseSql).toContain('favorites_user_portfolio_uidx')
    expect(phaseSql).toContain('reviews_order_uidx')
    expect(phaseSql).toContain('messages_attachment_size_positive')
    expect(phaseSql).toContain('portfolio_items_completion_year_range')
  })

  it('treats empty/whitespace DATABASE_URL as unconfigured in isDatabaseConfigured and seedDatabase', async () => {
    expect(isDatabaseConfigured('', 'development')).toBe(false)
    expect(isDatabaseConfigured('   ', 'production')).toBe(false)
    await expect(
      seedDatabase(undefined, {
        DATABASE_URL: '',
        nodeEnv: 'development',
      }),
    ).rejects.toThrow('DATABASE_URL')
  })

  it('defines revision_addons table, extra_revisions_granted, revision_addon_id, and partial ledger unique indexes', () => {
    expect(REVISION_ADDON_STATUSES).toEqual([
      'pending',
      'paid',
      'declined',
      'expired',
      'cancelled',
    ])

    const orderCols = getTableColumns(orders)
    expect(orderCols.extraRevisionsGranted.name).toBe('extra_revisions_granted')

    expect(getTableName(revisionAddons)).toBe('revision_addons')
    const addonCols = getTableColumns(revisionAddons)
    expect(addonCols.orderId.name).toBe('order_id')
    expect(addonCols.designerId.name).toBe('designer_id')
    expect(addonCols.price.name).toBe('price')
    expect(addonCols.status.name).toBe('status')
    expect(addonCols.expiresAt.name).toBe('expires_at')
    expect(addonCols.paidAt.name).toBe('paid_at')

    const addonConfig = getTableConfig(revisionAddons)
    const pendingAddonIdx = addonConfig.indexes.find(
      (idx) => idx.config.name === 'revision_addons_order_pending_uidx',
    )
    expect(pendingAddonIdx?.config.unique).toBe(true)
    expect(
      addonConfig.checks.some((c) => c.name === 'revision_addons_price_positive'),
    ).toBe(true)

    const paymentCols = getTableColumns(payments)
    expect(paymentCols.revisionAddonId.name).toBe('revision_addon_id')

    const ledgerCols = getTableColumns(ledgerEntries)
    expect(ledgerCols.referenceId.name).toBe('reference_id')
    const ledgerConfig = getTableConfig(ledgerEntries)
    const baseLedgerIdx = ledgerConfig.indexes.find(
      (idx) => idx.config.name === 'ledger_entries_order_type_uidx',
    )
    const addonLedgerIdx = ledgerConfig.indexes.find(
      (idx) => idx.config.name === 'ledger_entries_reference_type_uidx',
    )
    expect(baseLedgerIdx?.config.unique).toBe(true)
    expect(baseLedgerIdx?.config.where).toBeDefined()
    expect(addonLedgerIdx?.config.unique).toBe(true)
    expect(
      addonLedgerIdx?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['reference_id', 'entry_type'])
    expect(addonLedgerIdx?.config.where).toBeDefined()
  })
})
