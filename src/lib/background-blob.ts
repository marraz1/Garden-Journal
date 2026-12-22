import { del } from "@vercel/blob";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { gardens } from "@/db/schema";

/**
 * Best-effort removal of a background blob, called only AFTER the database
 * change committed. It never throws: an orphaned file costs storage, while
 * failing the action would leave the user thinking the change did not happen.
 * A blob that another garden still references (same URL or same pathname)
 * is kept: one user can submit the same file for two gardens.
 */
export async function deleteBackgroundBlob(
  url: string | null | undefined,
  pathname?: string | null,
): Promise<void> {
  if (!url) return;
  try {
    const [stillUsed] = await db
      .select({ id: gardens.id })
      .from(gardens)
      .where(
        pathname
          ? or(eq(gardens.backgroundUrl, url), eq(gardens.backgroundPathname, pathname))
          : eq(gardens.backgroundUrl, url),
      )
      .limit(1);
    if (stillUsed) return;
    await del(url);
  } catch (error) {
    // No URL or token in the log: only that it failed.
    console.warn("[background-blob] delete failed", error instanceof Error ? error.name : error);
  }
}
