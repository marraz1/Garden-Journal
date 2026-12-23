"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { eq, ne, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gardenMembers, gardenObjects, gardens } from "@/db/schema";
import { requireGardenAccess, requireUser } from "@/lib/guards";
import { ACTIVE_GARDEN_COOKIE } from "@/lib/gardens";
import { computeBoundary } from "@/lib/garden-boundary";
import {
  createGardenFromImageSchema,
  discardPendingBackgroundSchema,
  expectedBlobHost,
  isOwnBackgroundFile,
  geometriesFitFrame,
  linkV1PlanToImageSchema,
  toLngLatRing,
  updateGardenBackgroundSchema,
  validateBackground,
} from "@/lib/garden-image";
import { IMAGE_GARDEN_ORIGIN, ringInsideImage } from "@/lib/image-plan";
import { deleteBackgroundBlob } from "@/lib/background-blob";
import { lockGarden, syncLawn } from "@/lib/lawn-sync";
import { planV1Beds, writeV1Beds } from "@/lib/v1-link-tx";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

/**
 * Creates an image garden (V2, uploaded image + scale instead of a map).
 *
 * The origin is fixed at {@link IMAGE_GARDEN_ORIGIN} (0/0) and never moved to
 * the plot centre, so plan objects stay in metres from the image centre. The
 * boundary is a lng/lat ring in that synthetic frame. Area, normalised ring,
 * frame and URL are all derived here; client-sent area, owner id or derived
 * sizes are ignored. V1 columns stay null, as for map gardens.
 */
export async function createGardenFromImage(input: unknown): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const user = await requireUser();
    const parsed = createGardenFromImageSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
      if (fieldErrors.name || fieldErrors.address) return fail("required", fieldErrors);
      if (fieldErrors.background) return fail("backgroundUrlInvalid");
      return fail("boundaryInvalid");
    }

    const { name, address, boundary } = parsed.data;
    const bg = validateBackground(
      parsed.data.background,
      user.id,
      expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN),
    );
    if (!bg.ok) return fail(bg.error);
    const { frame } = bg.background;

    // Shape, area and limits first (it also owns self-intersection), then the frame.
    const computed = computeBoundary(boundary, IMAGE_GARDEN_ORIGIN);
    if (!computed.ok) return fail(computed.error);
    const inside = ringInsideImage(
      toLngLatRing(computed.boundary.coordinates[0]),
      bg.background,
      frame.mpp,
    );
    if (!inside.ok)
      return fail(inside.error === "ringOutsideImage" ? "ringOutsideImage" : "boundaryInvalid");

    const gardenId = await db.transaction(async (tx) => {
      const [garden] = await tx
        .insert(gardens)
        .values({
          ownerId: user.id,
          name,
          address,
          boundary: computed.boundary,
          areaM2: computed.areaM2,
          originLat: IMAGE_GARDEN_ORIGIN.lat,
          originLng: IMAGE_GARDEN_ORIGIN.lng,
          backgroundUrl: bg.background.url,
          backgroundPathname: bg.background.pathname,
          backgroundWidthPx: bg.background.widthPx,
          backgroundHeightPx: bg.background.heightPx,
          backgroundMPerPx: bg.background.mPerPx,
        })
        .returning({ id: gardens.id });

      await tx.insert(gardenMembers).values({
        gardenId: garden.id,
        userId: user.id,
        role: "owner",
      });

      // Last write, same transaction. The new row is locked by our own insert and
      // nobody else knows its id yet, so there is no lock-order hazard.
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
 * Replaces the image and/or the scale of an existing image garden (owner only).
 *
 * Objects keep their metre positions and the image re-centres on the origin,
 * so a change is accepted only if the stored boundary and every object still lie
 * inside the new frame; otherwise `backgroundTooSmall` and nothing changes.
 * The origin stays 0/0. The previous blob is deleted best-effort after commit.
 */
export async function updateGardenBackground(
  gardenId: string,
  input: unknown,
): Promise<ActionResult> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "manageGarden");

    const parsed = updateGardenBackgroundSchema.safeParse(input);
    if (!parsed.success) return fail("backgroundUrlInvalid");

    // Garden row first (same lock order as every object write), so no object can
    // slip in between the fit check and the update.
    const result = await db.transaction(
      async (
        tx,
      ): Promise<ActionResult<{ oldUrl: string; oldPathname: string | null; newUrl: string }>> => {
        await lockGarden(tx, gardenId);

        const [garden] = await tx
          .select({
            ownerId: gardens.ownerId,
            boundary: gardens.boundary,
            backgroundUrl: gardens.backgroundUrl,
            backgroundPathname: gardens.backgroundPathname,
          })
          .from(gardens)
          .where(eq(gardens.id, gardenId))
          .limit(1);
        if (!garden) return fail("notFound");
        if (!garden.backgroundUrl) return fail("notImageGarden");

        // Keeping the stored file (scale-only) is checked against the garden
        // owner, who uploaded it, not against whoever saves; a NEW file must
        // still sit under the current user's own `backgrounds/<id>/` prefix.
        const keepsStoredFile = parsed.data.background.url === garden.backgroundUrl;
        const bg = validateBackground(
          parsed.data.background,
          keepsStoredFile ? garden.ownerId : user.id,
          expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN),
        );
        if (!bg.ok) return fail(bg.error);
        const { frame } = bg.background;

        // A stored outline that cannot be read has nothing to push off the new
        // picture; the owner re-draws it from Settings. Objects are still checked.
        const ring = toLngLatRing(garden.boundary?.coordinates?.[0]);
        if (ring.length >= 3 && !ringInsideImage(ring, bg.background, frame.mpp).ok) {
          return fail("backgroundTooSmall");
        }

        const objects = await tx
          .select({ geometry: gardenObjects.geometry })
          .from(gardenObjects)
          .where(and(eq(gardenObjects.gardenId, gardenId), ne(gardenObjects.kind, "lawn")));
        if (
          !geometriesFitFrame(
            objects.map((o) => o.geometry),
            frame,
          )
        ) {
          return fail("backgroundTooSmall");
        }

        await tx
          .update(gardens)
          .set({
            originLat: IMAGE_GARDEN_ORIGIN.lat,
            originLng: IMAGE_GARDEN_ORIGIN.lng,
            backgroundUrl: bg.background.url,
            backgroundPathname: bg.background.pathname,
            backgroundWidthPx: bg.background.widthPx,
            backgroundHeightPx: bg.background.heightPx,
            backgroundMPerPx: bg.background.mPerPx,
          })
          .where(eq(gardens.id, gardenId));

        await syncLawn(tx, gardenId);
        return ok({
          oldUrl: garden.backgroundUrl,
          oldPathname: garden.backgroundPathname,
          newUrl: bg.background.url,
        });
      },
    );
    if (!result.ok) return result;

    // After commit and only when the file actually changed (scale-only edits reuse it).
    if (result.data.oldUrl !== result.data.newUrl)
      await deleteBackgroundBlob(result.data.oldUrl, result.data.oldPathname);

    revalidatePath("/", "layout");
    return ok();
  });
}

