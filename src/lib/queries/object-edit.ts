import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { gardenObjects, plantCatalog, type ObjectKind } from "@/db/schema";
import { diameterFromRadius } from "@/lib/object-edit";
import { readAttributes } from "@/lib/object-page";
import { geometrySchema, type GeometryType } from "@/lib/validation";

export interface ObjectEditData {
  id: string;
  gardenId: string;
  kind: ObjectKind;
  name: string | null;
  catalogId: string | null;
  catalogName: string | null;
  catalogLatinName: string | null;
  variety: string | null;
  plantedYear: number | null;
  geometryType: GeometryType;
  /** Diameter in metres as shown in the field; "" for non-point shapes or unset. */
  diameterM: string;
}

/** What the edit form starts from. Null: missing, or the derived lawn (not editable). */
export async function getObjectEditData(
  objectId: string,
  locale: string,
): Promise<ObjectEditData | null> {
  const [obj] = await db
    .select()
    .from(gardenObjects)
    .where(eq(gardenObjects.id, objectId))
    .limit(1);
  if (!obj || obj.kind === "lawn") return null;
  const geometry = geometrySchema.safeParse(obj.geometry);
  if (!geometry.success) return null;

  const [catalog] = obj.catalogId
    ? await db
        .select({
          name: locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt,
          latinName: plantCatalog.latinName,
        })
        .from(plantCatalog)
        .where(eq(plantCatalog.id, obj.catalogId))
        .limit(1)
    : [];
  const attrs = readAttributes(obj.attributes);
  const g = geometry.data;
  return {
    id: obj.id,
    gardenId: obj.gardenId,
    kind: obj.kind,
    name: obj.name,
    catalogId: obj.catalogId,
    catalogName: catalog?.name ?? null,
    catalogLatinName: catalog?.latinName ?? null,
    variety: attrs.variety ?? null,
    plantedYear: attrs.plantedYear ?? null,
    geometryType: g.type,
    diameterM: g.type === "point" ? diameterFromRadius(g.r) : "",
  };
}
