CREATE TABLE "favorites" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"portfolio_item_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"client_id" text NOT NULL,
	"designer_id" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_rating_range" CHECK ("reviews"."rating" >= 1 AND "reviews"."rating" <= 5)
);
--> statement-breakpoint
ALTER TABLE "designer_profiles" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "designer_profiles" ADD COLUMN "last_seen_at" timestamp;--> statement-breakpoint
ALTER TABLE "portfolio_items" ADD COLUMN "completion_year" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "decline_reason" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attachment_key" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attachment_name" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attachment_mime" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attachment_size" integer;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "read_at" timestamp;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_portfolio_item_id_portfolio_items_id_fk" FOREIGN KEY ("portfolio_item_id") REFERENCES "public"."portfolio_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_designer_id_user_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "favorites_user_portfolio_uidx" ON "favorites" USING btree ("user_id","portfolio_item_id");--> statement-breakpoint
CREATE INDEX "favorites_user_idx" ON "favorites" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_order_uidx" ON "reviews" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "reviews_designer_idx" ON "reviews" USING btree ("designer_id");--> statement-breakpoint
CREATE INDEX "designer_profiles_city_idx" ON "designer_profiles" USING btree ("city");--> statement-breakpoint
CREATE INDEX "designer_profiles_last_seen_idx" ON "designer_profiles" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "portfolio_items_designer_sort_idx" ON "portfolio_items" USING btree ("designer_id","sort_order");--> statement-breakpoint
CREATE INDEX "portfolio_items_category_idx" ON "portfolio_items" USING btree ("category");--> statement-breakpoint
CREATE INDEX "deliveries_order_version_idx" ON "deliveries" USING btree ("order_id","version_number");--> statement-breakpoint
CREATE INDEX "offers_order_idx" ON "offers" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_client_idx" ON "orders" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_designer_status_idx" ON "orders" USING btree ("designer_id","status");--> statement-breakpoint
CREATE INDEX "messages_order_created_idx" ON "messages" USING btree ("order_id","created_at");--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "attachment_url";--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_attachment_size_positive" CHECK ("messages"."attachment_size" IS NULL OR "messages"."attachment_size" > 0);