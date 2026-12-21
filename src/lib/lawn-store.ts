/**
 * Pure rules for persisting the derived lawn (V2-08). No DB here so the
 * decisions are unit-testable; the transactional part is `lawn-sync.ts`.
 */
import type { ObjectKind } from "@/db/schema";
import type { LawnResult } from "@/lib/lawn";
import type { Geometry } from "@/lib/validation";

/**
 * Key-order-independent JSON. Postgres jsonb reorders keys (shorter first), so
 * a stored geometry and the same geometry parsed by Zod differ as plain strings.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** The part of an object that decides whether it cuts the lawn. */
export type ObjectShape = { kind: ObjectKind; geometry: Geometry };

/**
 * An "area object" cuts the lawn: any non-lawn object stored as a rect or
 * polygon (bed, patch, greenhouse, building, water, `other` drawn as a
 * polygon). Points and lines never do.
 */
export function isAreaObject(shape: ObjectShape): boolean {
  return (
    shape.kind !== "lawn" && (shape.geometry.type === "rect" || shape.geometry.type === "polygon")
  );
}

/**
 * Whether going from `before` to `after` (null = did not exist / no longer
 * exists) can change the lawn. Create and delete of an area object, a move or
 * resize (geometry change), and a kind change across the area/non-area line all
 * need a recompute. Moving a point object, or renaming an area object, does not.
 */
export function lawnSyncNeeded(before: ObjectShape | null, after: ObjectShape | null): boolean {
  const beforeArea = before !== null && isAreaObject(before);
  const afterArea = after !== null && isAreaObject(after);
  if (!beforeArea && !afterArea) return false;
  if (beforeArea !== afterArea) return true;
  // Both are area objects: only a real shape change matters.
  return canonicalJson(before!.geometry) !== canonicalJson(after!.geometry);
}

/**
 * Converts `computeLawn` output to the stored geometry. Returns null for an
 * empty lawn: the lawn row is then removed rather than stored as an empty
 * multipolygon (the schema requires at least one polygon, and "no row" is the
 * unambiguous representation of "no lawn").
 */
export function lawnToGeometry(result: Pick<LawnResult, "polygons">): Geometry | null {
  if (result.polygons.length === 0) return null;
  return {
    type: "multipolygon",
    polygons: result.polygons.map(([outer, ...holes]) => ({
      outer: outer.map(([x, y]) => [x, y] as [number, number]),
      holes: holes.map((h) => h.map(([x, y]) => [x, y] as [number, number])),
    })),
  };
}
