import { del } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { progressLogs, progressPhotos } from "@/db/schema";

/** Blob pathname prefix the photo uploader and upload route use for a garden. */
export function gardenBlobPrefix(gardenId: string): string {
  return `gardens/${gardenId}/`;
}

/**
 * Journal photo pathnames of one garden. Must run BEFORE the garden row is
 * deleted: the photo rows cascade away with it and the pathnames go too.
 */
export async function collectGardenPhotoPathnames(gardenId: string): Promise<string[]> {
  const rows = await db
    .select({ pathname: progressPhotos.pathname })
    .from(progressPhotos)
    .innerJoin(progressLogs, eq(progressLogs.id, progressPhotos.logId))
    .where(eq(progressLogs.gardenId, gardenId));
  return rows.map((row) => row.pathname);
}

/** Keeps only pathnames that really live under this garden's own prefix. */
export function ownGardenPathnames(gardenId: string, pathnames: readonly string[]): string[] {
  const prefix = gardenBlobPrefix(gardenId);
  const own = pathnames.filter(
    (p) => p.startsWith(prefix) && p.length > prefix.length && !p.split("/").includes(".."),
  );
  return [...new Set(own)];
}

const BATCH = 100;

/**
 * Best-effort removal after the garden delete committed. Never throws: an
 * orphaned file costs storage, failing would make a deleted garden look alive.
 * Pathnames outside `gardens/<gardenId>/` are ignored, so a bad row can never
 * make this delete another garden's (or a background) blob.
 */
export async function deleteGardenPhotoBlobs(
  gardenId: string,
  pathnames: readonly string[],
): Promise<void> {
  const own = ownGardenPathnames(gardenId, pathnames);
  if (own.length === 0 || !process.env.BLOB_READ_WRITE_TOKEN) return;
  for (let i = 0; i < own.length; i += BATCH) {
    try {
      await del(own.slice(i, i + BATCH));
    } catch (error) {
      // No pathnames or token in the log: only that it failed.
      console.warn("[garden-blobs] delete failed", error instanceof Error ? error.name : error);
    }
  }
}
