import "server-only";
import type { PgColumn } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, isNotNull, ne, or } from "drizzle-orm";
import { db } from "@/db";
import {
  beds,
  gardenObjects,
  gardens,
  plantCatalog,
  progressLogs,
  progressPhotos,
  tasks,
  type ObjectKind,
  type TaskType,
} from "@/db/schema";
import { geometrySchema, type Geometry } from "@/lib/validation";
import {
  boundaryToLocal,
  buildSketch,
  crownDiameterM,
  harvestByYear,
  monthWindow,
  readAttributes,
  type HarvestYear,
  type MonthWindow,
  type Sketch,
} from "@/lib/object-page";
import { getBedDetail, type BedDetail } from "@/lib/queries/bed-detail";

/** Only what is needed to authorise: no geometry, no coordinates. */
export async function getObjectGardenId(objectId: string): Promise<string | null> {
  const [row] = await db
    .select({ gardenId: gardenObjects.gardenId })
    .from(gardenObjects)
    .where(eq(gardenObjects.id, objectId))
    .limit(1);
  return row?.gardenId ?? null;
}

/**
 * Where a bed's V1 page used to land: its linked object, or null for a V1 bed
 * that has no object yet. Returns the garden too so the caller can authorise.
 */
export async function getBedObjectLink(
  bedId: string,
): Promise<{ gardenId: string; objectId: string | null } | null> {
  const [row] = await db
    .select({ gardenId: beds.gardenId, objectId: beds.objectId })
    .from(beds)
    .where(eq(beds.id, bedId))
    .limit(1);
  return row ?? null;
}

export interface ObjectPageData {
  id: string;
  gardenId: string;
  kind: ObjectKind;
  name: string | null;
  catalogName: string | null;
  latinName: string | null;
  variety: string | null;
  plantedYear: number | null;
  crownDiameterM: number | null;
  harvestWindow: MonthWindow | null;
  pruneWindow: MonthWindow | null;
  sketch: Sketch | null;
  tasks: { id: string; title: string; type: TaskType; dueDate: string }[];
  harvest: HarvestYear[];
  entries: { id: string; occurredAt: Date; note: string | null; photoUrl: string | null }[];
  /** Beds only: the V1 bed page content. */
  bed: BedDetail | null;
}

export async function getObjectPage(
  objectId: string,
  locale: string,
): Promise<ObjectPageData | null> {
  const [obj] = await db
    .select()
    .from(gardenObjects)
    .where(eq(gardenObjects.id, objectId))
    .limit(1);
  if (!obj) return null;

  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;
  const [bedRow] =
    obj.kind === "bed"
      ? await db.select({ id: beds.id }).from(beds).where(eq(beds.objectId, obj.id)).limit(1)
      : [];

  // A bed's work and history may be logged against the bed row (V1) or the object.
  const linked = (objectCol: PgColumn, bedCol: PgColumn) =>
    bedRow ? or(eq(objectCol, obj.id), eq(bedCol, bedRow.id)) : eq(objectCol, obj.id);

  const [garden, catalog, taskRows, entryRows, metricRows, others, bed] = await Promise.all([
    db
      .select({
        boundary: gardens.boundary,
        originLat: gardens.originLat,
        originLng: gardens.originLng,
      })
      .from(gardens)
      .where(eq(gardens.id, obj.gardenId))
      .limit(1)
      .then((r) => r[0]),

    obj.catalogId
      ? db
          .select({
            name: catalogName,
            latinName: plantCatalog.latinName,
            harvestFrom: plantCatalog.harvestFromMonth,
            harvestTo: plantCatalog.harvestToMonth,
            pruneFrom: plantCatalog.pruneFromMonth,
            pruneTo: plantCatalog.pruneToMonth,
          })
          .from(plantCatalog)
          .where(eq(plantCatalog.id, obj.catalogId))
          .limit(1)
          .then((r) => r[0])
      : Promise.resolve(undefined),

    db
      .select({ id: tasks.id, title: tasks.title, type: tasks.type, dueDate: tasks.dueDate })
      .from(tasks)
      .where(
        and(
          eq(tasks.gardenId, obj.gardenId),
          eq(tasks.status, "open"),
          linked(tasks.objectId, tasks.bedId),
        ),
      )
      .orderBy(asc(tasks.dueDate))
      .limit(20),

    db
      .select({
        id: progressLogs.id,
        occurredAt: progressLogs.occurredAt,
        note: progressLogs.note,
        photoUrl: progressPhotos.url,
      })
      .from(progressLogs)
      .leftJoin(
        progressPhotos,
        and(eq(progressPhotos.logId, progressLogs.id), eq(progressPhotos.isCover, true)),
      )
      .where(
        and(
          eq(progressLogs.gardenId, obj.gardenId),
          linked(progressLogs.objectId, progressLogs.bedId),
        ),
      )
      .orderBy(desc(progressLogs.occurredAt), desc(progressLogs.createdAt), desc(progressLogs.id))
      .limit(12),

    // Harvest sums span all entries, not just the 12 shown; bounded anyway.
    db
      .select({ occurredAt: progressLogs.occurredAt, metrics: progressLogs.metrics })
      .from(progressLogs)
      .where(
        and(
          eq(progressLogs.gardenId, obj.gardenId),
          isNotNull(progressLogs.metrics),
          linked(progressLogs.objectId, progressLogs.bedId),
        ),
      )
      .limit(5000),

    db
      .select({ geometry: gardenObjects.geometry })
      .from(gardenObjects)
      .where(
        and(
          eq(gardenObjects.gardenId, obj.gardenId),
          ne(gardenObjects.id, obj.id),
          ne(gardenObjects.kind, "lawn"),
        ),
      )
      .limit(60),

    bedRow ? getBedDetail(bedRow.id, locale) : Promise.resolve(null),
  ]);

  const geometry = geometrySchema.safeParse(obj.geometry);
  const attrs = readAttributes(obj.attributes);
  const origin =
    garden?.originLat != null && garden.originLng != null
      ? { lat: garden.originLat, lng: garden.originLng }
      : null;

  const otherGeometries: Geometry[] = [];
  for (const row of others) {
    const g = geometrySchema.safeParse(row.geometry);
    if (g.success) otherGeometries.push(g.data);
  }

  return {
    id: obj.id,
    gardenId: obj.gardenId,
    kind: obj.kind,
    name: obj.name,
    catalogName: catalog?.name ?? null,
    latinName: catalog?.latinName ?? null,
    variety: attrs.variety ?? null,
    plantedYear: attrs.plantedYear ?? null,
    crownDiameterM: geometry.success ? crownDiameterM(geometry.data, obj.kind) : null,
    harvestWindow: monthWindow(catalog?.harvestFrom ?? null, catalog?.harvestTo ?? null),
    pruneWindow: monthWindow(catalog?.pruneFrom ?? null, catalog?.pruneTo ?? null),
    sketch: geometry.success
      ? buildSketch({
          object: geometry.data,
          boundary: boundaryToLocal(garden?.boundary ?? null, origin),
          others: otherGeometries,
        })
      : null,
    tasks: taskRows,
    harvest: harvestByYear(metricRows),
    entries: entryRows,
    bed,
  };
}
