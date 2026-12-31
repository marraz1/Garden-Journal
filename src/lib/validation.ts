import { z } from "zod";
import type { ObjectKind } from "@/db/schema";
import { TASK_TYPES } from "@/lib/task-types";
import { CARE_TASK_TYPES, SAFE_ID, dateOnlySchema } from "@/lib/care/schema";

/** Shared between the client forms (React Hook Form) and the server actions. */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalidDate");

/**
 * Characters that render as nothing: whitespace, NBSP, zero-width space/joiners
 * (U+200B-200D), the LRM/RLM marks and bidi embeddings/overrides (U+200E-200F,
 * U+202A-202E), word joiner, bidi isolates (U+2066-2069) and the BOM, plus the characters that
 * render blank without being whitespace: the Braille blank U+2800, the Hangul fillers
 * U+3164 and U+115F, the soft hyphen U+00AD and the combining grapheme joiner U+034F.
 * A name made only of these looks empty, so it is rejected; legitimate letters are
 * untouched. This set is only used to ask "is anything visible?": it never strips
 * text that is stored (a ZWJ inside an emoji sequence or a soft hyphen in a word stays).
 */
export const INVISIBLE_CHARS =
  /[\s\u00a0\u00ad\u034f\u115f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\u2800\u3164\ufeff]/g;
export const hasVisibleChar = (v: string) => v.replace(INVISIBLE_CHARS, "").length > 0;

/**
 * Required label fields: garden name, bed name, task title. A label of only invisible
 * characters is as empty as a blank one, so the visible-character check belongs with the
 * trim/min(1) it extends. Optional free text (notes, plant free-form names) does not use
 * this helper and is not affected.
 */
const trimmed = (max: number) =>
  z.string().trim().min(1, "required").max(max, "tooLong").refine(hasVisibleChar, "required");

/* Authentication -------------------------------------------------------- */

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "tooLong")
  .pipe(z.email("invalidEmail"));

// Strength is checked separately by checkPasswordStrength so the reason can be
// reported precisely; here we only bound the length.
const password = z.string().min(1, "required").max(200, "passwordTooLong");

export const signUpSchema = z.object({
  name: z.string().trim().max(80, "tooLong").optional().or(z.literal("")),
  email,
  password,
});

export const signInSchema = z.object({ email, password });

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "required").max(200),
  password,
});

/* Gardens --------------------------------------------------------------- */

export const gardenSchema = z.object({
  name: trimmed(80),
  location: z.string().trim().max(120).optional().or(z.literal("")),
  sizeM2: z.coerce.number().int().min(1).max(1_000_000).optional(),
  gridCols: z.coerce.number().int().min(4).max(30).default(12),
  gridRows: z.coerce.number().int().min(4).max(30).default(12),
});
export type GardenInput = z.infer<typeof gardenSchema>;

export const plantFamilyValues = [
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
] as const;

export const bedSchema = z.object({
  name: trimmed(60),
  gridX: z.coerce.number().int().min(0).max(60).default(0),
  gridY: z.coerce.number().int().min(0).max(60).default(0),
  gridW: z.coerce.number().int().min(1).max(30).default(2),
  gridH: z.coerce.number().int().min(1).max(30).default(1),
  colorKey: z.enum(plantFamilyValues).nullable().optional(),
  sunExposure: z.enum(["full", "partial", "shade"]).nullable().optional(),
  soilType: z.string().trim().max(60).optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});
export type BedInput = z.infer<typeof bedSchema>;

export const bedPositionSchema = z.object({
  id: z.string().min(1),
  gridX: z.coerce.number().int().min(0).max(60),
  gridY: z.coerce.number().int().min(0).max(60),
  gridW: z.coerce.number().int().min(1).max(30),
  gridH: z.coerce.number().int().min(1).max(30),
});

export const plantSchema = z
  .object({
    bedId: z.string().min(1),
    catalogId: z.string().min(1).nullable().optional(),
    freeformName: z.string().trim().max(80).optional().or(z.literal("")),
    variety: z.string().trim().max(80).optional().or(z.literal("")),
    quantity: z.coerce.number().int().min(1).max(10_000).optional(),
    plantedDate: isoDate.optional().or(z.literal("")),
    expectedHarvestDate: isoDate.optional().or(z.literal("")),
    status: z.enum(["planned", "planted", "harvesting", "removed"]).default("planned"),
  })
  // A plant is either a catalog entry or a free-text name — never neither.
  .refine((v) => Boolean(v.catalogId) || Boolean(v.freeformName), {
    message: "required",
    path: ["freeformName"],
  });
export type PlantInput = z.infer<typeof plantSchema>;

export const recurrenceSchema = z.object({
  freq: z.enum(["daily", "weekly", "monthly"]),
  interval: z.coerce.number().int().min(1).max(365),
  weekdays: z.array(z.coerce.number().int().min(1).max(7)).optional(),
});