/**
 * Links a V1 garden (grid plan, no boundary) to an uploaded picture instead of
 * a map. Owner only. One transaction: boundary, origin 0/0, the five
 * background columns, one `bed` object per V1 bed (same transform as the map
 * link, `lib/v1-migration`) and the lawn. Beds keep their relative layout;
 * plants, tasks and entries hang off `bed.id`, which never changes.
 *
 * The outline and every converted bed must lie inside the picture's frame,
 * otherwise nothing is written (`ringOutsideImage` / `objectOutsideImage`).
 * An already linked garden (boundary set) is refused as `alreadyLinked`,
 * re-checked under the garden lock so a double submit loses.
 */
export async function linkV1PlanToImage(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ linked: number }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "manageGarden");

    const parsed = linkV1PlanToImageSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, unknown>;
      if (fieldErrors.background) return fail("backgroundUrlInvalid");
      return fail(fieldErrors.boundary ? "boundaryInvalid" : "linkInvalid");
    }
    const { cellM, rotationDeg, offset, boundary } = parsed.data;

    // Uploaded through our route for THIS user, same rule as creating an image garden.
    const bg = validateBackground(
      parsed.data.background,
      user.id,
      expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN),
    );
    if (!bg.ok) return fail(bg.error);
    const { frame } = bg.background;

    const computed = computeBoundary(boundary, IMAGE_GARDEN_ORIGIN);
    if (!computed.ok) return fail(computed.error);
    const inside = ringInsideImage(
      toLngLatRing(computed.boundary.coordinates[0]),
      bg.background,
      frame.mpp,
    );
    if (!inside.ok)
      return fail(inside.error === "ringOutsideImage" ? "ringOutsideImage" : "boundaryInvalid");

    const result = await db.transaction(async (tx): Promise<ActionResult<{ linked: number }>> => {
      await lockGarden(tx, gardenId);

      const [garden] = await tx
        .select({
          boundary: gardens.boundary,
          backgroundUrl: gardens.backgroundUrl,
          gridCols: gardens.gridCols,
          gridRows: gardens.gridRows,
        })
        .from(gardens)
        .where(eq(gardens.id, gardenId))
        .limit(1);
      if (!garden) return fail("notFound");
      if (garden.boundary || garden.backgroundUrl) return fail("alreadyLinked");

      const planned = await planV1Beds(
        tx,
        gardenId,
        { cols: garden.gridCols, rows: garden.gridRows },
        { cellM, rotationDeg, offset },
      );
      if (!planned.ok) return planned;
      const items = planned.data;
      if (
        !geometriesFitFrame(
          items.map((i) => i.geometry),
          frame,
        )
      ) {
        return fail("objectOutsideImage");
      }

      await tx
        .update(gardens)
        .set({
          boundary: computed.boundary,
          areaM2: computed.areaM2,
          originLat: IMAGE_GARDEN_ORIGIN.lat,
          originLng: IMAGE_GARDEN_ORIGIN.lng,
          backgroundUrl: bg.background.url,
          backgroundPathname: bg.background.pathname,
          backgroundWidthPx: bg.background.widthPx,
          backgroundHeightPx: bg.background.heightPx,
          backgroundMPerPx: bg.background.mPerPx,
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
 * Best-effort cleanup of a background the wizard uploaded but never saved
 * (the user picked a different picture after a failed save). Only the caller's
 * own `backgrounds/<userId>/` files are touched, and a file a garden already
 * references is kept (`deleteBackgroundBlob`). Anything else is ignored, so the
 * response never says whether a file exists. No schema, so a file abandoned by
 * closing the tab is NOT covered (see the follow-up in #169).
 */
export async function discardPendingBackground(input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const user = await requireUser();
    const parsed = discardPendingBackgroundSchema.safeParse(input);
    if (
      parsed.success &&
      isOwnBackgroundFile(parsed.data, user.id, expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN))
    ) {
      await deleteBackgroundBlob(parsed.data.url, parsed.data.pathname);
    }
    return ok();
  });
}
