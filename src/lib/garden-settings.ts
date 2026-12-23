/**
 * Pure parts of the V2 Settings screen: the save schema and the helpers that
 * turn a stored GeoJSON boundary back into an editable ring. No I/O, so it is
 * unit-tested without a database. Issue messages are `errors.*` keys.
 */
import { z } from "zod";
import { createGardenFromMapSchema, gardenNameSchema } from "@/lib/garden-boundary";
import type { LngLat } from "@/lib/geo";

/** Plan rotation is offered in quarter turns plus a free 0-359 value. */
export const BEARING_STEP_DEG = 90;
export const MAP_VEIL_MIN = 0;
export const MAP_VEIL_MAX = 100;

/** Wraps any finite angle into [0, 360). Non-finite input becomes 0. */
export function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/** `current` rotated by `delta` degrees, kept in [0, 360). */
export function rotateBearing(current: number | null | undefined, delta: number): number {
  return normalizeBearing((current ?? 0) + delta);
}

const bearingSchema = z
  .number()
  .refine(Number.isFinite)
  .transform((v) => Math.round(normalizeBearing(v) * 10) / 10)
  // 359.96 rounds up to 360; keep the stored range [0, 360).
  .transform((v) => (v >= 360 ? 0 : v));

export const updateGardenSettingsSchema = z.object({
  name: gardenNameSchema,
  address: createGardenFromMapSchema.shape.address,
  mapVeil: z.number().int().min(MAP_VEIL_MIN).max(MAP_VEIL_MAX),
});
export type UpdateGardenSettingsInput = z.input<typeof updateGardenSettingsSchema>;

export const planRotationSchema = z.object({ bearingDeg: bearingSchema });

/**
 * Stored GeoJSON polygon -> open ring (no repeated closing point) for the
 * editor. Returns null for a V1 garden (no boundary) or malformed data.
 */
export function ringFromStoredBoundary(
  boundary: { type: "Polygon"; coordinates: number[][][] } | null | undefined,
): LngLat[] | null {
  const outer = boundary?.coordinates?.[0];
  if (!outer || outer.length < 3) return null;
  const pts = outer.map((p) => [p[0], p[1]] as const);
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (pts.length > 1 && first[0] === last[0] && first[1] === last[1]) pts.pop();
  return pts.length >= 3 ? pts.map((p) => [p[0], p[1]] as LngLat) : null;
}

/**
 * Which "Plot" block Settings shows. An image garden is routed on its picture
 * BEFORE the boundary is looked at, so an unreadable stored outline never
 * demotes it to the V1 grid form. `none` is an image garden whose picture
 * columns are incomplete: it gets neither the map nor the V1 form.
 */
export type SettingsPlotKind = "image" | "map" | "v1" | "none";

export function settingsPlotKind(input: {
  hasImagePlan: boolean;
  hasBackgroundUrl: boolean;
  ring: readonly LngLat[] | null;
}): SettingsPlotKind {
  if (input.hasImagePlan) return "image";
  if (input.hasBackgroundUrl) return "none";
  return input.ring ? "map" : "v1";
}

/** Order-sensitive equality of two rings; the unsaved-changes check. */
export function sameRing(a: readonly LngLat[] | null, b: readonly LngLat[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
}

/** Open ring -> the closed GeoJSON polygon the action takes. */
export function boundaryPayload(ring: readonly LngLat[]) {
  return {
    type: "Polygon" as const,
    coordinates: [[...ring.map((p) => [p[0], p[1]]), [ring[0][0], ring[0][1]]]],
  };
}
