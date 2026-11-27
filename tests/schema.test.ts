import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import {
  ORDER_STATUSES,
  MESSAGE_TYPES,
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
  messages,
  orders,
  portfolioItems,
  reviews,
} from '@/server/db/schema/index'
import { getSampleSeedDataset, seedDatabase } from '@/server/db/seed'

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
    const latestSqlFile = sqlFiles.at(-1)
    expect(latestSqlFile).toBeDefined()
    const latestSql = readFileSync(join(drizzleDir, String(latestSqlFile)), 'utf8')

    expect(latestSql).toContain('CREATE TABLE "favorites"')
    expect(latestSql).toContain('CREATE TABLE "reviews"')
    expect(latestSql).toContain('"city"')
    expect(latestSql).toContain('"last_seen_at"')
    expect(latestSql).toContain('"completion_year"')
    expect(latestSql).toContain('"decline_reason"')
    expect(latestSql).toContain('"attachment_key"')
    expect(latestSql).toContain('"read_at"')
    expect(latestSql).toContain('reviews_rating_range')
  })
})

describe('Task 4: Environment Template & Idempotent Seed', () => {
  it('documents all serverEnvSchema keys in .env.example', () => {
    const envExample = readFileSync(join(process.cwd(), '.env.example'), 'utf8')
    const expectedKeys = [
      'DATABASE_URL',
      'DATABASE_URL_POOLER',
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
