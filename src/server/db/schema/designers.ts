import { sql } from 'drizzle-orm'
import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { RoomCategory } from '../../../lib/schema/domain.ts'
import { user } from './auth.ts'

export const designerProfiles = pgTable(
  'designer_profiles',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: 'cascade' }),
    bio: text('bio'),
    city: text('city'),
    startingPrice: integer('starting_price'), // Optional "starting from" price in IDR
    styles: text('styles').array().default([]).notNull(),
    roomTypes: text('room_types').$type<RoomCategory[]>().array().default([]).notNull(),
    lastSeenAt: timestamp('last_seen_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('designer_profiles_city_idx').on(table.city),
    index('designer_profiles_last_seen_idx').on(table.lastSeenAt),
  ],
)

export const portfolioItems = pgTable(
  'portfolio_items',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    designerId: text('designer_id')
      .notNull()
      .references(() => designerProfiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    imageUrl: text('image_url').notNull(),
    category: text('category').$type<RoomCategory>().notNull(),
    completionYear: integer('completion_year'),
    isCover: boolean('is_cover').default(false).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('portfolio_items_designer_sort_idx').on(table.designerId, table.sortOrder),
    index('portfolio_items_category_idx').on(table.category),
    check(
      'portfolio_items_completion_year_range',
      sql`${table.completionYear} IS NULL OR (${table.completionYear} >= 1980 AND ${table.completionYear} <= 2100)`,
    ),
  ],
)

export const favorites = pgTable(
  'favorites',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    portfolioItemId: text('portfolio_item_id')
      .notNull()
      .references(() => portfolioItems.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('favorites_user_portfolio_uidx').on(table.userId, table.portfolioItemId),
    index('favorites_user_idx').on(table.userId),
  ],
)
