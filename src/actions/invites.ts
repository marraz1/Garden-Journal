"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gardenInvites, gardenMembers } from "@/db/schema";
import { requireGardenAccess, requireUser } from "@/lib/guards";
import { ACTIVE_GARDEN_COOKIE } from "@/lib/gardens";
import { inviteSchema } from "@/lib/validation";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

export async function createInvite(input: unknown): Promise<ActionResult<{ token: string }>> {
  return withAction(async () => {
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }
    const { gardenId, role, days, maxUses } = parsed.data;

    const { user } = await requireGardenAccess(gardenId, "manageMembers");

    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await db.insert(gardenInvites).values({
      gardenId,
      token,
      role,
      createdBy: user.id,
      expiresAt,
      maxUses,
    });

    revalidatePath("/settings");
    return ok({ token });
  });
}

export async function revokeInvite(inviteId: string): Promise<ActionResult> {
  return withAction(async () => {
    const [invite] = await db
      .select({ gardenId: gardenInvites.gardenId })
      .from(gardenInvites)
      .where(eq(gardenInvites.id, inviteId))
      .limit(1);
    if (!invite) return fail("notFound");

    await requireGardenAccess(invite.gardenId, "manageMembers");

    await db
      .update(gardenInvites)
      .set({ revokedAt: new Date() })
      .where(eq(gardenInvites.id, inviteId));

    revalidatePath("/settings");
    return ok();
  });
}

/**
 * Joins the signed-in user to the garden behind an invite token. Validity is
 * checked and a use claimed in one UPDATE, so two people cannot race past `maxUses`.
 */
export async function redeemInvite(
  token: string,
): Promise<ActionResult<{ gardenId: string; alreadyMember: boolean }>> {
  return withAction(async () => {
    const user = await requireUser();

    type RedeemResult =
      | { error: "inviteInvalid" | "inviteExpired" | "inviteUsedUp" }
      | { gardenId: string; alreadyMember: boolean };

    const result = await db.transaction(async (tx): Promise<RedeemResult> => {
      // One statement checks validity and claims a use, so parallel redemptions
      // of a maxUses=1 invite cannot all pass a stale read: Postgres re-evaluates
      // the WHERE against the committed row after waiting on the row lock.
      const [claimed] = await tx
        .update(gardenInvites)
        .set({ useCount: sql`${gardenInvites.useCount} + 1` })
        .where(
          and(
            eq(gardenInvites.token, token),
            isNull(gardenInvites.revokedAt),
            gt(gardenInvites.expiresAt, sql`now()`),
            lt(gardenInvites.useCount, gardenInvites.maxUses),
          ),
        )
        .returning({ gardenId: gardenInvites.gardenId, role: gardenInvites.role });

      if (!claimed) {
        // Nothing was claimed: work out why, only to pick the error code.
        const [invite] = await tx
          .select({
            revokedAt: gardenInvites.revokedAt,
            expired: sql<boolean>`${gardenInvites.expiresAt} <= now()`,
          })
          .from(gardenInvites)
          .where(eq(gardenInvites.token, token))
          .limit(1);
        if (!invite || invite.revokedAt) return { error: "inviteInvalid" as const };
        if (invite.expired) return { error: "inviteExpired" as const };
        return { error: "inviteUsedUp" as const };
      }

      const inserted = await tx
        .insert(gardenMembers)
        .values({ gardenId: claimed.gardenId, userId: user.id, role: claimed.role })
        .onConflictDoNothing()
        .returning({ userId: gardenMembers.userId });

      if (inserted.length === 0) {
        // Already a member: joining again must not spend a use.
        await tx
          .update(gardenInvites)
          .set({ useCount: sql`${gardenInvites.useCount} - 1` })
          .where(eq(gardenInvites.token, token));
        return { gardenId: claimed.gardenId, alreadyMember: true };
      }

      return { gardenId: claimed.gardenId, alreadyMember: false };
    });

    if ("error" in result) return fail(result.error);

    // Drop the joiner straight into the garden they were invited to.
    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_GARDEN_COOKIE, result.gardenId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    revalidatePath("/", "layout");
    return ok(result);
  });
}
