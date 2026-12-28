import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, tasks } from "@/db/schema";
import { todayInAppZone } from "@/lib/dates";
import { requireGardenAccess } from "@/lib/guards";
import { can } from "@/lib/permissions";
import { hasPlanSurface } from "@/lib/plan/image-garden";
import { monthWindow, boundaryToLocal } from "@/lib/object-page";
import {
  buildOverviewSketch,
  mergeHarvests,
  seasonStart,
  summarizeObjects,
  type HarvestItem,
  type ObjectSummary,
  type OverviewSketch,
} from "@/lib/home";
import { listPlanObjects } from "@/lib/queries/plan-objects";
import { getGarden } from "@/lib/queries/members";
import { resolveTaskTag, type TaskTag } from "@/lib/task-tag";

export interface HomeTask {
  id: string;
  title: string;
  dueDate: string;
  tag: TaskTag | null;
}

export interface HomeData {
  today: string;
  /** V2 gardens have a drawn boundary; V1 gardens do not and keep the bed/plant summary. */
  isV2: boolean;
  areaM2: number | null;
  summary: ObjectSummary;
  /** Null for V1 gardens and for boundaries that cannot be drawn: no map then. */
  sketch: OverviewSketch | null;
  harvest: HarvestItem[];
  todayTasks: HomeTask[];
  canEdit: boolean;
}

/**
 * Everything the V2 Home needs beyond the V1 dashboard counters. Authorises
 * itself (view); every query and join is pinned to `gardenId`, so a stale or
 * foreign object/bed id can never surface another garden's names.
 */
