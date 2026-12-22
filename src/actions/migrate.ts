"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { beds, gardenObjects, gardens } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { computeBoundary } from "@/lib/garden-boundary";
import { validateObjectInput } from "@/lib/garden-objects";
import { requireGardenAccess } from "@/lib/guards";
import { lockGarden, syncLawn } from "@/lib/lawn-sync";
import { bedRect, linkV1PlanSchema, v1BannerCookieName } from "@/lib/v1-migration";

/**
 * V1 -> V2 migration (V2-31, requirements section 7). Owner only
 * (`manageGarden`): editors and viewers keep the V1 plan.
 *
 * `linkV1Plan` is ONE transaction: boundary and origin, one `garden_object`
 * (kind `bed`) per V1 bed, the `bed.object_id` link and the lawn. Any failure
 * rolls everything back, so the garden stays fully V1 (`boundary = null`).
 *
 * What it does not touch, deliberately: plants, tasks and progress logs hang
 * off `bed.id`, which never changes, so they are preserved without being
 * written. The V1 `grid_*` columns are kept: they mark the bed as one that was
 * migrated from the grid, which `deleteObject` relies on to unlink such a bed
 * instead of deleting it with its plants.
 *
 * Lock order matches `objects.ts`: garden row first, then the bed rows, then
 * objects.
 */
export async function linkV1Plan(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ linked: number }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "manageGarden");

    const parsed = linkV1PlanSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, unknown>;
      return fail(fieldErrors.boundary ? "boundaryInvalid" : "linkInvalid");
    }
    const { cellM, rotationDeg, offset, boundary } = parsed.data;

    const result = await db.transaction(async (tx): Promise<ActionResult<{ linked: number }>> => {
      await lockGarden(tx, gardenId);

      const [garden] = await tx
        .select({
          boundary: gardens.boundary,
          originLat: gardens.originLat,
          originLng: gardens.originLng,
          gridCols: gardens.gridCols,
          gridRows: gardens.gridRows,
        })
        .from(gardens)
        .where(eq(gardens.id, gardenId))
        .limit(1);
      if (!garden) return fail("notFound");
      // Re-checked under the lock: a double submit or a second tab loses here.
      if (garden.boundary) return fail("alreadyLinked");

      const keepOrigin =
        garden.originLat !== null && garden.originLng !== null
          ? { lat: garden.originLat, lng: garden.originLng }
          : null;
      const computed = computeBoundary(boundary, keepOrigin);
      if (!computed.ok) return fail(computed.error);

      // Row lock: a bed edited or removed mid-link cannot be half-converted.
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

      // Validate every geometry before the first write.
      const grid = { cols: garden.gridCols, rows: garden.gridRows };
      const placement = { cellM, rotationDeg, offset };
      const items = [];
      for (const bed of v1Beds) {
        const checked = validateObjectInput("bed", bedRect(bed, grid, placement), {});
        if (!checked.success) return fail("linkInvalid");
        items.push({ bed, geometry: checked.data.geometry, attributes: checked.data.attributes });
      }

      await tx
        .update(gardens)
        .set({
          boundary: computed.boundary,
          areaM2: computed.areaM2,
          originLat: computed.origin.lat,
          originLng: computed.origin.lng,
        })
        .where(eq(gardens.id, gardenId));

      if (items.length > 0) {
        const rows = await tx
          .insert(gardenObjects)
          .values(
            items.map((i) => ({
              gardenId,
              kind: "bed" as const,
              name: i.bed.name,
              geometry: i.geometry,
              attributes: i.attributes,
              createdBy: user.id,
            })),
          )
          .returning({ id: gardenObjects.id });
        // `returning` preserves insert order for a single multi-row INSERT.
        // One set-based UPDATE (a per-bed loop held the garden lock for a minute at
        // 900 beds). A 0x0 bed was stored as a one-cell rect above, so it gets a real
        // 1x1 grid size too: deleteObject only unlinks (rather than deletes) a bed
        // that has a grid footprint.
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
        // Beds are row-locked above, so a short count means something is badly wrong: roll back.
        if (updated.rowCount !== items.length) throw new Error("bed link count mismatch");
      }

      // Last write: the lawn is the new boundary minus the beds just placed.
      await syncLawn(tx, gardenId);
      return ok({ linked: items.length });
    });
    if (!result.ok) return result;

    revalidatePath("/", "layout");
    return result;
  });
}

/**
 * "Later" on the migration card. Remembered per user and garden in a cookie
 * (no schema change); a different user on the same browser still sees the card.
 * Owner only: nobody else is ever shown the card, so nobody else has a reason
 * to dismiss it.
 */
export async function dismissV1Banner(gardenId: string): Promise<ActionResult> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "manageGarden");

    const cookieStore = await cookies();
    cookieStore.set(v1BannerCookieName(gardenId), user.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    revalidatePath("/plan");
    return ok();
  });
}
