"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, tasks, type ObjectKind } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { validateObjectInput } from "@/lib/garden-objects";
import { geometriesFitFrame, imageFrameOf } from "@/lib/garden-image";
import type { ImageFrame } from "@/lib/image-plan";
import { requireGardenAccess } from "@/lib/guards";
import { todayInAppZone } from "@/lib/dates";
import { plantedYearError, plantedYearMax, radiusFromDiameter } from "@/lib/object-edit";
import { lawnSyncNeeded, type ObjectShape } from "@/lib/lawn-store";
import { lockGarden, syncLawn, type DbTx } from "@/lib/lawn-sync";
import {
  kindAllowsCatalog,
  kindChangeAllowed,
  newObjectSchema,
  newObjectsSchema,
  objectPatchSchema,
  type NewObjectInput,
} from "@/lib/object-input";
import { attributeSchemas, type Geometry } from "@/lib/validation";

/**
 * Map object actions (V2-08, spec sections 3.4 and 6).
 *
 * Every action: `requireGardenAccess(gardenId, "editContent")` first (viewers
 * rejected, non-members get `notFound`), then validation, then ONE
 * transaction (WebSocket pool driver, see `src/db/index.ts`) containing the
 * write and, when an area object is involved, the lawn recompute. Every object
 * id is looked up together with `gardenId`, so an id from another garden is
 * indistinguishable from a missing one (`notFound`).
 *
 * Behaviour decisions:
 * - A `bed` object also gets its `beds` detail row (object_id + object_kind =
 *   'bed'). V2 beds are stored with a 0x0 grid, which marks them as "not on the
 *   V1 grid"; `deleteObject` removes that detail row but never a bed that has a
 *   real V1 grid position (it is unlinked by the FK's SET NULL instead).
 * - The kind of a bed object is locked (`objectKindLocked`), in both
 *   directions; other kinds may change among themselves.
 * - Deleting an object never deletes tasks or progress logs: logs/tasks use
 *   `object_id ... SET NULL`, and the cascades that would otherwise take tasks
 *   with them (task.plant_id / task.bed_id are ON DELETE CASCADE) are
 *   neutralised first by nulling those links. Plants that live only on the
 *   object (plant.object_id) or in a removed V2 bed are deleted with it.
 * - The derived `lawn` object cannot be created, edited or deleted by users.
 */

/** Thrown inside a transaction to roll it back with an `errors.*` key. */
class Abort extends Error {
  constructor(
    readonly key: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(key);
  }
}

async function transact<T>(
  gardenId: string,
  fn: (tx: DbTx, frame: ImageFrame | null) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return ok(
      await db.transaction(async (tx) => {
        // Lock order: garden row first, always (see `lockGarden`). The same
        // read tells an image garden's frame, so the check cannot race a scale change.
        const locked = await lockGarden(tx, gardenId);
        return fn(tx, imageFrameOf(locked));
      }),
    );
  } catch (error) {
    if (error instanceof Abort) return fail(error.key, error.fieldErrors);
    if (isForeignKeyViolation(error)) return fail("objectKindLocked");
    throw error;
  }
}

/** Backstop for the bed kind FK (23503), possibly wrapped by Drizzle (`cause`). */
function isForeignKeyViolation(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string; cause?: unknown } | null;
  const c = (e?.cause ?? null) as { code?: string; constraint?: string } | null;
  const hit = (x: { code?: string; constraint?: string } | null) =>
    x?.code === "23503" && x.constraint === "bed_object_kind_fk";
  return hit(e) || hit(c);
}

type ValidItem = {
  kind: ObjectKind;
  geometry: Geometry;
  attributes: Record<string, unknown>;
  name: string | null;
  catalogId: string | null;
};

/** Validates one item; `index` is reported for batches (never any content). */
function validateItem(item: NewObjectInput, index: number | null): ValidItem {
  const bad = () =>
    new Abort("objectInvalid", index === null ? undefined : { items: [String(index)] });
  const checked = validateObjectInput(item.kind, item.geometry, item.attributes ?? {});
  if (!checked.success) throw bad();
  const catalogId = item.catalogId ?? null;
  if (catalogId !== null && !kindAllowsCatalog(item.kind)) throw bad();
  return {
    kind: item.kind,
    geometry: checked.data.geometry,
    attributes: checked.data.attributes,
    name: item.name ?? null,
    catalogId,
  };
}

/**
 * Image gardens only (`frame` set): an object whose extent leaves the image is
 * refused. Map and V1 gardens pass `null` and are not checked. `index` is the
 * batch position, never any content.
 */
function assertInsideImage(frame: ImageFrame | null, geometry: Geometry, index: number | null) {
  if (frame && !geometriesFitFrame([geometry], frame)) {
    throw new Abort("objectOutsideImage", index === null ? undefined : { items: [String(index)] });
  }
}

