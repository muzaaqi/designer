import { pgTable, text, timestamp, boolean, integer } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'

export const designerProfiles = pgTable('designer_profiles', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  bio: text('bio'),
  startingPrice: integer('starting_price'), // Optional "starting from" price in IDR
  styles: text('styles').array().default([]).notNull(), // e.g. ['minimalist', 'japandi', 'scandinavian', 'industrial', 'modern']
  roomTypes: text('room_types').array().default([]).notNull(), // e.g. ['bedroom', 'living_room', 'kitchen', 'home_office']
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

export const portfolioItems = pgTable('portfolio_items', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  designerId: text('designer_id')
    .notNull()
    .references(() => designerProfiles.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  imageUrl: text('image_url').notNull(),
  category: text('category').notNull(), // Room category: bedroom, kitchen, living_room, etc.
  isCover: boolean('is_cover').default(false).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})
