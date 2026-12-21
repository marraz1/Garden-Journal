CREATE TYPE "public"."object_kind" AS ENUM('bed', 'patch', 'tree', 'bush', 'plant', 'greenhouse', 'lawn', 'building', 'hedge', 'path', 'water', 'other');--> statement-breakpoint
CREATE TABLE "garden_object" (
	"id" text PRIMARY KEY NOT NULL,
	"garden_id" text NOT NULL,
	"kind" "object_kind" NOT NULL,
	"name" text,
	"catalog_id" text,
	"geometry" jsonb NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "boundary" jsonb;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "area_m2" numeric;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "origin_lat" double precision;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "origin_lng" double precision;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "bearing_deg" real DEFAULT 0;--> statement-breakpoint
ALTER TABLE "garden" ADD COLUMN "map_veil" smallint DEFAULT 55;--> statement-breakpoint
ALTER TABLE "garden_object" ADD CONSTRAINT "garden_object_garden_id_garden_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."garden"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_object" ADD CONSTRAINT "garden_object_catalog_id_plant_catalog_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."plant_catalog"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_object" ADD CONSTRAINT "garden_object_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garden_object_garden_idx" ON "garden_object" USING btree ("garden_id","kind");--> statement-breakpoint
-- Carry V1 data into the V2 columns. Additive and idempotent: old columns stay
-- until every caller is migrated; boundary stays NULL for V1 gardens.
UPDATE "garden" SET "area_m2" = "size_m2" WHERE "size_m2" IS NOT NULL AND "area_m2" IS NULL;--> statement-breakpoint
UPDATE "garden" SET "address" = "location" WHERE "location" IS NOT NULL AND "address" IS NULL;
