import "server-only";
import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, type PlantFamily } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { isDrawableKind, type PlanObject } from "@/lib/plan/object-layer";
import { dominantFamily } from "@/lib/plant-families";
import { geometrySchema } from "@/lib/validation";

/**
 * Every object of ONE garden, shaped for the map layer. Authorises itself
 * (view) so a caller cannot forget; non-members get the guard's not-found
 * error and the query is always scoped by `garden_id`, so another garden's
 * objects can never be returned. Rows with an unknown kind or invalid
 * geometry are skipped rather than failing the whole plan.
 */
export async function listPlanObjects(gardenId: string): Promise<PlanObject[]> {
  await requireGardenAccess(gardenId, "view");

  const rows = await db
    .select({
      id: gardenObjects.id,
      kind: gardenObjects.kind,
      name: gardenObjects.name,
      geometry: gardenObjects.geometry,
    })
    .from(gardenObjects)
    .where(eq(gardenObjects.gardenId, gardenId))
    .orderBy(gardenObjects.createdAt, gardenObjects.id);

  // Bed colour = explicit override, else the dominant plant family (same rule
  // as the V1 bed list). Two flat queries instead of one per bed.
  const bedRows = await db
    .select({ id: beds.id, objectId: beds.objectId, colorKey: beds.colorKey })
    .from(beds)
    .where(and(eq(beds.gardenId, gardenId), isNotNull(beds.objectId)));
  const plantRows = bedRows.length
    ? await db
        .select({ bedId: plants.bedId, family: plantCatalog.family })
        .from(plants)
        .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
        .where(
          and(
            inArray(
              plants.bedId,
              bedRows.map((b) => b.id),
            ),
            ne(plants.status, "removed"),
          ),
        )
        .orderBy(asc(plants.createdAt))
    : [];

  const familiesByBed = new Map<string, PlantFamily[]>();
  for (const p of plantRows) {
    if (!p.bedId) continue;
    const list = familiesByBed.get(p.bedId) ?? [];
    list.push((p.family ?? "other") as PlantFamily);
    familiesByBed.set(p.bedId, list);
  }
  const familyByObject = new Map<string, PlantFamily>();
  for (const b of bedRows) {
    if (b.objectId) {
      familyByObject.set(b.objectId, b.colorKey ?? dominantFamily(familiesByBed.get(b.id) ?? []));
    }
  }

  const out: PlanObject[] = [];
  for (const r of rows) {
    const geometry = geometrySchema.safeParse(r.geometry);
    if (!geometry.success || !isDrawableKind(r.kind)) continue;
    out.push({
      id: r.id,
      kind: r.kind,
      name: r.name,
      geometry: geometry.data,
      family: r.kind === "bed" ? (familyByObject.get(r.id) ?? "other") : null,
    });
  }
  return out;
}
