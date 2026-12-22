import "server-only";
import { and, asc, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, tasks, type TaskType } from "@/db/schema";
import { addDaysIso, todayInAppZone } from "@/lib/dates";
import type { RecurrenceRule } from "@/lib/recurrence";
import { resolveTaskTag, type TaskTag } from "@/lib/task-tag";

export interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  type: TaskType;
  dueDate: string;
  status: "open" | "done" | "skipped";
  recurrence: RecurrenceRule | null;
  bedId: string | null;
  bedName: string | null;
  plantId: string | null;
  objectId: string | null;
  /** The object a legacy bed-linked task points at, so the form can show it. */
  bedObjectId: string | null;
  /** Object tag for the row; null for a task attached to nothing. */
  tag: TaskTag | null;
}

/**
 * Open tasks plus anything completed in the last two weeks, so the list can
 * show recent history without loading a whole season.
 */
export async function listTasks(gardenId: string, locale = "lt"): Promise<TaskRow[]> {
  const cutoff = addDaysIso(todayInAppZone(), -14);
  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;

  // Every join is pinned to this garden, so a stale or foreign id can never
  // surface another garden's object or bed name.
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      notes: tasks.notes,
      type: tasks.type,
      dueDate: tasks.dueDate,
      status: tasks.status,
      recurrence: tasks.recurrence,
      bedId: tasks.bedId,
      bedName: beds.name,
      bedObjectId: beds.objectId,
      plantId: tasks.plantId,
      objectId: tasks.objectId,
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
    .where(and(eq(tasks.gardenId, gardenId), gte(tasks.dueDate, cutoff)))
    .orderBy(asc(tasks.dueDate), desc(tasks.createdAt))
    .limit(500);

  // Legacy plant links: only tasks with no object and no bed fall back to the plant.
  const plantIds = [
    ...new Set(rows.flatMap((r) => (r.plantId && !r.objectKind && !r.bedName ? [r.plantId] : []))),
  ];
  const plantNames = new Map<string, string>();
  if (plantIds.length > 0) {
    const plantRows = await db
      .select({ id: plants.id, catalogName, freeformName: plants.freeformName })
      .from(plants)
      .innerJoin(beds, and(eq(beds.id, plants.bedId), eq(beds.gardenId, gardenId)))
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(inArray(plants.id, plantIds));
    for (const p of plantRows) {
      const name = p.catalogName ?? p.freeformName;
      if (name) plantNames.set(p.id, name);
    }
  }

  return rows.map(({ objectKind, objectName, objectCatalogName, ...row }) => ({
    ...row,
    tag: resolveTaskTag({
      objectKind,
      objectName,
      objectCatalogName,
      bedName: row.bedName,
      plantName: row.plantId ? (plantNames.get(row.plantId) ?? null) : null,
    }),
  })) as TaskRow[];
}

export interface TaskTargets {
  beds: { id: string; name: string }[];
  plants: { id: string; bedId: string; name: string }[];
}

/** Beds and plants offered as optional links on the task form. */
export async function listTaskTargets(gardenId: string, locale: string): Promise<TaskTargets> {
  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;

  const [bedRows, plantRows] = await Promise.all([
    db
      .select({ id: beds.id, name: beds.name })
      .from(beds)
      .where(eq(beds.gardenId, gardenId))
      .orderBy(asc(beds.name)),

    db
      .select({
        id: plants.id,
        bedId: plants.bedId,
        catalogName,
        freeformName: plants.freeformName,
      })
      .from(plants)
      .innerJoin(beds, eq(beds.id, plants.bedId))
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(and(eq(beds.gardenId, gardenId), ne(plants.status, "removed"))),
  ]);

  return {
    beds: bedRows,
    // The inner join on beds already excludes object-only plants (bed_id null);
    // the guard narrows the type for TypeScript.
    plants: plantRows.flatMap((plant) =>
      plant.bedId
        ? [
            {
              id: plant.id,
              bedId: plant.bedId,
              name: plant.catalogName ?? plant.freeformName ?? "",
            },
          ]
        : [],
    ),
  };
}
