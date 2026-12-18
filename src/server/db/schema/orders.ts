import { sql } from 'drizzle-orm'
import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core'
import type {
  OfferStatus,
  OrderStatus,
  RevisionAddonStatus,
} from '../../../lib/schema/domain.ts'
import { user } from './auth.ts'

export type { OfferStatus, OrderStatus, RevisionAddonStatus }

export const briefs = pgTable('briefs', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  clientId: text('client_id')
    .notNull()
    .references(() => user.id),
  roomCategory: text('room_category').notNull(),
  lengthM: numeric('length_m', { precision: 5, scale: 2 }).notNull(),
  widthM: numeric('width_m', { precision: 5, scale: 2 }).notNull(),
  ceilingHeightM: numeric('ceiling_height_m', { precision: 5, scale: 2 }).notNull(),
  floorAreaM2: numeric('floor_area_m2', { precision: 6, scale: 2 }).notNull(),
  roomPhotos: text('room_photos').array().notNull(),
  sketchUrl: text('sketch_url'),
  stylePreference: text('style_preference').notNull(),
  budgetMin: integer('budget_min'),
  budgetMax: integer('budget_max'),
  constraintsNotes: text('constraints_notes'),
  inspirationUrls: text('inspiration_urls').array().default([]).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})

export const orders = pgTable(
  'orders',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    briefId: text('brief_id')
      .notNull()
      .references(() => briefs.id),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id),
    designerId: text('designer_id')
      .notNull()
      .references(() => user.id),
    status: text('status')
      .$type<OrderStatus>()
      .default('applied')
      .notNull(),
    declineReason: text('decline_reason'),
    activeOfferId: text('active_offer_id'),
    workStartedAt: timestamp('work_started_at'),
    deadlineAt: timestamp('deadline_at'),
    paymentExpiresAt: timestamp('payment_expires_at'),
    completedAt: timestamp('completed_at'),
    revisionsUsed: integer('revisions_used').default(0).notNull(),
    extraRevisionsGranted: integer('extra_revisions_granted').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_client_idx').on(table.clientId, table.createdAt),
    index('orders_designer_status_idx').on(table.designerId, table.status),
  ],
)

export const offers = pgTable(
  'offers',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    designerId: text('designer_id')
      .notNull()
      .references(() => user.id),
    price: integer('price').notNull(), // Whole rupiah > 0
    durationDays: integer('duration_days').notNull(),
    deliverables: text('deliverables').array().notNull(),
    maxRevisions: integer('max_revisions'),
    status: text('status')
      .$type<OfferStatus>()
      .default('pending')
      .notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('offers_order_idx').on(table.orderId)],
)

export const deliveries = pgTable(
  'deliveries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    versionLabel: text('version_label').notNull(),
    previewUrls: text('preview_urls').array().notNull(),
    finalFileKeys: text('final_file_keys').array().default([]).notNull(),
    designerNotes: text('designer_notes'),
    isFinalApproved: boolean('is_final_approved').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('deliveries_order_version_idx').on(table.orderId, table.versionNumber),
  ],
)

export const reviews = pgTable(
  'reviews',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    designerId: text('designer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reviews_order_uidx').on(table.orderId),
    index('reviews_designer_idx').on(table.designerId),
    check('reviews_rating_range', sql`${table.rating} >= 1 AND ${table.rating} <= 5`),
  ],
)

export const revisionAddons = pgTable(
  'revision_addons',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    designerId: text('designer_id')
      .notNull()
      .references(() => user.id),
    price: integer('price').notNull(),
    notes: text('notes'),
    status: text('status')
      .$type<RevisionAddonStatus>()
      .default('pending')
      .notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('revision_addons_order_idx').on(table.orderId),
    uniqueIndex('revision_addons_order_pending_uidx')
      .on(table.orderId)
      .where(sql`${table.status} = 'pending'`),
    check('revision_addons_price_positive', sql`${table.price} > 0`),
  ],
)
