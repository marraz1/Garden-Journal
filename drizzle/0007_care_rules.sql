CREATE TABLE "care_rule" (
	"id" text PRIMARY KEY NOT NULL,
	"species_id" text NOT NULL,
	"task_type" "task_type" NOT NULL,
	"variety_groups" text[] NOT NULL,
	"age_min_years" smallint,
	"age_max_years" smallint,
	"regions" text[] NOT NULL,
	"window_from" text NOT NULL,
	"window_to" text NOT NULL,
	"recurrence" jsonb,
	"title_en" text NOT NULL,
	"title_lt" text NOT NULL,
	"reason_en" text NOT NULL,
	"reason_lt" text NOT NULL,
	"spring_shiftable" boolean NOT NULL,
	"source_id" text NOT NULL,
	"safety" text
);
--> statement-breakpoint
CREATE TABLE "care_source" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"retrieved" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_species" (
	"id" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_lt" text NOT NULL,
	"latin" text NOT NULL,
	"catalog_name" text
);
--> statement-breakpoint
CREATE TABLE "care_variety" (
	"id" text PRIMARY KEY NOT NULL,
	"species_id" text NOT NULL,
	"name" text NOT NULL,
	"group_id" text NOT NULL,
	"aliases" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_variety_group" (
	"species_id" text NOT NULL,
	"group_id" text NOT NULL,
	"label_en" text NOT NULL,
	"label_lt" text NOT NULL,
	CONSTRAINT "care_variety_group_species_id_group_id_pk" PRIMARY KEY("species_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "care_rule" ADD CONSTRAINT "care_rule_species_id_care_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."care_species"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_rule" ADD CONSTRAINT "care_rule_source_id_care_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."care_source"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_variety" ADD CONSTRAINT "care_variety_group_fk" FOREIGN KEY ("species_id","group_id") REFERENCES "public"."care_variety_group"("species_id","group_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_variety_group" ADD CONSTRAINT "care_variety_group_species_id_care_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."care_species"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "care_rule_species_idx" ON "care_rule" USING btree ("species_id");--> statement-breakpoint
CREATE INDEX "care_rule_source_idx" ON "care_rule" USING btree ("source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "care_source_url_title_retrieved_idx" ON "care_source" USING btree ("url","title","retrieved");--> statement-breakpoint
CREATE INDEX "care_variety_species_idx" ON "care_variety" USING btree ("species_id");