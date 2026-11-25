import { pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'
import { orders } from './orders.ts'

export type MessageType = 'text' | 'image' | 'revision_note' | 'system'

export const messages = pgTable('messages', {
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
  attachmentUrl: text('attachment_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})
