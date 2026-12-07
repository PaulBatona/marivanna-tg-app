ALTER TABLE "order_items" DROP CONSTRAINT "order_items_ready_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "order_items" DROP COLUMN "ready_at";--> statement-breakpoint
ALTER TABLE "order_items" DROP COLUMN "ready_by";