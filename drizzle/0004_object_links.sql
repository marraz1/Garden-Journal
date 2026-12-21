-- The composite FK on "bed" needs this unique key to exist first.
CREATE UNIQUE INDEX "garden_object_id_kind_idx" ON "garden_object" USING btree ("id","kind");--> statement-breakpoint
ALTER TABLE "plant" ALTER COLUMN "bed_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "bed" ADD COLUMN "object_id" text;--> statement-breakpoint
ALTER TABLE "bed" ADD COLUMN "object_kind" "object_kind";--> statement-breakpoint
ALTER TABLE "plant" ADD COLUMN "object_id" text;--> statement-breakpoint
ALTER TABLE "progress_log" ADD COLUMN "object_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "object_id" text;--> statement-breakpoint
-- Composite (object_id, object_kind) FK + check pin the linked object to kind = 'bed'.
ALTER TABLE "bed" ADD CONSTRAINT "bed_object_kind_fk" FOREIGN KEY ("object_id","object_kind") REFERENCES "public"."garden_object"("id","kind") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant" ADD CONSTRAINT "plant_object_id_garden_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."garden_object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "progress_log" ADD CONSTRAINT "progress_log_object_id_garden_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."garden_object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_object_id_garden_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."garden_object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bed_object_idx" ON "bed" USING btree ("object_id");--> statement-breakpoint
CREATE INDEX "plant_object_idx" ON "plant" USING btree ("object_id");--> statement-breakpoint
CREATE INDEX "progress_log_object_idx" ON "progress_log" USING btree ("object_id");--> statement-breakpoint
CREATE INDEX "task_object_idx" ON "task" USING btree ("object_id");--> statement-breakpoint
ALTER TABLE "bed" ADD CONSTRAINT "bed_object_kind_chk" CHECK (("bed"."object_id" IS NULL AND "bed"."object_kind" IS NULL) OR ("bed"."object_id" IS NOT NULL AND "bed"."object_kind" IS NOT NULL AND "bed"."object_kind" = 'bed'));--> statement-breakpoint
ALTER TABLE "plant" ADD CONSTRAINT "plant_location_chk" CHECK ("plant"."bed_id" IS NOT NULL OR "plant"."object_id" IS NOT NULL);