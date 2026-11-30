ALTER TABLE "orders" ADD COLUMN "payment_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "expires_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_order_type_uidx" ON "ledger_entries" USING btree ("order_id","entry_type");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_order_pending_uidx" ON "payments" USING btree ("order_id") WHERE "payments"."status" = 'pending';