/**
 * Request shapes for the object server actions (V2-08). Pure, so the rules the
 * actions rely on are unit-testable without a database.
 */
import { z } from "zod";
import type { ObjectKind } from "@/db/schema";
import { OBJECT_KINDS } from "@/lib/garden-objects";
import { hasVisibleChar, singleLine } from "@/lib/validation";

/** Crown / plant diameter in metres: 10 cm up to a 50 m giant. */
export const DIAMETER_MIN_M = 0.1;
export const DIAMETER_MAX_M = 50;

/** Upper bound for one quick-mark call. */
export const MAX_BATCH_OBJECTS = 100;

/** Kinds that may point at a plant catalog entry (spec section 5.2). */
const CATALOG_KINDS: readonly ObjectKind[] = ["tree", "bush", "plant"];
export const kindAllowsCatalog = (kind: ObjectKind) => CATALOG_KINDS.includes(kind);

const kindSchema = z.enum(OBJECT_KINDS as [ObjectKind, ...ObjectKind[]]);
/** Empty clears the name; a non-empty one needs something visible (not only zero-width/bidi marks). */
const visibleOrEmpty = (v: string) => v === "" || hasVisibleChar(v);
const nameSchema = z
  .string()
  .trim()
  .max(120)
  .refine(singleLine)
  .refine(visibleOrEmpty)
  .nullish()
  .transform((v) => v || null);
const catalogIdSchema = z.string().min(1).max(100).nullish();

const patchAttributesSchema = z.strictObject({
  variety: z.string().nullable().optional(),
  plantedYear: z.number().int().nullable().optional(),
});

/**
 * Geometry and attributes stay `unknown` here on purpose: they are validated
 * per kind by `validateObjectInput`, which owns the kind x geometry rules.
 */
export const newObjectSchema = z.strictObject({
  kind: kindSchema,
  geometry: z.unknown(),
  attributes: z.unknown().optional(),
  name: nameSchema.optional(),
  catalogId: catalogIdSchema,
});
export type NewObjectInput = z.infer<typeof newObjectSchema>;

export const newObjectsSchema = z.array(newObjectSchema).min(1).max(MAX_BATCH_OBJECTS);

/** A patch: absent key = unchanged, `name`/`catalogId` null = clear. */
export const objectPatchSchema = z
  .strictObject({
    kind: kindSchema.optional(),
    geometry: z.unknown().optional(),
    /**
     * MERGED into the stored attributes (absent key = unchanged, null = remove),
     * so a partial patch never wipes the other keys. The merged result is then
     * validated per kind by `validateObjectInput`.
     */
    attributes: patchAttributesSchema.optional(),
    name: z
      .string()
      .trim()
      .max(120)
      .refine(singleLine)
      .refine(visibleOrEmpty)
      .nullable()
      .optional(),
    catalogId: catalogIdSchema,
    /** Crown / plant diameter in metres; applied to the locked row's point radius. */
    diameterM: z.number().finite().min(DIAMETER_MIN_M).max(DIAMETER_MAX_M).optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: "empty patch" });
export type ObjectPatch = z.infer<typeof objectPatchSchema>;

/**
 * `bed` is locked in both directions: a bed object owns a `beds` detail row
 * (composite FK on kind), so turning it into another kind would orphan or
 * break that row, and turning another kind into a bed would need a detail row
 * the caller cannot describe here.
 */
export function kindChangeAllowed(from: ObjectKind, to: ObjectKind): boolean {
  if (from === to) return true;
  if (from === "lawn" || to === "lawn") return false;
  return from !== "bed" && to !== "bed";
}