/** The plant catalog is global, so existence (not ownership) is what is checked. */
async function assertCatalogIds(tx: DbTx, ids: (string | null)[]): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return;
  const found = await tx
    .select({ id: plantCatalog.id })
    .from(plantCatalog)
    .where(inArray(plantCatalog.id, wanted));
  if (found.length !== wanted.length) throw new Abort("objectInvalid");
}

async function insertObjects(
  tx: DbTx,
  gardenId: string,
  userId: string,
  items: ValidItem[],
): Promise<string[]> {
  await assertCatalogIds(
    tx,
    items.map((i) => i.catalogId),
  );
  const rows = await tx
    .insert(gardenObjects)
    .values(
      items.map((i) => ({
        gardenId,
        kind: i.kind,
        name: i.name,
        catalogId: i.catalogId,
        geometry: i.geometry,
        attributes: i.attributes,
        createdBy: userId,
      })),
    )
    .returning({ id: gardenObjects.id });
  // `returning` preserves insert order for a single multi-row INSERT.
  const ids = rows.map((r) => r.id);

  const bedRows = items.flatMap((item, i) =>
    item.kind === "bed"
      ? [
          {
            gardenId,
            name: item.name ?? "",
            objectId: ids[i],
            objectKind: "bed" as const,
            // 0x0 marks a V2 bed that is not on the V1 grid (see header).
            gridX: 0,
            gridY: 0,
            gridW: 0,
            gridH: 0,
          },
        ]
      : [],
  );
  if (bedRows.length > 0) await tx.insert(beds).values(bedRows);

  if (items.some((i) => lawnSyncNeeded(null, i))) await syncLawn(tx, gardenId);
  return ids;
}

function revalidate() {
  revalidatePath("/plan");
  revalidatePath("/");
}

export async function createObject(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");
    const parsed = newObjectSchema.safeParse(input);
    if (!parsed.success) return fail("objectInvalid");

    const result = await transact(gardenId, async (tx, frame) => {
      const item = validateItem(parsed.data, null);
      assertInsideImage(frame, item.geometry, null);
      const [id] = await insertObjects(tx, gardenId, user.id, [item]);
      return { id };
    });
    if (result.ok) revalidate();
    return result;
  });
}

/**
 * Quick mark: all-or-nothing. Any invalid item fails the whole call with
 * `objectInvalid` and `fieldErrors.items = [index]` (the position only, never
 * the submitted content).
 */
export async function createObjects(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ ids: string[] }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");
    const parsed = newObjectsSchema.safeParse(input);
    if (!parsed.success) {
      // Point at the offending item when the shape error is inside one.
      const idx = parsed.error.issues.map((i) => i.path[0]).find((p) => typeof p === "number");
      return fail("objectInvalid", idx === undefined ? undefined : { items: [String(idx)] });
    }

    const result = await transact(gardenId, async (tx, frame) => {
      const items = parsed.data.map((item, i) => validateItem(item, i));
      items.forEach((item, i) => assertInsideImage(frame, item.geometry, i));
      return { ids: await insertObjects(tx, gardenId, user.id, items) };
    });
    if (result.ok) revalidate();
    return result;
  });
}

