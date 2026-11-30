import { sql } from 'drizzle-orm'
import { pgTable, text, timestamp, integer, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'
import { orders, offers } from './orders.ts'

export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'failed'

export const payments = pgTable(
  'payments',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    offerId: text('offer_id')
      .notNull()
      .references(() => offers.id),
    invoiceNumber: text('invoice_number').notNull().unique(),
    amount: integer('amount').notNull(), // Whole rupiah
    dokuPaymentUrl: text('doku_payment_url'),
    dokuSessionId: text('doku_session_id'),
    paymentMethod: text('payment_method'),
    status: text('status')
      .$type<PaymentStatus>()
      .default('pending')
      .notNull(),
    expiresAt: timestamp('expires_at'),
    paidAt: timestamp('paid_at'),
    rawNotification: text('raw_notification'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('payments_order_pending_uidx')
      .on(table.orderId)
      .where(sql`${table.status} = 'pending'`),
  ],
)

export type LedgerEntryType = 'payment_received' | 'escrow_release'

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    designerId: text('designer_id')
      .notNull()
      .references(() => user.id),
    entryType: text('entry_type')
      .$type<LedgerEntryType>()
      .notNull(),
    amount: integer('amount').notNull(), // Positive amount in IDR
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('ledger_entries_order_type_uidx').on(
      table.orderId,
      table.entryType,
    ),
  ],
)
