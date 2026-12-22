import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { gardenObjects } from "@/db/schema";

/**
 * True when the object exists in THIS garden. Forms link tasks and entries to
 * objects by id, so a foreign or stale id must never be stored.
 */
export async function objectInGarden(objectId: string, gardenId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: gardenObjects.id })
    .from(gardenObjects)
    .where(
      and(
        eq(gardenObjects.id, objectId),
        eq(gardenObjects.gardenId, gardenId),
        // The lawn is derived, not a place anything can be linked to (the picker never offers it).
        ne(gardenObjects.kind, "lawn"),
      ),
    )
    .limit(1);
  return Boolean(row);
}
