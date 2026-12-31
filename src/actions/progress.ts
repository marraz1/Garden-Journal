"use server";

import { revalidatePath } from "next/cache";
import { del } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { progressLogs, progressPhotos } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { isOwnGardenPhoto } from "@/lib/garden-blobs";
import { expectedBlobHost } from "@/lib/garden-image";
import { objectInGarden, taskLinksInGarden } from "@/lib/object-link";
import { progressLogSchema } from "@/lib/validation";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { describeError } from "@/lib/safe-log";

export async function createProgressLog(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");

    const parsed = progressLogSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
      // A metric outside its bounds or not a plain number ("1e3", 200000) is not a missing
      // field: name the metric and say it is the range, instead of a generic "required".
      const metricIssues = parsed.error.issues.filter((issue) => issue.path[0] === "metrics");
      if (metricIssues.length > 0) {
        for (const issue of metricIssues) {
          const field = issue.path.map(String).join(".");
          (fieldErrors[field] ??= []).push("metricOutOfRange");
        }
        return fail("metricOutOfRange", fieldErrors);
      }
      return fail("required", fieldErrors);
    }
    const data = parsed.data;

    // Photos are later passed to del() with the store-wide token: only files this
    // garden's own upload route could have produced may be registered.
    const storeHost = expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN);
    if (!data.photos.every((photo) => isOwnGardenPhoto(photo, gardenId, storeHost))) {
      return fail("photoInvalid");
    }

    if (data.objectId && !(await objectInGarden(data.objectId, gardenId))) return fail("notFound");
    if (!(await taskLinksInGarden(gardenId, data))) return fail("notFound");

    const logId = await db.transaction(async (tx) => {
      const [log] = await tx
        .insert(progressLogs)
        .values({
          gardenId,
          objectId: data.objectId || null,
          bedId: data.bedId || null,
          plantId: data.plantId || null,
          authorId: user.id,
          occurredAt: data.occurredAt ? new Date(`${data.occurredAt}T12:00:00Z`) : new Date(),
          note: data.note || null,
          metrics: data.metrics ?? null,
        })
        .returning({ id: progressLogs.id });

      if (data.photos.length > 0) {
        await tx.insert(progressPhotos).values(
          data.photos.map((photo, index) => ({
            logId: log.id,
            url: photo.url,
            pathname: photo.pathname,
            width: photo.width ?? null,
            height: photo.height ?? null,
            sortOrder: index,
            isCover: index === 0,
          })),
        );
      }

      return log.id;
    });

    revalidatePath("/progress");
    revalidatePath("/");
    return ok({ id: logId });
  });
}

export async function deleteProgressLog(logId: string): Promise<ActionResult> {
  return withAction(async () => {
    const [log] = await db
      .select({ gardenId: progressLogs.gardenId })
      .from(progressLogs)
      .where(eq(progressLogs.id, logId))
      .limit(1);
    if (!log) return fail("notFound");

    await requireGardenAccess(log.gardenId, "editContent");

    const photos = await db
      .select({ url: progressPhotos.url, pathname: progressPhotos.pathname })
      .from(progressPhotos)
      .where(eq(progressPhotos.logId, logId));

    // Photo rows cascade with the log; the blobs need an explicit delete.
    // A failure there must not leave the entry undeletable.
    // Rows older than the create-time validation may hold any URL: skip (never
    // throw on) anything that is not provably this garden's own file.
    const storeHost = expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN);
    const urls = photos
      .filter((photo) => isOwnGardenPhoto(photo, log.gardenId, storeHost))
      .map((photo) => photo.url);
    if (urls.length > 0 && process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        await del(urls);
      } catch (error) {
        console.error("[progress] blob cleanup failed", describeError(error));
      }
    }

    await db.delete(progressLogs).where(eq(progressLogs.id, logId));

    revalidatePath("/progress");
    revalidatePath("/");
    return ok();
  });
}
