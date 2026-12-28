import "server-only";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { beds, plantCatalog, plants, type PlantFamily } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { dominantFamily } from "@/lib/plant-families";

export interface BedWithPlants {
  id: string;
  name: string;
  gridX: number;
  gridY: number;
  gridW: number;
  gridH: number;
  colorKey: PlantFamily | null;
  sunExposure: "full" | "partial" | "shade" | null;
  soilType: string | null;
  notes: string | null;
  /** Colour actually rendered: explicit override, else the dominant family. */
  family: PlantFamily;
  plants: { id: string; name: string; status: string; family: PlantFamily }[];
}

/**
 * The V1 grid beds of a garden. A V2 bed detail row (`beds.objectId` set) belongs to a
 * plan object and never shows on the grid, so it is excluded here. Authorises itself
 * (view): non-members get the guard's not-found error.
 */
export async function listBedsWithPlants(
  gardenId: string,
  locale: string,
): Promise<BedWithPlants[]> {
  await requireGardenAccess(gardenId, "view");

  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;

  const [bedRows, plantRows] = await Promise.all([
    db
      .select()
      .from(beds)
      .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId)))
      .orderBy(asc(beds.gridY), asc(beds.gridX)),

    db
      .select({
        id: plants.id,
        bedId: plants.bedId,
        status: plants.status,
        catalogName,
        freeformName: plants.freeformName,
        family: plantCatalog.family,
      })
      .from(plants)
      .innerJoin(beds, eq(beds.id, plants.bedId))
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId), ne(plants.status, "removed")))
      .orderBy(asc(plants.createdAt)),
  ]);

  return bedRows.map((bed) => {
    const bedPlants = plantRows
      .filter((plant) => plant.bedId === bed.id)
      .map((plant) => ({
        id: plant.id,
        name: plant.catalogName ?? plant.freeformName ?? "",
        status: plant.status,
        family: (plant.family ?? "other") as PlantFamily,
      }));

    return {
      id: bed.id,
      name: bed.name,
      gridX: bed.gridX,
      gridY: bed.gridY,
      gridW: bed.gridW,
      gridH: bed.gridH,
      colorKey: bed.colorKey,
      sunExposure: bed.sunExposure,
      soilType: bed.soilType,
      notes: bed.notes,
      family: bed.colorKey ?? dominantFamily(bedPlants.map((p) => p.family)),
      plants: bedPlants,
    };
  });
}

export async function getBed(bedId: string) {
  const [bed] = await db.select().from(beds).where(eq(beds.id, bedId)).limit(1);
  return bed ?? null;
}
