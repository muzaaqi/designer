CREATE TABLE "revision_addons" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"designer_id" text NOT NULL,
	"price" integer NOT NULL,
	"notes" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"paid_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "revision_addons_price_positive" CHECK ("revision_addons"."price" > 0)
);
--> statement-breakpoint
DROP INDEX "ledger_entries_order_type_uidx";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "extra_revisions_granted" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "reference_id" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "revision_addon_id" text;--> statement-breakpoint
ALTER TABLE "revision_addons" ADD CONSTRAINT "revision_addons_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_addons" ADD CONSTRAINT "revision_addons_designer_id_user_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "revision_addons_order_idx" ON "revision_addons" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "revision_addons_order_pending_uidx" ON "revision_addons" USING btree ("order_id") WHERE "revision_addons"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_revision_addon_id_revision_addons_id_fk" FOREIGN KEY ("revision_addon_id") REFERENCES "public"."revision_addons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_reference_type_uidx" ON "ledger_entries" USING btree ("reference_id","entry_type") WHERE "ledger_entries"."reference_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_order_type_uidx" ON "ledger_entries" USING btree ("order_id","entry_type") WHERE "ledger_entries"."reference_id" IS NULL;