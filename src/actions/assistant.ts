"use server";

import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, gardens, plantCatalog, plants, tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { todayInAppZone } from "@/lib/dates";
import { requireGardenAccess } from "@/lib/guards";
import {
  scopeReferences,
  trimGardenState,
  type AssistantGardenState,
  type GardenStateRaw,
} from "@/lib/assistant/garden-state";

// How many rows each query may fetch. Above the trimming limits so the cut is made (and counted)
// in one place; below "unbounded" so a huge garden cannot load the whole table.
const FETCH = { objects: 200, beds: 200, plants: 400, tasks: 1100, ids: 5000 } as const;

/**
 * The assistant's `get_garden_state` tool (AI-08, #334): today's date plus the garden's objects,
 * beds, plants and open tasks, with ids, trimmed to a bounded size.
 *
 * Read by any member (`view`). A non-member gets `notFound`, like every garden action. Each query
 * names its columns and filters by `gardenId`; email, members, address, coordinates, geometry and
 * photos are never selected. Works for V1 gardens (no objects, beds only) and V2 gardens alike.
 */
export async function getAssistantGardenState(
  gardenId: string,
): Promise<ActionResult<AssistantGardenState>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "view");

    const today = todayInAppZone();
    const openTask = and(eq(tasks.gardenId, gardenId), eq(tasks.status, "open"));
    // A plant belongs to this garden through its bed, or (bed-less, V2) through its object. The
    // join pins it to this garden, so a stale id can never surface another garden's plant.
    const bedPlant = and(eq(gardens.id, gardenId), ne(plants.status, "removed"));
    const objectPlant = and(bedPlant, isNull(plants.bedId));

    const [
      [garden],
      objectRows,
      bedRows,
      plantBedRows,
      plantObjectRows,
      taskRows,
      [objectCount],
      [bedCount],
      [plantBedCount],
      [plantObjectCount],
      [taskCount],
      ownObjectIds,
      ownBedIds,
      ownBedPlantIds,
      ownObjectPlantIds,
    ] = await Promise.all([
      db
        .select({ id: gardens.id, name: gardens.name })
        .from(gardens)
        .where(eq(gardens.id, gardenId)),
      db
        .select({
          id: gardenObjects.id,
          kind: gardenObjects.kind,
          name: gardenObjects.name,
          plant: plantCatalog.nameLt,
          attributes: gardenObjects.attributes,
        })
        .from(gardenObjects)
        .leftJoin(plantCatalog, eq(plantCatalog.id, gardenObjects.catalogId))
        .where(eq(gardenObjects.gardenId, gardenId))
        .orderBy(asc(gardenObjects.createdAt), asc(gardenObjects.id))
        .limit(FETCH.objects),
      db
        .select({
          id: beds.id,
          name: beds.name,
          objectId: beds.objectId,
          sunExposure: beds.sunExposure,
          notes: beds.notes,
        })
        .from(beds)
        .where(eq(beds.gardenId, gardenId))
        .orderBy(asc(beds.createdAt), asc(beds.id))
        .limit(FETCH.beds),
      plantSelect()
        .innerJoin(beds, eq(beds.id, plants.bedId))
        .innerJoin(gardens, eq(gardens.id, beds.gardenId))
        .where(bedPlant)
        .orderBy(asc(plants.createdAt), asc(plants.id))
        .limit(FETCH.plants),
      plantSelect()
        .innerJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
        .innerJoin(gardens, eq(gardens.id, gardenObjects.gardenId))
        .where(objectPlant)
        .orderBy(asc(plants.createdAt), asc(plants.id))
        .limit(FETCH.plants),
      db
        .select({
          id: tasks.id,
          title: tasks.title,
          notes: tasks.notes,
          type: tasks.type,
          dueDate: tasks.dueDate,
          recurrence: tasks.recurrence,
          bedId: tasks.bedId,
          plantId: tasks.plantId,
          objectId: tasks.objectId,
        })
        .from(tasks)
        .where(openTask)
        // Due date first: overdue tasks lead, so a cut never takes one while a later task stays.
        .orderBy(asc(tasks.dueDate), asc(tasks.id))
        .limit(FETCH.tasks),
      db.select({ n: count() }).from(gardenObjects).where(eq(gardenObjects.gardenId, gardenId)),
      db.select({ n: count() }).from(beds).where(eq(beds.gardenId, gardenId)),
      db
        .select({ n: count() })
        .from(plants)
        .innerJoin(beds, eq(beds.id, plants.bedId))
        .innerJoin(gardens, eq(gardens.id, beds.gardenId))
        .where(bedPlant),
      db
        .select({ n: count() })
        .from(plants)
        .innerJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
        .innerJoin(gardens, eq(gardens.id, gardenObjects.gardenId))
        .where(objectPlant),
      db.select({ n: count() }).from(tasks).where(openTask),
      // This garden's own ids, so a corrupt row that names another garden's bed, plant or object
      // never has that id echoed to the model (see `scopeReferences`).
      db
        .select({ id: gardenObjects.id })
        .from(gardenObjects)
        .where(eq(gardenObjects.gardenId, gardenId))
        .limit(FETCH.ids),
      db.select({ id: beds.id }).from(beds).where(eq(beds.gardenId, gardenId)).limit(FETCH.ids),
      db
        .select({ id: plants.id })
        .from(plants)
        .innerJoin(beds, eq(beds.id, plants.bedId))
        .where(eq(beds.gardenId, gardenId))
        .limit(FETCH.ids),
      db
        .select({ id: plants.id })
        .from(plants)
        .innerJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
        .where(and(eq(gardenObjects.gardenId, gardenId), isNull(plants.bedId)))
        .limit(FETCH.ids),
    ]);
    if (!garden) return fail("notFound");

    const plantRows = [...plantBedRows, ...plantObjectRows];

    const raw: GardenStateRaw = {
      today,
      garden,
      objects: objectRows.map((o) => ({
        id: o.id,
        kind: o.kind,
        name: o.name,
        plant: o.plant,
        variety: pickVariety(o.attributes),
      })),
      beds: bedRows,
      plants: plantRows,
      tasks: taskRows.map(({ recurrence, ...t }) => ({ ...t, recurring: recurrence !== null })),
      totals: {
        objects: objectCount?.n ?? 0,
        beds: bedCount?.n ?? 0,
        plants: (plantBedCount?.n ?? 0) + (plantObjectCount?.n ?? 0),
        tasks: taskCount?.n ?? 0,
      },
    };
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    return ok(
      trimGardenState(
        scopeReferences(raw, {
          objects: new Set(ids(ownObjectIds)),
          beds: new Set(ids(ownBedIds)),
          plants: new Set([...ids(ownBedPlantIds), ...ids(ownObjectPlantIds)]),
        }),
      ),
    );
  });
}

function plantSelect() {
  return db
    .select({
      id: plants.id,
      name: sql<string | null>`coalesce(${plantCatalog.nameLt}, ${plants.freeformName})`,
      nameEn: plantCatalog.nameEn,
      variety: plants.variety,
      quantity: plants.quantity,
      status: plants.status,
      bedId: plants.bedId,
      objectId: plants.objectId,
      plantedDate: plants.plantedDate,
      expectedHarvestDate: plants.expectedHarvestDate,
    })
    .from(plants)
    .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId));
}

function pickVariety(attributes: unknown): string | null {
  const v = (attributes as { variety?: unknown } | null)?.variety;
  return typeof v === "string" ? v : null;
}
