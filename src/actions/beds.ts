"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { beds, gardens } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { lockGarden } from "@/lib/lawn-sync";
import { bedPositionSchema, bedSchema } from "@/lib/validation";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

async function bedRef(
  bedId: string,
): Promise<{ gardenId: string; objectId: string | null } | null> {
  const [row] = await db
    .select({ gardenId: beds.gardenId, objectId: beds.objectId })
    .from(beds)
    .where(eq(beds.id, bedId))
    .limit(1);
  return row ?? null;
}

export async function createBed(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "editContent");

    const parsed = bedSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }
    const data = parsed.data;

    // Same lock as the V1 -> map link (`linkV1PlanToImage`) and object writes: a bed
    // created while a link runs would be missed by it, and one created after it
    // would be a grid bed on a garden that no longer shows the grid.
    const result = await db.transaction(async (tx): Promise<ActionResult<{ id: string }>> => {
      await lockGarden(tx, gardenId);

      const [garden] = await tx
        .select({
          cols: gardens.gridCols,
          rows: gardens.gridRows,
          boundary: gardens.boundary,
          backgroundUrl: gardens.backgroundUrl,
        })
        .from(gardens)
        .where(eq(gardens.id, gardenId))
        .limit(1);
      if (!garden) return fail("notFound");
      // A boundary or background means a V2 garden: beds there are map objects.
      if (garden.boundary || garden.backgroundUrl) return fail("alreadyLinked");

      // Keep the bed inside the garden's grid, whatever the client sent.
      const gridW = Math.min(data.gridW, garden.cols);
      const gridH = Math.min(data.gridH, garden.rows);

      const [created] = await tx
        .insert(beds)
        .values({
          gardenId,
          name: data.name,
          gridX: Math.min(data.gridX, garden.cols - gridW),
          gridY: Math.min(data.gridY, garden.rows - gridH),
          gridW,
          gridH,
          colorKey: data.colorKey ?? null,
          sunExposure: data.sunExposure ?? null,
          soilType: data.soilType || null,
          notes: data.notes || null,
        })
        .returning({ id: beds.id });
      return ok({ id: created.id });
    });
    if (!result.ok) return result;

    revalidatePath("/plan");
    revalidatePath("/");
    return result;
  });
}

export async function updateBed(bedId: string, input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const ref = await bedRef(bedId);
    if (!ref) return fail("notFound");
    await requireGardenAccess(ref.gardenId, "editContent");
    // A migrated/V2 bed is renamed through updateObject, which keeps this row's name in step.
    if (ref.objectId) return fail("notFound");

    const parsed = bedSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }
    const data = parsed.data;

    await db
      .update(beds)
      .set({
        name: data.name,
        colorKey: data.colorKey ?? null,
        sunExposure: data.sunExposure ?? null,
        soilType: data.soilType || null,
        notes: data.notes || null,
      })
      .where(and(eq(beds.id, bedId), isNull(beds.objectId)));

    revalidatePath("/plan");
    revalidatePath(`/beds/${bedId}`);
    return ok();
  });
}

/** Persists a drag or resize from the plan editor. */
export async function updateBedPosition(input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const parsed = bedPositionSchema.safeParse(input);
    if (!parsed.success) return fail("generic");
    const { id, gridX, gridY, gridW, gridH } = parsed.data;

    const ref = await bedRef(id);
    if (!ref) return fail("notFound");
    const gardenId = ref.gardenId;
    await requireGardenAccess(gardenId, "editContent");
    // A migrated bed lives on the map now; moving its grid row would desync it from its object.
    if (ref.objectId) return fail("notFound");

    const [garden] = await db
      .select({ cols: gardens.gridCols, rows: gardens.gridRows })
      .from(gardens)
      .where(eq(gardens.id, gardenId))
      .limit(1);
    if (!garden) return fail("notFound");

    // Clamp server-side: the client is not the authority on the grid bounds.
    const width = Math.min(gridW, garden.cols);
    const height = Math.min(gridH, garden.rows);

    await db
      .update(beds)
      .set({
        gridX: Math.max(0, Math.min(gridX, garden.cols - width)),
        gridY: Math.max(0, Math.min(gridY, garden.rows - height)),
        gridW: width,
        gridH: height,
      })
      .where(and(eq(beds.id, id), isNull(beds.objectId)));

    revalidatePath("/plan");
    return ok();
  });
}

export async function deleteBed(bedId: string): Promise<ActionResult> {
  return withAction(async () => {
    const ref = await bedRef(bedId);
    if (!ref) return fail("notFound");
    await requireGardenAccess(ref.gardenId, "editContent");
    // Migrated beds are removed through deleteObject, which also removes the map object.
    if (ref.objectId) return fail("notFound");

    await db.delete(beds).where(and(eq(beds.id, bedId), isNull(beds.objectId)));

    revalidatePath("/plan");
    revalidatePath("/");
    return ok();
  });
}
