import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { AdapterAccountType } from "next-auth/adapters";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

/* -------------------------------------------------------------------------- */
/* Auth.js adapter tables                                                     */
/* -------------------------------------------------------------------------- */

export const users = pgTable("user", {
  id: id(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
  // Null for accounts created through an OAuth provider — those users have no
  // password to check. Never selected into anything the client can see.
  passwordHash: text("password_hash"),
  // Preferred UI locale, remembered across devices.
  locale: text("locale"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Password reset links. Only a SHA-256 hash of the token is stored, so a leaked
 * database snapshot cannot be used to take over accounts; the raw token exists
 * only in the email that was sent.
 */
export const passwordResetTokens = pgTable(
  "password_reset_token",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("password_reset_token_hash_idx").on(t.tokenHash),
    index("password_reset_token_user_idx").on(t.userId),
  ],
);

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [primaryKey({ columns: [account.provider, account.providerAccountId] })],
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (vt) => [primaryKey({ columns: [vt.identifier, vt.token] })],
);

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const memberRole = pgEnum("member_role", ["owner", "editor", "viewer"]);
export const sunExposure = pgEnum("sun_exposure", ["full", "partial", "shade"]);
export const plantStatus = pgEnum("plant_status", ["planned", "planted", "harvesting", "removed"]);
export const taskType = pgEnum("task_type", [
  "watering",
  "fertilizing",
  "sowing",
  "planting",
  "weeding",
  "pruning",
  "harvest",
  "other",
  "spraying",
]);
export const taskStatus = pgEnum("task_status", ["open", "done", "skipped"]);
/** Broad catalog grouping for pickers and filters; orthogonal to `family` (rotation). */
export const plantCategory = pgEnum("plant_category", [
  "vegetable",
  "herb",
  "berry",
  "fruit_tree",
  "shrub",
  "ornamental",
]);

export const plantFamily = pgEnum("plant_family", [
  "leafy",
  "nightshade",
  "root",
  "legume",
  "brassica",
  "allium",
  "cucurbit",
  "herb",
  "berry",
  "other",
]);

/* -------------------------------------------------------------------------- */
/* Gardens and membership                                                     */
/* -------------------------------------------------------------------------- */

export const gardens = pgTable(
  "garden",
  {
    id: id(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    location: text("location"),
    sizeM2: integer("size_m2"),
    // V2 map fields (app_requirements/sodo-app-v2-zemelapio-planas.md §5.1).
    // `location`/`size_m2` are kept for V1 callers until they are migrated;
    // the migration backfills `address`/`area_m2` from them.
    boundary: jsonb("boundary").$type<{ type: "Polygon"; coordinates: number[][][] }>(),
    areaM2: numeric("area_m2"),
    address: text("address"),
    originLat: doublePrecision("origin_lat"),
    originLng: doublePrecision("origin_lng"),
    bearingDeg: real("bearing_deg").default(0),
    mapVeil: smallint("map_veil").default(55),
    // Plan editor canvas size, in grid cells.
    gridCols: integer("grid_cols").notNull().default(12),
    gridRows: integer("grid_rows").notNull().default(12),
    // Uploaded-image background (IMG-05). An image garden is one whose
    // `background_url` is set; map and V1 gardens keep all five NULL. The
    // origin of an image garden stays 0/0 (see `IMAGE_GARDEN_ORIGIN`).
    backgroundUrl: text("background_url"),
    backgroundPathname: text("background_pathname"),
    backgroundWidthPx: integer("background_width_px"),
    backgroundHeightPx: integer("background_height_px"),
    backgroundMPerPx: doublePrecision("background_m_per_px"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("garden_owner_idx").on(t.ownerId),
    // All five background columns are NULL, or all set with positive sizes.
    check(
      "garden_background_chk",
      sql`(${t.backgroundUrl} IS NULL AND ${t.backgroundPathname} IS NULL AND ${t.backgroundWidthPx} IS NULL AND ${t.backgroundHeightPx} IS NULL AND ${t.backgroundMPerPx} IS NULL) OR (${t.backgroundUrl} IS NOT NULL AND ${t.backgroundPathname} IS NOT NULL AND ${t.backgroundWidthPx} IS NOT NULL AND ${t.backgroundHeightPx} IS NOT NULL AND ${t.backgroundMPerPx} IS NOT NULL AND ${t.backgroundWidthPx} > 0 AND ${t.backgroundHeightPx} > 0 AND ${t.backgroundMPerPx} > 0 AND ${t.backgroundMPerPx} < 'Infinity'::double precision)`,
    ),
  ],
);

export const gardenMembers = pgTable(
  "garden_member",
  {
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("viewer"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.gardenId, t.userId] }),
    index("garden_member_user_idx").on(t.userId),
  ],
);

export const gardenInvites = pgTable(
  "garden_invite",
  {
    id: id(),
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    role: memberRole("role").notNull().default("editor"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses").notNull().default(10),
    useCount: integer("use_count").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("garden_invite_token_idx").on(t.token),
    index("garden_invite_garden_idx").on(t.gardenId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Beds, catalog, plants                                                      */
/* -------------------------------------------------------------------------- */

export const objectKind = pgEnum("object_kind", [
  "bed",
  "patch",
  "tree",
  "bush",
  "plant",
  "greenhouse",
  "lawn",
  "building",
  "hedge",
  "path",
  "water",
  "other",
]);

export const beds = pgTable(
  "bed",
  {
    id: id(),
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    gridX: integer("grid_x").notNull().default(0),
    gridY: integer("grid_y").notNull().default(0),
    gridW: integer("grid_w").notNull().default(2),
    gridH: integer("grid_h").notNull().default(1),
    // Explicit colour override; when null the dominant plant family decides.
    colorKey: plantFamily("color_key"),
    sunExposure: sunExposure("sun_exposure"),
    soilType: text("soil_type"),
    notes: text("notes"),
    // V2: the map object this bed is the detail row of; null for V1 gardens.
    objectId: text("object_id"),
    // Always 'bed' when object_id is set. Exists only so the composite FK below
    // can prove the linked garden_object has kind = 'bed' (a plain FK cannot).
    objectKind: objectKind("object_kind"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bed_garden_idx").on(t.gardenId),
    // One bed detail row per object.
    uniqueIndex("bed_object_idx").on(t.objectId),
    // ON DELETE SET NULL (not CASCADE): bed -> plant/task are ON DELETE CASCADE,
    // so cascading would silently wipe the bed's plants and tasks. Set null
    // returns the bed to its V1 "unlinked" state; the delete action decides.
    // MATCH SIMPLE: the FK is skipped while both columns are null (V1 beds).
    foreignKey({
      name: "bed_object_kind_fk",
      columns: [t.objectId, t.objectKind],
      foreignColumns: [gardenObjects.id, gardenObjects.kind],
    }).onDelete("set null"),
    // Both columns set together, and the kind is 'bed'. The explicit IS NOT NULL
    // matters: a NULL kind would make the check UNKNOWN (= pass) and bypass the FK.
    check(
      "bed_object_kind_chk",
      sql`(${t.objectId} IS NULL AND ${t.objectKind} IS NULL) OR (${t.objectId} IS NOT NULL AND ${t.objectKind} IS NOT NULL AND ${t.objectKind} = 'bed')`,
    ),
  ],
);

export const plantCatalog = pgTable(
  "plant_catalog",
  {
    id: id(),
    nameLt: text("name_lt").notNull(),
    nameEn: text("name_en").notNull(),
    latinName: text("latin_name"),
    family: plantFamily("family").notNull().default("other"),
    category: plantCategory("category").notNull(),
    spacingCm: integer("spacing_cm"),
    daysToMaturity: integer("days_to_maturity"),
    // Lithuanian climate windows, stored as month numbers 1-12.
    sowFromMonth: integer("sow_from_month"),
    sowToMonth: integer("sow_to_month"),
    harvestFromMonth: integer("harvest_from_month"),
    harvestToMonth: integer("harvest_to_month"),
    // Main pruning window; set for trees and shrubs.
    pruneFromMonth: integer("prune_from_month"),
    pruneToMonth: integer("prune_to_month"),
    careNotesLt: text("care_notes_lt"),
    careNotesEn: text("care_notes_en"),
  },
  (t) => [
    index("plant_catalog_family_idx").on(t.family),
    index("plant_catalog_category_idx").on(t.category),
    // Lets `npm run db:seed` upsert rather than duplicate on every run.
    uniqueIndex("plant_catalog_name_lt_idx").on(t.nameLt),
  ],
);

export const plants = pgTable(
  "plant",
  {
    id: id(),
    // V2: nullable - a plant can be a standalone map object or live in a greenhouse.
    bedId: text("bed_id").references(() => beds.id, { onDelete: "cascade" }),
    // CASCADE, not SET NULL: a standalone plant (bed_id null) would violate
    // plant_location_chk if its object vanished, which would block the delete.
    objectId: text("object_id").references(() => gardenObjects.id, { onDelete: "cascade" }),
    catalogId: text("catalog_id").references(() => plantCatalog.id, { onDelete: "set null" }),
    // Used when the plant is not in the catalog.
    freeformName: text("freeform_name"),
    variety: text("variety"),
    quantity: integer("quantity"),
    plantedDate: date("planted_date"),
    expectedHarvestDate: date("expected_harvest_date"),
    status: plantStatus("status").notNull().default("planned"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("plant_bed_idx").on(t.bedId),
    index("plant_object_idx").on(t.objectId),
    index("plant_harvest_idx").on(t.expectedHarvestDate),
    check("plant_location_chk", sql`${t.bedId} IS NOT NULL OR ${t.objectId} IS NOT NULL`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Map objects (V2)                                                           */
/* -------------------------------------------------------------------------- */

export const gardenObjects = pgTable(
  "garden_object",
  {
    id: id(),
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    kind: objectKind("kind").notNull(),
    name: text("name"),
    // Tree, bush, plant.
    catalogId: text("catalog_id").references(() => plantCatalog.id, { onDelete: "set null" }),
    // Local-metre geometry relative to the garden origin; validated by Zod.
    geometry: jsonb("geometry").notNull(),
    // Per-kind fields (variety, planting year, ...); validated by Zod per kind.
    attributes: jsonb("attributes").notNull().default({}),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("garden_object_garden_idx").on(t.gardenId, t.kind),
    // Target of bed_object_kind_fk (a FK needs a unique key over id + kind).
    uniqueIndex("garden_object_id_kind_idx").on(t.id, t.kind),
  ],
);

/* -------------------------------------------------------------------------- */
/* Tasks                                                                      */
/* -------------------------------------------------------------------------- */

export const tasks = pgTable(
  "task",
  {
    id: id(),
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    bedId: text("bed_id").references(() => beds.id, { onDelete: "cascade" }),
    plantId: text("plant_id").references(() => plants.id, { onDelete: "cascade" }),
    // V2: the single "Object" the task is about; the task outlives the object.
    objectId: text("object_id").references(() => gardenObjects.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    notes: text("notes"),
    type: taskType("type").notNull().default("other"),
    dueDate: date("due_date").notNull(),
    // Serialised RecurrenceRule (see src/lib/recurrence.ts); null = one-off.
    recurrence: jsonb("recurrence").$type<{
      freq: "daily" | "weekly" | "monthly";
      interval: number;
      weekdays?: number[];
    }>(),
    recurrenceEndsAt: date("recurrence_ends_at"),
    // Shared id across every occurrence generated from one recurring task.
    seriesId: text("series_id"),
    status: taskStatus("status").notNull().default("open"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by").references(() => users.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("task_garden_due_idx").on(t.gardenId, t.dueDate),
    index("task_status_idx").on(t.gardenId, t.status),
    index("task_bed_idx").on(t.bedId),
    index("task_plant_idx").on(t.plantId),
    index("task_object_idx").on(t.objectId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Progress journal                                                           */
/* -------------------------------------------------------------------------- */

export const progressLogs = pgTable(
  "progress_log",
  {
    id: id(),
    gardenId: text("garden_id")
      .notNull()
      .references(() => gardens.id, { onDelete: "cascade" }),
    bedId: text("bed_id").references(() => beds.id, { onDelete: "set null" }),
    plantId: text("plant_id").references(() => plants.id, { onDelete: "set null" }),
    // V2: the log outlives the object.
    objectId: text("object_id").references(() => gardenObjects.id, { onDelete: "set null" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
    // Optional free-form measurements: harvest weight, height, etc.
    metrics: jsonb("metrics").$type<Record<string, number | string>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("progress_log_garden_idx").on(t.gardenId, t.occurredAt),
    index("progress_log_bed_idx").on(t.bedId),
    index("progress_log_plant_idx").on(t.plantId),
    index("progress_log_object_idx").on(t.objectId),
  ],
);

export const progressPhotos = pgTable(
  "progress_photo",
  {
    id: id(),
    logId: text("log_id")
      .notNull()
      .references(() => progressLogs.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    pathname: text("pathname").notNull(),
    width: integer("width"),
    height: integer("height"),
    sortOrder: integer("sort_order").notNull().default(0),
    isCover: boolean("is_cover").notNull().default(false),
  },
  (t) => [index("progress_photo_log_idx").on(t.logId)],
);

/* -------------------------------------------------------------------------- */
/* Care rules (AW-53): mirror of data/care-rules/ + data/varieties.json       */
/* Loaded by `npm run db:seed:care`; the JSON files stay the source of truth. */
/* -------------------------------------------------------------------------- */

export const careSpecies = pgTable("care_species", {
  /** Stable species id from the rule file, e.g. "apple". */
  id: text("id").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameLt: text("name_lt").notNull(),
  latin: text("latin").notNull(),
  /** plant_catalog.name_lt when a catalogue entry exists. Not a FK: the catalog is seeded separately. */
  catalogName: text("catalog_name"),
});

export const careVarietyGroups = pgTable(
  "care_variety_group",
  {
    speciesId: text("species_id")
      .notNull()
      .references(() => careSpecies.id, { onDelete: "cascade" }),
    /** Group id from the species file, e.g. "summer". */
    groupId: text("group_id").notNull(),
    labelEn: text("label_en").notNull(),
    labelLt: text("label_lt").notNull(),
  },
  (t) => [primaryKey({ columns: [t.speciesId, t.groupId] })],
);

export const careSources = pgTable(
  "care_source",
  {
    /** Deterministic hash of (url, title, retrieved), so identical sources collapse. */
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    retrieved: date("retrieved", { mode: "string" }).notNull(),
  },
  (t) => [uniqueIndex("care_source_url_title_retrieved_idx").on(t.url, t.title, t.retrieved)],
);

export const careRules = pgTable(
  "care_rule",
  {
    /** Stable rule id, e.g. "apple.prune.formative". Never renamed once published. */
    id: text("id").primaryKey(),
    speciesId: text("species_id")
      .notNull()
      .references(() => careSpecies.id, { onDelete: "cascade" }),
    taskType: taskType("task_type").notNull(),
    /** Group ids declared for the species, or ["*"]. */
    varietyGroups: text("variety_groups").array().notNull(),
    ageMinYears: smallint("age_min_years"),
    ageMaxYears: smallint("age_max_years"),
    regions: text("regions").array().notNull(),
    /** MM-DD, Vilnius baseline. */
    windowFrom: text("window_from").notNull(),
    windowTo: text("window_to").notNull(),
    /** {freq, interval, weekdays?} or null for a one-off per season. */
    recurrence: jsonb("recurrence").$type<{
      freq: "daily" | "weekly" | "monthly";
      interval: number;
      weekdays?: number[];
    } | null>(),
    titleEn: text("title_en").notNull(),
    titleLt: text("title_lt").notNull(),
    reasonEn: text("reason_en").notNull(),
    reasonLt: text("reason_lt").notNull(),
    springShiftable: boolean("spring_shiftable").notNull(),
    sourceId: text("source_id")
      .notNull()
      .references(() => careSources.id),
    /** "label-notice" for spraying rules, otherwise null. */
    safety: text("safety"),
  },
  (t) => [
    index("care_rule_species_idx").on(t.speciesId),
    index("care_rule_source_idx").on(t.sourceId),
  ],
);

export const careVarieties = pgTable(
  "care_variety",
  {
    /** Deterministic: "<species>:<normalised name>". */
    id: text("id").primaryKey(),
    speciesId: text("species_id").notNull(),
    name: text("name").notNull(),
    groupId: text("group_id").notNull(),
    aliases: text("aliases").array().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.speciesId, t.groupId],
      foreignColumns: [careVarietyGroups.speciesId, careVarietyGroups.groupId],
      name: "care_variety_group_fk",
    }).onDelete("cascade"),
    index("care_variety_species_idx").on(t.speciesId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Inferred types                                                             */
/* -------------------------------------------------------------------------- */

export type User = typeof users.$inferSelect;
export type Garden = typeof gardens.$inferSelect;
export type GardenMember = typeof gardenMembers.$inferSelect;
export type GardenInvite = typeof gardenInvites.$inferSelect;
export type Bed = typeof beds.$inferSelect;
export type PlantCatalogEntry = typeof plantCatalog.$inferSelect;
export type Plant = typeof plants.$inferSelect;
export type GardenObject = typeof gardenObjects.$inferSelect;
export type ObjectKind = (typeof objectKind.enumValues)[number];
export type Task = typeof tasks.$inferSelect;
export type ProgressLog = typeof progressLogs.$inferSelect;
export type ProgressPhoto = typeof progressPhotos.$inferSelect;
export type MemberRole = (typeof memberRole.enumValues)[number];
export type PlantFamily = (typeof plantFamily.enumValues)[number];
export type TaskType = (typeof taskType.enumValues)[number];

export type CareRuleRow = typeof careRules.$inferSelect;

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