export async function getHomeData(gardenId: string, locale: string): Promise<HomeData> {
  const { role } = await requireGardenAccess(gardenId, "view");
  const today = todayInAppZone();
  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;

  const [garden, objects, taskRows, plantRows, datedObjectRows, treeRows] = await Promise.all([
    getGarden(gardenId),
    listPlanObjects(gardenId),

    db
      .select({
        id: tasks.id,
        title: tasks.title,
        dueDate: tasks.dueDate,
        plantId: tasks.plantId,
        bedName: beds.name,
        objectKind: gardenObjects.kind,
        objectName: gardenObjects.name,
        objectCatalogName: catalogName,
      })
      .from(tasks)
      .leftJoin(beds, and(eq(beds.id, tasks.bedId), eq(beds.gardenId, gardenId)))
      .leftJoin(
        gardenObjects,
        and(eq(gardenObjects.id, tasks.objectId), eq(gardenObjects.gardenId, gardenId)),
      )
      .leftJoin(plantCatalog, eq(plantCatalog.id, gardenObjects.catalogId))
      .where(and(eq(tasks.gardenId, gardenId), eq(tasks.status, "open"), lte(tasks.dueDate, today)))
      .orderBy(asc(tasks.dueDate), asc(tasks.createdAt))
      .limit(8),

    // Dated plants, in a bed or placed straight on a map object (tree, greenhouse...).
    db
      .select({
        id: plants.id,
        catalogName,
        freeformName: plants.freeformName,
        date: plants.expectedHarvestDate,
        objectId: plants.objectId,
        objectKind: gardenObjects.kind,
        objectName: gardenObjects.name,
        bedName: beds.name,
      })
      .from(plants)
      .leftJoin(beds, and(eq(beds.id, plants.bedId), eq(beds.gardenId, gardenId)))
      .leftJoin(
        gardenObjects,
        and(eq(gardenObjects.id, plants.objectId), eq(gardenObjects.gardenId, gardenId)),
      )
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(
        and(
          or(isNotNull(beds.id), isNotNull(gardenObjects.id)),
          ne(plants.status, "removed"),
          isNotNull(plants.expectedHarvestDate),
          gte(plants.expectedHarvestDate, today),
        ),
      )
      .orderBy(asc(plants.expectedHarvestDate))
      .limit(8),

    // Every object that has a dated plant, uncapped by the display limit above, so a
    // tree whose own plant falls outside the top 8 is not also listed by its season.
    db
      .selectDistinct({ objectId: plants.objectId })
      .from(plants)
      .innerJoin(
        gardenObjects,
        and(eq(gardenObjects.id, plants.objectId), eq(gardenObjects.gardenId, gardenId)),
      )
      .where(
        and(
          ne(plants.status, "removed"),
          isNotNull(plants.expectedHarvestDate),
          gte(plants.expectedHarvestDate, today),
        ),
      ),

    // Trees and shrubs carry no harvest date; their catalog season stands in.
    db
      .select({
        id: gardenObjects.id,
        kind: gardenObjects.kind,
        name: gardenObjects.name,
        catalogName,
        from: plantCatalog.harvestFromMonth,
        to: plantCatalog.harvestToMonth,
      })
      .from(gardenObjects)
      .innerJoin(plantCatalog, eq(plantCatalog.id, gardenObjects.catalogId))
      .where(
        and(
          eq(gardenObjects.gardenId, gardenId),
          inArray(gardenObjects.kind, ["tree", "bush"]),
          isNotNull(plantCatalog.harvestFromMonth),
          isNotNull(plantCatalog.harvestToMonth),
        ),
      ),
  ]);

  const isV2 = garden !== null && hasPlanSurface(garden);
  const origin =
    garden && garden.originLat !== null && garden.originLng !== null
      ? { lat: garden.originLat, lng: garden.originLng }
      : null;
  const sketch =
    isV2 && garden
      ? buildOverviewSketch({ boundary: boundaryToLocal(garden.boundary, origin), objects })
      : null;

  // A tree that already has a dated plant on it is listed once, by that date.
  const datedObjects = new Set(datedObjectRows.flatMap((p) => (p.objectId ? [p.objectId] : [])));
  const harvest = mergeHarvests([
    ...plantRows.map((p): HarvestItem => {
      const date = p.date!;
      return {
        id: p.id,
        name: p.catalogName ?? p.freeformName ?? p.objectName ?? p.bedName ?? null,
        kind: p.objectKind ?? null,
        sortDate: date,
        precision: "day",
        month: Number(date.slice(5, 7)),
      };
    }),
    ...treeRows.flatMap((o): HarvestItem[] => {
      if (datedObjects.has(o.id)) return [];
      const window = monthWindow(o.from, o.to);
      const start = window ? seasonStart(window, today) : null;
      if (!start) return [];
      return [
        {
          id: o.id,
          name: o.name ?? o.catalogName,
          kind: o.kind,
          sortDate: start.sortDate,
          precision: "month",
          month: start.month,
        },
      ];
    }),
  ]);

  // Legacy plant links: only tasks with no object and no bed fall back to the plant,
  // like the tasks page. The plant is reached through THIS garden's bed only.
  const plantIds = [
    ...new Set(
      taskRows.flatMap((r) => (r.plantId && !r.objectKind && !r.bedName ? [r.plantId] : [])),
    ),
  ];
  const plantNames = new Map<string, string>();
  if (plantIds.length > 0) {
    const legacy = await db
      .select({ id: plants.id, catalogName, freeformName: plants.freeformName })
      .from(plants)
      .innerJoin(beds, and(eq(beds.id, plants.bedId), eq(beds.gardenId, gardenId)))
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(inArray(plants.id, plantIds));
    for (const p of legacy) {
      const name = p.catalogName ?? p.freeformName;
      if (name) plantNames.set(p.id, name);
    }
  }

  const todayTasks = taskRows.map((r): HomeTask => ({
    id: r.id,
    title: r.title,
    dueDate: r.dueDate,
    tag: resolveTaskTag({
      objectKind: r.objectKind,
      objectName: r.objectName,
      objectCatalogName: r.objectCatalogName,
      bedName: r.bedName,
      plantName: r.plantId ? (plantNames.get(r.plantId) ?? null) : null,
    }),
  }));

  return {
    today,
    isV2,
    areaM2: garden?.areaM2 != null ? Number(garden.areaM2) : null,
    summary: summarizeObjects(objects),
    sketch,
    harvest,
    todayTasks,
    canEdit: can(role, "editContent"),
  };
}
