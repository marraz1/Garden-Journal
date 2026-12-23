/**
 * Transaction pieces shared by the two V1 link actions (`linkV1Plan` on a map,
 * `linkV1PlanToImage` on a picture). Google-independent: it only turns grid
 * beds into local-metre `bed` objects with `v1-migration`'s transform, and
 * knows nothing about maps or pictures. Callers own the lock order (garden
 * row first), the garden-row update between the two steps, and the lawn sync.
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { beds, gardenObjects } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { validateObjectInput } from "@/lib/garden-objects";
import type { DbTx } from "@/lib/lawn-sync";
import { bedRect, type GridDims, type Placement } from "@/lib/v1-migration";

type Checked = Extract<ReturnType<typeof validateObjectInput>, { success: true }>["data"];

export interface V1BedPlan {
  bed: { id: string; name: string; gridW: number; gridH: number };
  geometry: Checked["geometry"];
  attributes: Checked["attributes"];
}

/**
 * Row-locks the garden's un-linked V1 beds (a bed edited or removed mid-link
 * cannot be half-converted) and validates EVERY geometry before any write.
 */
export async function planV1Beds(
  tx: DbTx,
  gardenId: string,
  grid: GridDims,
  placement: Placement,
): Promise<ActionResult<V1BedPlan[]>> {
  const v1Beds = await tx
    .select({
      id: beds.id,
      name: beds.name,
      gridX: beds.gridX,
      gridY: beds.gridY,
      gridW: beds.gridW,
      gridH: beds.gridH,
    })
    .from(beds)
    .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId)))
    .orderBy(asc(beds.createdAt), asc(beds.id))
    .for("update");

  const items: V1BedPlan[] = [];
  for (const bed of v1Beds) {
    const checked = validateObjectInput("bed", bedRect(bed, grid, placement), {});
    if (!checked.success) return fail("linkInvalid");
    items.push({ bed, geometry: checked.data.geometry, attributes: checked.data.attributes });
  }
  return ok(items);
}

/** Inserts one `bed` object per planned bed and links the V1 rows to them (set-based). */
export async function writeV1Beds(
  tx: DbTx,
  gardenId: string,
  userId: string,
  items: readonly V1BedPlan[],
): Promise<void> {
  if (items.length === 0) return;
  const rows = await tx
    .insert(gardenObjects)
    .values(
      items.map((i) => ({
        gardenId,
        kind: "bed" as const,
        name: i.bed.name,
        geometry: i.geometry,
        attributes: i.attributes,
        createdBy: userId,
      })),
    )
    .returning({ id: gardenObjects.id });
  // `returning` preserves insert order for a single multi-row INSERT.
  // One set-based UPDATE (a per-bed loop held the garden lock for a minute at
  // 900 beds). A 0x0 bed was stored as a one-cell rect, so it gets a real 1x1
  // grid size too: deleteObject only unlinks (rather than deletes) a bed that
  // has a grid footprint.
  const values = sql.join(
    items.map(
      (item, index) =>
        sql`(${item.bed.id}, ${rows[index].id}, ${Math.max(1, item.bed.gridW)}::int, ${Math.max(1, item.bed.gridH)}::int)`,
    ),
    sql`, `,
  );
  const updated = await tx.execute(
    sql`UPDATE "bed" SET "object_id" = v.oid, "object_kind" = 'bed', "grid_w" = v.gw, "grid_h" = v.gh FROM (VALUES ${values}) AS v(bid, oid, gw, gh) WHERE "bed"."id" = v.bid AND "bed"."garden_id" = ${gardenId}`,
  );
  // Beds are row-locked, so a short count means something is badly wrong: roll back.
  if (updated.rowCount !== items.length) throw new Error("bed link count mismatch");
}
