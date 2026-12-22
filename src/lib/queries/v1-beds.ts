import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { beds } from "@/db/schema";
import type { GridBed } from "@/lib/v1-migration";

/** Beds still on the V1 grid (no map object yet): exactly what `linkV1Plan` converts. */
export async function listV1GridBeds(gardenId: string): Promise<GridBed[]> {
  return db
    .select({ gridX: beds.gridX, gridY: beds.gridY, gridW: beds.gridW, gridH: beds.gridH })
    .from(beds)
    .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId)));
}
