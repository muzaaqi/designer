import { pgTable, text, timestamp, boolean, integer, numeric } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'

export const briefs = pgTable('briefs', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  clientId: text('client_id')
    .notNull()
    .references(() => user.id),
  roomCategory: text('room_category').notNull(), // bedroom, bathroom, kitchen, living room, home office, corridor, balcony
  lengthM: numeric('length_m', { precision: 5, scale: 2 }).notNull(),
  widthM: numeric('width_m', { precision: 5, scale: 2 }).notNull(),
  ceilingHeightM: numeric('ceiling_height_m', { precision: 5, scale: 2 }).notNull(),
  floorAreaM2: numeric('floor_area_m2', { precision: 6, scale: 2 }).notNull(),
  roomPhotos: text('room_photos').array().notNull(), // Min 2 photos
  sketchUrl: text('sketch_url'),
  stylePreference: text('style_preference').notNull(),
  budgetMin: integer('budget_min'),
  budgetMax: integer('budget_max'),
  constraintsNotes: text('constraints_notes'),
  inspirationUrls: text('inspiration_urls').array().default([]).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})

export type OrderStatus =
  | 'applied'
  | 'offered'
  | 'declined'
  | 'awaiting_payment'
  | 'consultation'
  | 'in_progress'
  | 'delivered'
  | 'revision_requested'
  | 'completed'
  | 'expired'
  | 'cancelled'
  | 'payment_expired'

export const orders = pgTable('orders', {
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
  activeOfferId: text('active_offer_id'),
  workStartedAt: timestamp('work_started_at'),
  deadlineAt: timestamp('deadline_at'),
  completedAt: timestamp('completed_at'),
  revisionsUsed: integer('revisions_used').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'superseded' | 'expired'

export const offers = pgTable('offers', {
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
  deliverables: text('deliverables').array().notNull(), // e.g. ['2D layout', '3D renders', 'technical drawings']
  maxRevisions: integer('max_revisions'), // Optional limit
  status: text('status')
    .$type<OfferStatus>()
    .default('pending')
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})

export const deliveries = pgTable('deliveries', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(), // 1, 2, 3...
  versionLabel: text('version_label').notNull(), // 'v1', 'v2', 'Final'
  previewUrls: text('preview_urls').array().notNull(), // Compressed WebP previews
  finalFileKeys: text('final_file_keys').array().default([]).notNull(), // R2 object keys for uncompressed files
  designerNotes: text('designer_notes'),
  isFinalApproved: boolean('is_final_approved').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})
