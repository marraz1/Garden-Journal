"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gardenMembers, gardens } from "@/db/schema";
import { requireGardenAccess, requireUser } from "@/lib/guards";
import { ACTIVE_GARDEN_COOKIE } from "@/lib/gardens";
import { gardenSchema } from "@/lib/validation";
import { boundarySchema, computeBoundary, createGardenFromMapSchema } from "@/lib/garden-boundary";
import { lockGarden, syncLawn } from "@/lib/lawn-sync";
import { IMAGE_GARDEN_ORIGIN, ringInsideImage } from "@/lib/image-plan";
import { deleteBackgroundBlob } from "@/lib/background-blob";
import { toLngLatRing } from "@/lib/garden-image";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

export async function createGarden(input: unknown): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const user = await requireUser();
    const parsed = gardenSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }

    const { name, location, sizeM2, gridCols, gridRows } = parsed.data;

    // Garden and owner membership must land together, or not at all.
    const gardenId = await db.transaction(async (tx) => {
      const [garden] = await tx
        .insert(gardens)
        .values({
          ownerId: user.id,
          name,
          location: location || null,
          sizeM2: sizeM2 ?? null,
          gridCols,
          gridRows,
        })
        .returning({ id: gardens.id });

      await tx.insert(gardenMembers).values({
        gardenId: garden.id,
        userId: user.id,
        role: "owner",
      });

      return garden.id;
    });

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_GARDEN_COOKIE, gardenId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    revalidatePath("/", "layout");
    return ok({ id: gardenId });
  });
}

/**
 * Creates a map-based garden (V2). Area and origin are derived on the server
 * from the boundary; any client-sent area is stripped by the schema. The V1
 * columns (`location`, `size_m2`) stay null and the grid keeps its column
 * defaults: they are not derivable from a map boundary, and inventing values
 * would misreport V1 screens.
 */
export async function createGardenFromMap(input: unknown): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const user = await requireUser();
    const parsed = createGardenFromMapSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
      // Name/address problems keep the V1 convention; a bad boundary has its own key.
      if (fieldErrors.name || fieldErrors.address) return fail("required", fieldErrors);
      return fail("boundaryInvalid");
    }

    const { name, address, boundary } = parsed.data;
    const computed = computeBoundary(boundary);
    if (!computed.ok) return fail(computed.error);

    // Garden and owner membership must land together, or not at all.
    const gardenId = await db.transaction(async (tx) => {
      const [garden] = await tx
        .insert(gardens)
        .values({
          ownerId: user.id,
          name,
          address,
          boundary: computed.boundary,
          areaM2: computed.areaM2,
          originLat: computed.origin.lat,
          originLng: computed.origin.lng,
        })
        .returning({ id: gardens.id });

      await tx.insert(gardenMembers).values({
        gardenId: garden.id,
        userId: user.id,
        role: "owner",
      });

      // Last write, same transaction: a garden never exists without its lawn.
      // The new row is locked by this transaction's own insert; no other
      // transaction can know its id yet, so there is no lock-order hazard.
      await syncLawn(tx, garden.id);

      return garden.id;
    });

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_GARDEN_COOKIE, gardenId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    revalidatePath("/", "layout");
    return ok({ id: gardenId });
  });
}

/**
 * Replaces a garden's boundary and recomputes `area_m2` server-side. The
 * existing origin is kept (plan objects are stored in metres from it); a V1
 * garden without one gets it from this boundary.
 * The derived lawn object is re-synced in the same transaction.
 */