/**
 * Task notes bound. AW-54 care notes (reason + source, up to 1500 chars by the rule
 * engine) and AW-55 imports are stored as notes, so editing them must accept the same length.
 */
export const TASK_NOTES_MAX = 1500;

export const taskSchema = z.object({
  title: trimmed(120),
  notes: z.string().trim().max(TASK_NOTES_MAX).optional().or(z.literal("")),
  type: z.enum(TASK_TYPES).default("other"),
  dueDate: isoDate,
  bedId: z.string().min(1).nullable().optional(),
  plantId: z.string().min(1).nullable().optional(),
  // V2: the map object the task belongs to. Checked against the garden on create.
  objectId: z.string().min(1).nullable().optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  recurrenceEndsAt: isoDate.nullable().optional().or(z.literal("")),
});
export type TaskInput = z.infer<typeof taskSchema>;

/** Photos per progress entry; the uploader and the schema share this one number. */
export const MAX_PROGRESS_PHOTOS = 10;

/** Sanity bounds, not agronomy: they reject garbage like 1e308 or -5, not real harvests. */
export const MAX_HARVEST_KG = 100_000;
export const MAX_HEIGHT_CM = 10_000;

/**
 * A metric arrives as a number or a numeric string ("2,5" as typed in a Lithuanian
 * keyboard) and is stored as a number. Stored rows may still hold strings; the
 * read paths handle both, so this only tightens what is written from now on.
 */
const metricValue = (max: number) =>
  z
    .union([
      z.number(),
      z
        .string()
        .trim()
        .max(20)
        .regex(/^\d+([.,]\d+)?$/)
        .transform((v) => Number(v.replace(",", "."))),
    ])
    .pipe(z.number().finite().min(0).max(max));

/** Strict: an unknown key is a client bug and would otherwise be stored as-is in jsonb. */
export const progressMetricsSchema = z.strictObject({
  harvestKg: metricValue(MAX_HARVEST_KG).optional(),
  heightCm: metricValue(MAX_HEIGHT_CM).optional(),
});

export const progressLogSchema = z
  .object({
    note: z.string().trim().max(2000).optional().or(z.literal("")),
    occurredAt: isoDate.optional().or(z.literal("")),
    bedId: z.string().min(1).nullable().optional(),
    plantId: z.string().min(1).nullable().optional(),
    // V2: the map object the entry belongs to. Checked against the garden on create.
    objectId: z.string().min(1).nullable().optional(),
    metrics: progressMetricsSchema.optional(),
    photos: z
      .array(
        z.object({
          url: z.string().url(),
          pathname: z.string().min(1),
          width: z.coerce.number().int().positive().optional(),
          height: z.coerce.number().int().positive().optional(),
        }),
      )
      .max(MAX_PROGRESS_PHOTOS)
      .default([]),
  })
  // An entry with neither a note nor a photo carries no information.
  .refine((v) => Boolean(v.note) || v.photos.length > 0, {
    message: "required",
    path: ["note"],
  });
export type ProgressLogInput = z.infer<typeof progressLogSchema>;

/** Assignable member roles; "owner" is deliberately absent. */
export const memberRoleSchema = z.enum(["editor", "viewer"]);
export const plantStatusSchema = z.enum(["planned", "planted", "harvesting", "removed"]);

export const inviteSchema = z.object({
  gardenId: z.string().min(1),
  role: z.enum(["editor", "viewer"]).default("editor"),
  days: z.coerce.number().int().min(1).max(90).default(14),
  maxUses: z.coerce.number().int().min(1).max(50).default(10),
});

/* Map objects (V2) ------------------------------------------------------ */

/** Coordinates are metres from the garden origin; the cap rejects garbage, not real plots. */
export const COORD_LIMIT_M = 10_000;
const coord = z.number().finite().min(-COORD_LIMIT_M).max(COORD_LIMIT_M);
/** Smallest accepted radius, width, side or line length: 1 cm. Rejects 1e-300-style degenerates. */
export const MIN_SIZE_M = 0.01;
/** Smallest accepted polygon area: 0.01 m2 (10 cm x 10 cm). */
export const MIN_POLYGON_AREA_M2 = 0.01;
const sizeMetres = z.number().finite().min(MIN_SIZE_M).max(COORD_LIMIT_M);
const xyPoint = z.tuple([coord, coord]);

export const MAX_GEOMETRY_POINTS = 500;

type XY = readonly [number, number];

