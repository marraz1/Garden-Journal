"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import { v1BannerCookieName } from "@/lib/v1-migration";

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
