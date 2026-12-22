"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gardens } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { planRotationSchema, updateGardenSettingsSchema } from "@/lib/garden-settings";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

/**
 * Saves the V2 "General" and plan-display settings: name, address, default
 * map brightness. The boundary has its own action
 * (`updateGardenBoundary`) because it also re-syncs the lawn. V1 gardens
 * keep their own form (`updateGarden`); the page only offers this one for V2.
 * Owner only (`manageGarden`), enforced here and not just by hiding the form.
 */
export async function updateGardenSettings(
  gardenId: string,
  input: unknown,
): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageGarden");

    const parsed = updateGardenSettingsSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
      const nameError = fieldErrors.name?.[0];
      if (nameError) return fail(nameError === "tooLong" ? "tooLong" : "required", fieldErrors);
      const addressError = fieldErrors.address?.[0];
      if (addressError)
        return fail(addressError === "tooLong" ? "tooLong" : "required", fieldErrors);
      return fail("generic", fieldErrors);
    }
    const { name, address, mapVeil } = parsed.data;

    const updated = await db
      .update(gardens)
      .set({ name, address, mapVeil })
      .where(eq(gardens.id, gardenId))
      .returning({ id: gardens.id });
    if (updated.length === 0) return fail("notFound");

    revalidatePath("/", "layout");
    return ok();
  });
}

/**
 * Rotates the plan: `bearing_deg` is the heading the plan map opens with, and
 * objects stay in local metres, so they render rotated consistently with the
 * imagery. Owner only.
 */
export async function updatePlanRotation(gardenId: string, input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageGarden");

    const parsed = planRotationSchema.safeParse(input);
    if (!parsed.success) return fail("generic");

    const updated = await db
      .update(gardens)
      .set({ bearingDeg: parsed.data.bearingDeg })
      .where(eq(gardens.id, gardenId))
      .returning({ id: gardens.id });
    if (updated.length === 0) return fail("notFound");

    revalidatePath("/", "layout");
    return ok();
  });
}
