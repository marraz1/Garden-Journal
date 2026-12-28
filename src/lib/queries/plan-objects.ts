import "server-only";
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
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
import type { PlanListInfo } from "@/lib/plan/list-view";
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
  let badGeometry = 0;
  let badKind = 0;
  for (const r of rows) {
    const geometry = geometrySchema.safeParse(r.geometry);
    if (!geometry.success) {
      badGeometry++;
      continue;
    }
    if (!isDrawableKind(r.kind)) {
      badKind++;
      continue;
    }
    out.push({
      id: r.id,
      kind: r.kind,
      name: r.name,
      geometry: geometry.data,
      family: r.kind === "bed" ? (familyByObject.get(r.id) ?? "other") : null,
    });
  }
  // Skipped rows would otherwise vanish silently. One line per load, counts only: no ids,
  // names or coordinates (garden data), and no output at all on clean data.
  if (badGeometry > 0 || badKind > 0) {
    console.warn(
      `[plan-objects] skipped ${badGeometry + badKind} undrawable row(s): ${badGeometry} invalid geometry, ${badKind} unknown kind`,
    );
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
            and (${progressLogs.metrics}->>'harvestKg')::numeric >= 0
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
  // A row can link an object AND a bed row that belongs to another object; the
  // object page matches either link (OR), so the row counts for each distinct owner.
  const owners = (objectId: string | null, bedId: string | null): string[] => {
    const viaBed = bedId ? (objectOfBed.get(bedId) ?? null) : null;
    const ids = [objectId, viaBed].filter((x): x is string => !!x);
    return [...new Set(ids)];
  };

  const out: Record<string, ObjectFacts> = {};
  const facts = (id: string): ObjectFacts => (out[id] ??= { ...EMPTY_FACTS });

  for (const r of taskCounts) {
    for (const id of owners(r.objectId, r.bedId)) facts(id).openTasks += r.n;
  }
  const kgByObject = new Map<string, Map<number, number>>();
  for (const r of logRows) {
    for (const id of owners(r.objectId, r.bedId)) {
      facts(id).entries += r.n;
      if (r.kg !== null && r.kg !== undefined) {
        const years = kgByObject.get(id) ?? new Map<number, number>();
        years.set(r.year, (years.get(r.year) ?? 0) + Number(r.kg));
        kgByObject.set(id, years);
      }
    }
  }
  for (const [id, years] of kgByObject) {
    const year = Math.max(...years.keys());
    facts(id).harvest = { year, kg: Math.round(years.get(year)! * 100) / 100 };
  }
  for (const n of named) facts(n.id).catalogName = n.name;
  return out;
}

/**
 * Searchable species/variety facts per object for the list view (R2.5), keyed
 * by object id. Covers the object's own catalog species and `variety`
 * attribute, plus the plants living in a bed (via `bed.object_id`) or placed
 * directly on the object. Two flat queries, scoped by garden; the guard runs
 * first so another garden's data cannot leak.
 */
export async function listPlanObjectInfo(
  gardenId: string,
  locale: string,
): Promise<Record<string, PlanListInfo>> {
  await requireGardenAccess(gardenId, "view");
  const en = locale === "en";
  const info = new Map<
    string,
    { species: Set<string>; varieties: Set<string>; terms: Set<string> }
  >();
  const entry = (id: string) => {
    let e = info.get(id);
    if (!e) {
      e = { species: new Set(), varieties: new Set(), terms: new Set() };
      info.set(id, e);
    }
    return e;
  };
  const addSpecies = (
    id: string,
    c: { nameLt: string | null; nameEn: string | null; latin: string | null },
  ) => {
    const e = entry(id);
    const shown = en ? c.nameEn : c.nameLt;
    const other = en ? c.nameLt : c.nameEn;
    if (shown) e.species.add(shown);
    if (other) e.terms.add(other);
    if (c.latin) e.terms.add(c.latin);
  };
  const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

  const own = await db
    .select({
      id: gardenObjects.id,
      attributes: gardenObjects.attributes,
      nameLt: plantCatalog.nameLt,
      nameEn: plantCatalog.nameEn,
      latin: plantCatalog.latinName,
    })
    .from(gardenObjects)
    .leftJoin(plantCatalog, eq(plantCatalog.id, gardenObjects.catalogId))
    .where(eq(gardenObjects.gardenId, gardenId));
  for (const r of own) {
    if (r.nameLt || r.nameEn) addSpecies(r.id, r);
    const variety = clean((r.attributes as Record<string, unknown> | null)?.variety);
    if (variety) entry(r.id).varieties.add(variety);
  }

  const inside = await db
    .select({
      ownerId: sql<string | null>`coalesce(${beds.objectId}, ${plants.objectId})`,
      freeform: plants.freeformName,
      variety: plants.variety,
      nameLt: plantCatalog.nameLt,
      nameEn: plantCatalog.nameEn,
      latin: plantCatalog.latinName,
    })
    .from(plants)
    .leftJoin(beds, eq(beds.id, plants.bedId))
    .leftJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
    .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
    .where(
      and(
        ne(plants.status, "removed"),
        or(eq(beds.gardenId, gardenId), eq(gardenObjects.gardenId, gardenId)),
      ),
    )
    // Deterministic order: species and varieties are listed in first-seen order.
    .orderBy(plants.createdAt, plants.id);
  for (const r of inside) {
    if (!r.ownerId) continue;
    if (r.nameLt || r.nameEn) addSpecies(r.ownerId, r);
    const freeform = clean(r.freeform);
    if (freeform) entry(r.ownerId).species.add(freeform);
    const variety = clean(r.variety);
    if (variety) entry(r.ownerId).varieties.add(variety);
  }

  return Object.fromEntries(
    [...info].map(([id, e]) => [
      id,
      { species: [...e.species], varieties: [...e.varieties], terms: [...e.terms] },
    ]),
  );
}
