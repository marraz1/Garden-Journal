CREATE TYPE "public"."plant_category" AS ENUM('vegetable', 'herb', 'berry', 'fruit_tree', 'shrub', 'ornamental');--> statement-breakpoint
-- Added nullable first so the migration applies on a table that already has rows.
ALTER TABLE "plant_catalog" ADD COLUMN "category" "plant_category";--> statement-breakpoint
ALTER TABLE "plant_catalog" ADD COLUMN "prune_from_month" integer;--> statement-breakpoint
ALTER TABLE "plant_catalog" ADD COLUMN "prune_to_month" integer;--> statement-breakpoint
-- Backfill: the V1 catalog only held vegetables, herbs and berries, and `family`
-- already separates herbs and berries. Everything else (including the
-- family = 'other' rows: rhubarb, horseradish, sweetcorn) is a vegetable.
UPDATE "plant_catalog" SET "category" = CASE
  WHEN "family" = 'herb' THEN 'herb'::"plant_category"
  WHEN "family" = 'berry' THEN 'berry'::"plant_category"
  ELSE 'vegetable'::"plant_category"
END WHERE "category" IS NULL;--> statement-breakpoint
-- Chives are an allium by rotation family but a herb in the kitchen garden.
UPDATE "plant_catalog" SET "category" = 'herb' WHERE "name_lt" = 'Laiškiniai svogūnai';--> statement-breakpoint
ALTER TABLE "plant_catalog" ALTER COLUMN "category" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "plant_catalog_category_idx" ON "plant_catalog" USING btree ("category");
