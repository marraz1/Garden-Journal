import { list } from "@vercel/blob";
import { like } from "drizzle-orm";
import { db } from "@/db";
import { gardens, progressPhotos } from "@/db/schema";
import type { BlobEntry, BlobReferences } from "@/lib/blob-sweep";

/**
 * Lists every blob under `prefix`, following the cursor. `maxPages` bounds the
 * walk so a runaway store can never loop forever (1000 blobs per page).
 */
export async function listAllBlobs(prefix: string, maxPages = 200): Promise<BlobEntry[]> {
  const out: BlobEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const res = await list({ prefix, cursor, limit: 1000 });
    for (const b of res.blobs) {
      out.push({ url: b.url, pathname: b.pathname, uploadedAt: new Date(b.uploadedAt) });
    }
    if (!res.hasMore || !res.cursor) return out;
    cursor = res.cursor;
  }
  throw new Error(`Blob listing for "${prefix}" exceeded ${maxPages} pages`);
}

/**
 * Every blob URL/pathname the database still points at: garden backgrounds and
 * journal photos. A column added later that stores a blob must be added here,
 * or the sweeper would treat its files as orphans.
 */
export async function loadBlobReferences(): Promise<BlobReferences> {
  const [gardenRows, photoRows] = await Promise.all([
    db.select({ url: gardens.backgroundUrl, pathname: gardens.backgroundPathname }).from(gardens),
    db.select({ url: progressPhotos.url, pathname: progressPhotos.pathname }).from(progressPhotos),
  ]);
  const urls = new Set<string>();
  const pathnames = new Set<string>();
  for (const row of [...gardenRows, ...photoRows]) {
    if (row.url) urls.add(row.url);
    if (row.pathname) pathnames.add(row.pathname);
  }
  return { urls, pathnames };
}

/** Background references of one user (cheap: only their own prefix). */
export async function loadUserBackgroundReferences(prefix: string): Promise<BlobReferences> {
  const rows = await db
    .select({ url: gardens.backgroundUrl, pathname: gardens.backgroundPathname })
    .from(gardens)
    .where(like(gardens.backgroundPathname, `${prefix}%`));
  return {
    urls: new Set(rows.flatMap((r) => (r.url ? [r.url] : []))),
    pathnames: new Set(rows.flatMap((r) => (r.pathname ? [r.pathname] : []))),
  };
}
