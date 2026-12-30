"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, like, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { todayInAppZone } from "@/lib/dates";
import { requireGardenAccess } from "@/lib/guards";
import { IMPORT_SERIES_PREFIX } from "@/lib/care/plan-export";
import {
  CARE_LOCALES,
  CARE_SERIES_PREFIX,
  MAX_PLANTS,
  importCoveredKeys,
  decideAcceptance,
  getCareDataset,
  mapGardenToSnapshot,
  planForSnapshot,
  plantHeadings,
  existingCareKeys,
  latestOpenDue,
  taskRowFor,
  toSuggestion,
  type CareLocale,
  type CarePlanSuggestion,
} from "@/lib/care/app-plan";

/** Anything with `select`: the pool-backed `db` or a transaction. */
type Reader = Pick<typeof db, "select">;

const localeSchema = z.enum(CARE_LOCALES as [CareLocale, ...CareLocale[]]).catch("lt");

const selectionSchema = z.object({
  planVersion: z.string().min(1).max(200),
  proposalIds: z.array(z.string().min(1).max(300)).max(1000),
  locale: z.string().optional(),
});

/** Loads the garden through garden-scoped queries and runs the engine. */
async function computePlan(reader: Reader, gardenId: string, today: string) {
  const [bedRows, plantRows, taskRows] = await Promise.all([
    reader
      .select({ id: beds.id, name: beds.name })
      .from(beds)
      .where(eq(beds.gardenId, gardenId))
      .orderBy(asc(beds.id)),
    // A plant belongs to the garden through its bed or, standalone, its map object.
    reader
      .select({
        id: plants.id,
        bedId: plants.bedId,
        objectId: plants.objectId,
        catalogNameLt: plantCatalog.nameLt,
        catalogNameEn: plantCatalog.nameEn,
        freeformName: plants.freeformName,
        variety: plants.variety,
        plantedDate: plants.plantedDate,
      })
      .from(plants)
      .leftJoin(beds, eq(beds.id, plants.bedId))
      .leftJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
      .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
      .where(
        and(
          or(eq(beds.gardenId, gardenId), eq(gardenObjects.gardenId, gardenId)),
          ne(plants.status, "removed"),
        ),
      )
      .orderBy(asc(plants.id))
      .limit(MAX_PLANTS),
    // Only tasks born from a proposal matter to the engine (see app-plan.ts).
    reader
      .select({
        id: tasks.id,
        title: tasks.title,
        type: tasks.type,
        dueDate: tasks.dueDate,
        status: tasks.status,
        plantId: tasks.plantId,
        seriesId: tasks.seriesId,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.gardenId, gardenId),
          or(
            like(tasks.seriesId, `${CARE_SERIES_PREFIX}%`),
            // AW-55: tasks imported from a demo plan also cover proposals.
            like(tasks.seriesId, `${IMPORT_SERIES_PREFIX}%`),
          ),
        ),
      ),
  ]);

  const { ruleSet } = getCareDataset();
  const { snapshot, plantObjects } = mapGardenToSnapshot(
    { beds: bedRows, plants: plantRows, tasks: taskRows },
    ruleSet,
  );
  const importCovered = await importCoveredKeys(taskRows, plantRows, snapshot.plants, ruleSet);
  return {
    plan: planForSnapshot(snapshot, today, importCovered),
    snapshot,
    plantObjects,
    plantRows,
    importCovered,
  };
}

/**
 * Read-only preview of the care plan for the garden's plants. Viewers may call
 * it (they can read the garden); it writes nothing. Empty in the dormant season
 * (no rule window left in the planning year): that is `ok` with no tasks.
 */
export async function suggestCarePlan(
  gardenId: string,
  locale?: string,
): Promise<ActionResult<CarePlanSuggestion>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "view");
    const lang = localeSchema.parse(locale);
    const today = todayInAppZone();
    const { plan, snapshot, plantRows } = await computePlan(db, gardenId, today);
    const matched = new Set(snapshot.plants.map((p) => p.id));
    const headings = plantHeadings(
      plantRows.filter((p) => matched.has(p.id)),
      lang,
    );
    return ok(toSuggestion(plan, lang, today, snapshot.plants.length, headings));
  });
}

/**
 * Creates the selected proposals as tasks, in one transaction.
 *
 * - editor+ only (`editContent`, the same action `createTask` checks);
 * - the plan is recomputed server-side and the client's `planVersion` must
 *   match, so a garden that changed since the preview is refused (`planStale`);
 * - at most `MAX_ACCEPT_PER_CALL` tasks per call;
 * - idempotent: a per-garden advisory lock serialises concurrent accepts, and a
 *   proposal whose `ruleId@plantId@year` (year of its due date) already exists as a task is
 *   counted as `alreadyAdded` instead of inserted again.
 */
export async function acceptCarePlan(
  gardenId: string,
  selection: unknown,
): Promise<ActionResult<{ created: number; alreadyAdded: number }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");

    const parsed = selectionSchema.safeParse(selection);
    if (!parsed.success) return fail("selectionInvalid");
    const lang = localeSchema.parse(parsed.data.locale);
    const today = todayInAppZone();

    const result = await db.transaction(async (tx) => {
      // Serialises accepts for this garden so two concurrent calls cannot both
      // pass the existence check below.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`care-plan:${gardenId}`}))`);

      const { plan, snapshot, plantObjects, importCovered } = await computePlan(
        tx,
        gardenId,
        today,
      );
      const existingKeys = new Set([...existingCareKeys(snapshot.tasks), ...importCovered]);

      const decision = decideAcceptance({
        plan,
        planVersion: parsed.data.planVersion,
        proposalIds: parsed.data.proposalIds,
        existingKeys,
        openLatest: latestOpenDue(snapshot.tasks),
      });
      if (decision.kind === "error") return fail(decision.error);
      if (decision.kind === "nothing")
        return ok({ created: 0, alreadyAdded: decision.alreadyAdded });

      await tx.insert(tasks).values(
        decision.tasks.map((p) =>
          taskRowFor(p, {
            gardenId,
            userId: user.id,
            locale: lang,
            objectId: plantObjects.get(p.plantId) ?? null,
          }),
        ),
      );
      return ok({ created: decision.tasks.length, alreadyAdded: decision.alreadyAdded });
    });

    if (result.ok) {
      revalidatePath("/");
      revalidatePath("/tasks");
      revalidatePath("/plan");
    }
    return result;
  });
}
