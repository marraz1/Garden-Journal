"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gardens } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { computeBoundary } from "@/lib/garden-boundary";
import { requireGardenAccess } from "@/lib/guards";
import { lockGarden, syncLawn } from "@/lib/lawn-sync";
import { planV1Beds, writeV1Beds } from "@/lib/v1-link-tx";
import { linkV1PlanSchema, v1BannerCookieName } from "@/lib/v1-migration";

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

      // Validate every geometry before the first write.
      const planned = await planV1Beds(
        tx,
        gardenId,
        { cols: garden.gridCols, rows: garden.gridRows },
        { cellM, rotationDeg, offset },
      );
      if (!planned.ok) return planned;
      const items = planned.data;

      await tx
        .update(gardens)
        .set({
          boundary: computed.boundary,
          areaM2: computed.areaM2,
          originLat: computed.origin.lat,
          originLng: computed.origin.lng,
        })
        .where(eq(gardens.id, gardenId));

      await writeV1Beds(tx, gardenId, user.id, items);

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