export async function updateGardenBoundary(
  gardenId: string,
  input: unknown,
): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageGarden");

    const parsed = boundarySchema.safeParse(input);
    if (!parsed.success) return fail("boundaryInvalid");

    // One transaction: boundary and derived lawn change together. Lock order is
    // garden row first (`lockGarden`), the same as every object write, so the
    // origin read below cannot go stale under a concurrent edit.
    const result = await db.transaction(async (tx): Promise<ActionResult> => {
      await lockGarden(tx, gardenId);

      const [garden] = await tx
        .select({
          originLat: gardens.originLat,
          originLng: gardens.originLng,
          backgroundUrl: gardens.backgroundUrl,
          backgroundWidthPx: gardens.backgroundWidthPx,
          backgroundHeightPx: gardens.backgroundHeightPx,
          backgroundMPerPx: gardens.backgroundMPerPx,
        })
        .from(gardens)
        .where(eq(gardens.id, gardenId))
        .limit(1);
      if (!garden) return fail("notFound");

      // An image garden's origin is fixed at 0/0 whatever the row says.
      const isImage = !!garden.backgroundUrl;
      const keepOrigin = isImage
        ? IMAGE_GARDEN_ORIGIN
        : garden.originLat !== null && garden.originLng !== null
          ? { lat: garden.originLat, lng: garden.originLng }
          : null;
      const computed = computeBoundary(parsed.data, keepOrigin);
      if (!computed.ok) return fail(computed.error);

      if (isImage) {
        // Shape rules ran above; this guards the image frame. The columns are
        // all set together (check constraint), so the non-null casts are safe.
        const inside = ringInsideImage(
          toLngLatRing(computed.boundary.coordinates[0]),
          { widthPx: garden.backgroundWidthPx!, heightPx: garden.backgroundHeightPx! },
          garden.backgroundMPerPx!,
        );
        if (!inside.ok) {
          return fail(inside.error === "ringOutsideImage" ? "ringOutsideImage" : "boundaryInvalid");
        }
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

      // Last write: the lawn is the boundary minus the area objects.
      await syncLawn(tx, gardenId);
      return ok();
    });
    if (!result.ok) return result;

    revalidatePath("/", "layout");
    return ok();
  });
}

export async function updateGarden(gardenId: string, input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageGarden");

    const parsed = gardenSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }

    const { name, location, sizeM2, gridCols, gridRows } = parsed.data;
    await db
      .update(gardens)
      .set({
        name,
        location: location || null,
        sizeM2: sizeM2 ?? null,
        gridCols,
        gridRows,
      })
      .where(eq(gardens.id, gardenId));

    revalidatePath("/", "layout");
    return ok();
  });
}

export async function deleteGarden(gardenId: string): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageGarden");
    const [row] = await db
      .select({
        backgroundUrl: gardens.backgroundUrl,
        backgroundPathname: gardens.backgroundPathname,
      })
      .from(gardens)
      .where(eq(gardens.id, gardenId))
      .limit(1);
    await db.delete(gardens).where(eq(gardens.id, gardenId));
    // After the row is gone; best-effort, never fails the delete.
    await deleteBackgroundBlob(row?.backgroundUrl, row?.backgroundPathname);

    const cookieStore = await cookies();
    if (cookieStore.get(ACTIVE_GARDEN_COOKIE)?.value === gardenId) {
      cookieStore.delete(ACTIVE_GARDEN_COOKIE);
    }

    revalidatePath("/", "layout");
    return ok();
  });
}

/** Removes the caller's own membership. Owners must delete the garden instead. */
export async function leaveGarden(gardenId: string): Promise<ActionResult> {
  return withAction(async () => {
    const { user, role } = await requireGardenAccess(gardenId, "view");
    if (role === "owner") return fail("forbidden");

    await db
      .delete(gardenMembers)
      .where(and(eq(gardenMembers.gardenId, gardenId), eq(gardenMembers.userId, user.id)));

    const cookieStore = await cookies();
    if (cookieStore.get(ACTIVE_GARDEN_COOKIE)?.value === gardenId) {
      cookieStore.delete(ACTIVE_GARDEN_COOKIE);
    }

    revalidatePath("/", "layout");
    return ok();
  });
}

export async function removeMember(gardenId: string, userId: string): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageMembers");

    // Never remove the owner — that would orphan the garden.
    await db
      .delete(gardenMembers)
      .where(
        and(
          eq(gardenMembers.gardenId, gardenId),
          eq(gardenMembers.userId, userId),
          ne(gardenMembers.role, "owner"),
        ),
      );

    revalidatePath("/settings");
    return ok();
  });
}

export async function changeMemberRole(
  gardenId: string,
  userId: string,
  role: "editor" | "viewer",
): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "manageMembers");

    await db
      .update(gardenMembers)
      .set({ role })
      .where(
        and(
          eq(gardenMembers.gardenId, gardenId),
          eq(gardenMembers.userId, userId),
          ne(gardenMembers.role, "owner"),
        ),
      );

    revalidatePath("/settings");
    return ok();
  });
}
