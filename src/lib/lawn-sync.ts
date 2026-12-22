import { and, eq, ne } from "drizzle-orm";
import type { db } from "@/db";
import { gardenObjects, gardens } from "@/db/schema";
import { toLocal, type LngLat } from "@/lib/geo";
import { computeLawn, type LawnObject } from "@/lib/lawn";
import { canonicalJson, lawnToGeometry } from "@/lib/lawn-store";
import { validateObjectInput } from "@/lib/garden-objects";
import type { Geometry } from "@/lib/validation";

/** The transaction handle of the app's WebSocket pool driver. */
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type SyncLawnResult = {
  /** Lawn area in m2 after the sync; 0 when there is no lawn. */
  areaM2: number;
  /** False when the garden has no usable boundary (V1 garden): nothing was written. */
  applied: boolean;
};

/**
 * Takes the garden row lock. Every transaction that can sync the lawn (create,
 * createObjects, update, delete) must call this FIRST, before touching any
 * object row: a plain INSERT into garden_object takes FOR KEY SHARE on the
 * garden row through the FK, and upgrading that to FOR UPDATE later in the
 * same transaction deadlocks (40P01) against a concurrent one. One lock order
 * everywhere: garden row, then object rows.
 */
export async function lockGarden(tx: DbTx, gardenId: string) {
  // The background columns ride along for free: an image garden's object writes
  // must be checked against its frame under this same lock (IMG-07).
  const [row] = await tx
    .select({
      id: gardens.id,
      backgroundWidthPx: gardens.backgroundWidthPx,
      backgroundHeightPx: gardens.backgroundHeightPx,
      backgroundMPerPx: gardens.backgroundMPerPx,
    })
    .from(gardens)
    .where(eq(gardens.id, gardenId))
    .for("update");
  return row;
}

/**
 * Recomputes the garden's lawn and upserts its single `kind = 'lawn'` row,
 * inside the caller's transaction (spec section 6: the lawn changes atomically
 * with the area object that caused it).
 *
 * - No-op for V1 gardens (boundary or origin null).
 * - Callers hold the garden row lock already (`lockGarden`, taken first in the
 *   transaction); the FOR UPDATE below is then a no-op re-lock and stays as a
 *   guard. Concurrent edits serialise and the second recomputes from the
 *   first's committed state. Without this, two
 *   transactions could both insert a lawn row (there is no unique index).
 * - Empty lawn: the row is deleted. Extra lawn rows (should not exist) are
 *   deleted too.
 * - Skipped objects (`computeLawn().skipped`) are logged, never fatal: one bad
 *   stored geometry must not block saving an unrelated object.
 */
export async function syncLawn(tx: DbTx, gardenId: string): Promise<SyncLawnResult> {
  const [garden] = await tx
    .select({
      boundary: gardens.boundary,
      originLat: gardens.originLat,
      originLng: gardens.originLng,
    })
    .from(gardens)
    .where(eq(gardens.id, gardenId))
    .for("update");

  const ring = garden?.boundary?.coordinates?.[0];
  if (!garden || !ring || garden.originLat === null || garden.originLng === null) {
    return { areaM2: 0, applied: false };
  }
  const origin = { lat: garden.originLat, lng: garden.originLng };
  const boundaryLocal = ring.map((p) => toLocal([p[0], p[1]] as LngLat, origin));

  const rows = await tx
    .select({ id: gardenObjects.id, kind: gardenObjects.kind, geometry: gardenObjects.geometry })
    .from(gardenObjects)
    .where(and(eq(gardenObjects.gardenId, gardenId), ne(gardenObjects.kind, "lawn")));

  const objects: LawnObject[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    geometry: r.geometry as Geometry,
  }));
  const result = computeLawn(boundaryLocal, objects);
  if (result.skipped.length > 0 || result.invalidBoundary) {
    console.warn("[lawn]", {
      gardenId,
      invalidBoundary: result.invalidBoundary,
      skipped: result.skipped.map((s) => `${s.id ?? s.index}:${s.reason}`),
    });
  }

  const geometry = lawnToGeometry(result);
  const existing = await tx
    .select({ id: gardenObjects.id, geometry: gardenObjects.geometry })
    .from(gardenObjects)
    .where(and(eq(gardenObjects.gardenId, gardenId), eq(gardenObjects.kind, "lawn")));

  if (!geometry) {
    for (const row of existing) {
      await tx.delete(gardenObjects).where(eq(gardenObjects.id, row.id));
    }
    return { areaM2: 0, applied: true };
  }

  // Defence in depth: the stored value must pass the same schema everything
  // else is validated by.
  const valid = validateObjectInput("lawn", geometry, {}, "system");
  if (!valid.success) throw new Error("computed lawn failed validation");

  const [keep, ...extras] = existing;
  for (const row of extras) {
    await tx.delete(gardenObjects).where(eq(gardenObjects.id, row.id));
  }
  if (!keep) {
    await tx.insert(gardenObjects).values({
      gardenId,
      kind: "lawn",
      geometry: valid.data.geometry,
      attributes: valid.data.attributes,
    });
  } else if (canonicalJson(keep.geometry) !== canonicalJson(valid.data.geometry)) {
    await tx
      .update(gardenObjects)
      .set({ geometry: valid.data.geometry, updatedAt: new Date() })
      .where(eq(gardenObjects.id, keep.id));
  }
  return { areaM2: result.areaM2, applied: true };
}