export async function updateObject(
  gardenId: string,
  objectId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "editContent");
    const parsed = objectPatchSchema.safeParse(input);
    if (!parsed.success) return fail("objectInvalid");
    const patch = parsed.data;

    const result = await transact(gardenId, async (tx, frame) => {
      // Row lock: serialises concurrent edits of the same object.
      const [row] = await tx
        .select()
        .from(gardenObjects)
        .where(and(eq(gardenObjects.id, objectId), eq(gardenObjects.gardenId, gardenId)))
        .for("update");
      if (!row) throw new Abort("notFound");
      if (row.kind === "lawn") throw new Abort("objectInvalid");

      const kind = patch.kind ?? row.kind;
      if (!kindChangeAllowed(row.kind, kind)) throw new Abort("objectKindLocked");

      // Attributes are MERGED into the locked row's (absent key = unchanged, null =
      // removed), so two partial edits of different keys both survive. A kind that
      // takes no planting data starts from nothing: stale variety/year must not
      // fail (or ride along on) the new kind's strict schema.
      const base = kindAllowsCatalog(kind) ? (row.attributes as Record<string, unknown>) : {};
      const merged: Record<string, unknown> = { ...base };
      for (const [key, value] of Object.entries(patch.attributes ?? {})) {
        if (value === null) delete merged[key];
        else if (value !== undefined) merged[key] = value;
      }

      // The shape is validated only when this patch changes it (geometry, diameter
      // or kind), so a stored shape that predates a rule (e.g. a self-crossing
      // polygon) can still be renamed or have its attributes edited.
      const shapeChanged =
        patch.geometry !== undefined || patch.diameterM !== undefined || kind !== row.kind;
      let storedGeometry: Geometry;
      let storedAttributes: Record<string, unknown>;
      if (shapeChanged) {
        let geometry: unknown = patch.geometry === undefined ? row.geometry : patch.geometry;
        if (patch.diameterM !== undefined) {
          // Applied to the locked row so a stale form cannot move the object.
          const g = geometry as { type?: string } | null;
          if (g?.type !== "point") throw new Abort("objectInvalid", { diameter: ["invalid"] });
          geometry = { ...g, r: radiusFromDiameter(patch.diameterM) };
        }
        const checked = validateObjectInput(kind, geometry, merged);
        if (!checked.success) throw new Abort("objectInvalid");
        assertInsideImage(frame, checked.data.geometry, null);
        storedGeometry = checked.data.geometry;
        storedAttributes = checked.data.attributes as Record<string, unknown>;
      } else {
        const a = attributeSchemas[kind].safeParse(merged);
        if (!a.success) throw new Abort("objectInvalid");
        storedGeometry = row.geometry as Geometry;
        storedAttributes = a.data as Record<string, unknown>;
      }
      const year = patch.attributes?.plantedYear;
      if (typeof year === "number") {
        const bad = plantedYearError(year, plantedYearMax(todayInAppZone()));
        if (bad) throw new Abort("objectInvalid", { plantedYear: [bad] });
      }

      // Catalog link: explicit value wins; otherwise keep, but drop it when the
      // new kind cannot have one.
      let catalogId = patch.catalogId === undefined ? row.catalogId : patch.catalogId;
      if (!kindAllowsCatalog(kind)) {
        if (patch.catalogId) throw new Abort("objectInvalid");
        catalogId = null;
      }
      if (catalogId !== row.catalogId) await assertCatalogIds(tx, [catalogId]);

      const name = patch.name === undefined ? row.name : patch.name || null;
      await tx
        .update(gardenObjects)
        .set({
          kind,
          name,
          catalogId,
          geometry: storedGeometry,
          attributes: storedAttributes,
          updatedAt: new Date(),
        })
        .where(eq(gardenObjects.id, objectId));

      // Keep the bed detail row's display name in step with the object's.
      if (kind === "bed" && patch.name !== undefined) {
        await tx
          .update(beds)
          .set({ name: name ?? "" })
          .where(and(eq(beds.objectId, objectId), eq(beds.gardenId, gardenId)));
      }

      const before: ObjectShape = { kind: row.kind, geometry: row.geometry as Geometry };
      const after: ObjectShape = { kind, geometry: storedGeometry };
      if (lawnSyncNeeded(before, after)) await syncLawn(tx, gardenId);
      return { id: objectId };
    });
    if (result.ok) {
      revalidate();
      revalidatePath(`/objects/${objectId}`);
    }
    return result;
  });
}

export async function deleteObject(gardenId: string, objectId: string): Promise<ActionResult> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "editContent");

    const result = await transact(gardenId, async (tx) => {
      const [row] = await tx
        .select()
        .from(gardenObjects)
        .where(and(eq(gardenObjects.id, objectId), eq(gardenObjects.gardenId, gardenId)))
        .for("update");
      if (!row) throw new Abort("notFound");
      if (row.kind === "lawn") throw new Abort("objectInvalid");

      // Plants that disappear with the object (cascade via plant.object_id).
      const plantIds = new Set<string>(
        (await tx.select({ id: plants.id }).from(plants).where(eq(plants.objectId, objectId))).map(
          (p) => p.id,
        ),
      );

      // Orphan bed rule: a V2-created bed (0x0 grid) goes with its object; a
      // bed with a real V1 grid position stays and is unlinked by SET NULL.
      if (row.kind === "bed") {
        const [bed] = await tx
          .select({ id: beds.id, gridW: beds.gridW, gridH: beds.gridH })
          .from(beds)
          .where(and(eq(beds.objectId, objectId), eq(beds.gardenId, gardenId)));
        if (bed && bed.gridW === 0 && bed.gridH === 0) {
          const inBed = await tx
            .select({ id: plants.id })
            .from(plants)
            .where(eq(plants.bedId, bed.id));
          inBed.forEach((p) => plantIds.add(p.id));
          await tx.update(tasks).set({ bedId: null }).where(eq(tasks.bedId, bed.id));
          await detachTasksFromPlants(tx, [...plantIds]);
          await tx.delete(beds).where(eq(beds.id, bed.id));
        }
      }
      await detachTasksFromPlants(tx, [...plantIds]);

      // tasks / progress_log.object_id are SET NULL, so they survive.
      await tx.delete(gardenObjects).where(eq(gardenObjects.id, objectId));

      if (lawnSyncNeeded({ kind: row.kind, geometry: row.geometry as Geometry }, null)) {
        await syncLawn(tx, gardenId);
      }
      return undefined;
    });
    if (result.ok) {
      revalidate();
      revalidatePath("/tasks");
    }
    return result.ok ? ok() : result;
  });
}

/** task.plant_id is ON DELETE CASCADE: null it so removing a plant keeps its tasks. */
async function detachTasksFromPlants(tx: DbTx, plantIds: string[]): Promise<void> {
  if (plantIds.length === 0) return;
  await tx.update(tasks).set({ plantId: null }).where(inArray(tasks.plantId, plantIds));
}
