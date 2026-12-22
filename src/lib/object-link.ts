import "server-only";
import { and, eq, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, plants } from "@/db/schema";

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

/** True when the (V1) bed row belongs to THIS garden. */
export async function bedInGarden(bedId: string, gardenId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: beds.id })
    .from(beds)
    .where(and(eq(beds.id, bedId), eq(beds.gardenId, gardenId)))
    .limit(1);
  return Boolean(row);
}

/**
 * True when the plant belongs to THIS garden: through its bed, or, for a V2
 * standalone plant (bed_id null), through its map object.
 */
export async function plantInGarden(plantId: string, gardenId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: plants.id })
    .from(plants)
    .leftJoin(beds, eq(beds.id, plants.bedId))
    .leftJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
    .where(
      and(
        eq(plants.id, plantId),
        or(eq(beds.gardenId, gardenId), eq(gardenObjects.gardenId, gardenId)),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Validates the bed/plant ids a form sends. Only ids that differ from what is
 * already stored are checked, so a legacy link the form echoes back untouched
 * never blocks an edit. Returns false when any supplied id is foreign or stale.
 */
export async function taskLinksInGarden(
  gardenId: string,
  links: { bedId?: string | null; plantId?: string | null },
  current: { bedId?: string | null; plantId?: string | null } = {},
): Promise<boolean> {
  if (links.bedId && links.bedId !== current.bedId && !(await bedInGarden(links.bedId, gardenId))) {
    return false;
  }
  if (
    links.plantId &&
    links.plantId !== current.plantId &&
    !(await plantInGarden(links.plantId, gardenId))
  ) {
    return false;
  }
  return true;
}