/** Shoelace formula; the absolute value is the area whatever the winding. */
export function polygonArea(points: readonly XY[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function lineLength(points: readonly XY[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

// Every variant is strict: a stray key (r on a rect, width on a polygon) is a
// client bug, not something to store or silently drop. Self-intersection is
// not a schema rule (the schema stays a pure shape check); `validateObjectInput`
// rejects it for user-submitted polygons using the geometry helpers.
export const pointGeometrySchema = z.strictObject({
  type: z.literal("point"),
  x: coord,
  y: coord,
  r: sizeMetres.optional(),
});

export const rectGeometrySchema = z.strictObject({
  type: z.literal("rect"),
  x: coord,
  y: coord,
  w: sizeMetres,
  h: sizeMetres,
  /**
   * x, y is the rect CENTRE; w spans local x (east), h local y (north) before
   * rotation. rot is degrees COUNTER-CLOCKWISE in the y-up local frame, about
   * the centre (screen y-down overlays must convert). Use `rectToRing` in
   * `lawn.ts` for the corners. The editor normalises; the server only
   * requires a sane number.
   */
  rot: z.number().finite().min(-360).max(360),
});

export const polygonGeometrySchema = z
  .strictObject({
    type: z.literal("polygon"),
    points: z.array(xyPoint).min(3).max(MAX_GEOMETRY_POINTS),
  })
  .refine((g) => polygonArea(g.points) >= MIN_POLYGON_AREA_M2, {
    message: "degenerate polygon",
    path: ["points"],
  });

export const lineGeometrySchema = z
  .strictObject({
    type: z.literal("line"),
    points: z.array(xyPoint).min(2).max(MAX_GEOMETRY_POINTS),
    width: sizeMetres.optional(),
  })
  .refine((g) => lineLength(g.points) >= MIN_SIZE_M, {
    message: "degenerate line",
    path: ["points"],
  });

/**
 * Derived lawn only (V2-06/V2-08): boundary minus area objects is a set of
 * pieces, possibly with holes, so a plain polygon cannot hold it. `ring` is the
 * output of `computeLawn` as stored: closed (first point repeated), hence min
 * 4 points. No minimum-area refine: the server derives it, and sliver pieces
 * are already filtered by `MIN_LAWN_PIECE_AREA_M2`. The catalog admits this
 * type for `lawn` only and `validateObjectInput` rejects it from users.
 */
const MAX_LAWN_RING_POINTS = 5_000;
const MAX_LAWN_POLYGONS = 500;
const closedRing = z.array(xyPoint).min(4).max(MAX_LAWN_RING_POINTS);
export const multipolygonGeometrySchema = z.strictObject({
  type: z.literal("multipolygon"),
  polygons: z
    .array(z.strictObject({ outer: closedRing, holes: z.array(closedRing).max(MAX_LAWN_POLYGONS) }))
    .min(1)
    .max(MAX_LAWN_POLYGONS),
});

export const geometrySchema = z.discriminatedUnion("type", [
  pointGeometrySchema,
  rectGeometrySchema,
  polygonGeometrySchema,
  lineGeometrySchema,
  multipolygonGeometrySchema,
]);
export type Geometry = z.infer<typeof geometrySchema>;
export type GeometryType = Geometry["type"];

/**
 * Per-kind attributes. Strict so unknown keys are rejected instead of being
 * silently stored in the jsonb column. Only fields named in the requirements
 * (R5.5: variety, planting year) exist for now.
 */
const noAttributes = z.strictObject({});
/**
 * Any C0/C1 control character, incl. NUL (Postgres text/jsonb rejects \u0000
 * with a raw driver error), tabs and newlines. Names are single-line.
 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;
export const singleLine = (v: string) => !CONTROL_CHARS.test(v);
const plantedAttributes = z.strictObject({
  variety: z.string().trim().min(1).max(80).refine(singleLine).optional(),
  plantedYear: z.number().int().min(1800).max(2200).optional(),
});

export const attributeSchemas = {
  bed: noAttributes,
  patch: noAttributes,
  tree: plantedAttributes,
  bush: plantedAttributes,
  plant: plantedAttributes,
  greenhouse: noAttributes,
  lawn: noAttributes,
  building: noAttributes,
  hedge: noAttributes,
  path: noAttributes,
  water: noAttributes,
  other: noAttributes,
} as const satisfies Record<ObjectKind, z.ZodType>;

// ---------------------------------------------------------------------------
// AI-19: care plan filters (suggestCarePlan / acceptCarePlan)
// ---------------------------------------------------------------------------

/**
 * Optional period and filters of a care plan request. Every field is optional;
 * an array that is present must be non-empty (an empty list would otherwise be
 * ambiguous: "nothing" or "no filter"). Unknown keys are refused. Plant ids are
 * only shape-checked here: an id that is well-formed but not in the garden is
 * handled by the engine exactly like any unknown id.
 */
export const carePlanFiltersSchema = z
  .strictObject({
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
    plantIds: z.array(z.string().regex(SAFE_ID)).min(1).max(500).optional(),
    taskTypes: z.array(z.enum(CARE_TASK_TYPES)).min(1).max(CARE_TASK_TYPES.length).optional(),
  })
  .refine((f) => f.from === undefined || f.to === undefined || f.from <= f.to, {
    message: "from is after to",
  });
export type CarePlanFilters = z.infer<typeof carePlanFiltersSchema>;
