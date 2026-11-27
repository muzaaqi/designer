import { sql } from 'drizzle-orm'
import { check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import type { MessageType } from '../../../lib/schema/domain.ts'
import { user } from './auth.ts'
import { orders } from './orders.ts'

export type { MessageType }

export const messages = pgTable(
  'messages',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    senderId: text('sender_id')
      .notNull()
      .references(() => user.id),
    messageType: text('message_type')
      .$type<MessageType>()
      .default('text')
      .notNull(),
    content: text('content').notNull(),
    attachmentKey: text('attachment_key'),
    attachmentName: text('attachment_name'),
    attachmentMime: text('attachment_mime'),
    attachmentSize: integer('attachment_size'),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_order_created_idx').on(table.orderId, table.createdAt),
    check(
      'messages_attachment_size_positive',
      sql`${table.attachmentSize} IS NULL OR ${table.attachmentSize} > 0`,
    ),
  ],
)
