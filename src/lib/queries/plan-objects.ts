import "server-only";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  beds,
  gardenObjects,
  plantCatalog,
  plants,
  progressLogs,
  tasks,
  type PlantFamily,
} from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { isDrawableKind, type PlanObject } from "@/lib/plan/object-layer";
import { dominantFamily } from "@/lib/plant-families";
import { geometrySchema } from "@/lib/validation";
import { APP_TIME_ZONE } from "@/lib/dates";
import { EMPTY_FACTS, type ObjectFacts } from "@/lib/plan/object-facts";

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

/**
 * Peek-card numbers for every object of ONE garden, in a fixed number of
 * queries (no per-object round trip). Work and history of a V2 bed may be
 * logged against the object or its bed row (V1 link), so both are folded onto
 * the object, exactly as the object page does. Authorises itself (view).
 */
export async function listPlanObjectFacts(
  gardenId: string,
  locale: string,
): Promise<Record<string, ObjectFacts>> {
  await requireGardenAccess(gardenId, "view");

  const catalogName = locale === "en" ? plantCatalog.nameEn : plantCatalog.nameLt;
  const [bedRows, taskCounts, logRows, named] = await Promise.all([
    db
      .select({ id: beds.id, objectId: beds.objectId })
      .from(beds)
      .where(and(eq(beds.gardenId, gardenId), isNotNull(beds.objectId))),
    db
      .select({
        objectId: tasks.objectId,
        bedId: tasks.bedId,
        n: sql<number>`count(*)::int`,
      })
      .from(tasks)
      .where(and(eq(tasks.gardenId, gardenId), eq(tasks.status, "open")))
      .groupBy(tasks.objectId, tasks.bedId),
    // Aggregated in SQL (no row cap): per object/bed link and year, entry count
    // and harvest kg. harvestKg is a number or a "2,5"-style string in jsonb;
    // anything else, or a negative, adds nothing (same rule as `readKg`).
    db
      .select({
        objectId: progressLogs.objectId,
        bedId: progressLogs.bedId,
        year: sql<number>`extract(year from ${progressLogs.occurredAt} at time zone ${APP_TIME_ZONE})::int`,
        n: sql<number>`count(*)::int`,
        kg: sql<string | null>`sum(case
          when jsonb_typeof(${progressLogs.metrics}->'harvestKg') = 'number'
            then (${progressLogs.metrics}->>'harvestKg')::numeric
          when jsonb_typeof(${progressLogs.metrics}->'harvestKg') = 'string'
            and replace(btrim(${progressLogs.metrics}->>'harvestKg'), ',', '.') ~ '^[0-9]+(\\.[0-9]+)?$'
            then replace(btrim(${progressLogs.metrics}->>'harvestKg'), ',', '.')::numeric
        end)`,
      })
      .from(progressLogs)
      .where(eq(progressLogs.gardenId, gardenId))
      // Ordinals: the year expression carries a bind parameter, so repeating it would not match.
      .groupBy(progressLogs.objectId, progressLogs.bedId, sql`3`),
    db
      .select({ id: gardenObjects.id, name: catalogName })
      .from(gardenObjects)
      .innerJoin(plantCatalog, eq(plantCatalog.id, gardenObjects.catalogId))
      .where(eq(gardenObjects.gardenId, gardenId)),
  ]);

  const objectOfBed = new Map<string, string>();
  for (const b of bedRows) if (b.objectId) objectOfBed.set(b.id, b.objectId);
  const owner = (objectId: string | null, bedId: string | null) =>
    objectId ?? (bedId ? (objectOfBed.get(bedId) ?? null) : null);

  const out: Record<string, ObjectFacts> = {};
  const facts = (id: string): ObjectFacts => (out[id] ??= { ...EMPTY_FACTS });

  for (const r of taskCounts) {
    const id = owner(r.objectId, r.bedId);
    if (id) facts(id).openTasks += r.n;
  }
  const kgByObject = new Map<string, Map<number, number>>();
  for (const r of logRows) {
    const id = owner(r.objectId, r.bedId);
    if (!id) continue;
    facts(id).entries += r.n;
    if (r.kg !== null && r.kg !== undefined) {
      const years = kgByObject.get(id) ?? new Map<number, number>();
      years.set(r.year, (years.get(r.year) ?? 0) + Number(r.kg));
      kgByObject.set(id, years);
    }
  }
  for (const [id, years] of kgByObject) {
    const year = Math.max(...years.keys());
    facts(id).harvest = { year, kg: Math.round(years.get(year)! * 100) / 100 };
  }
  for (const n of named) facts(n.id).catalogName = n.name;
  return out;
}
