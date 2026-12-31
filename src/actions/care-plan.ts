"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, like, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { beds, gardenObjects, plantCatalog, plants, tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { todayInAppZone } from "@/lib/dates";
import { requireGardenAccess } from "@/lib/guards";
import { carePlanFiltersSchema } from "@/lib/validation";
import type { PlanScope } from "@/lib/care/schema";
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
  scopeFromFilters,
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
  /** Must be the filters of the preview; the plan is recomputed with them. */
  filters: z.unknown().optional(),
});

/** `undefined` filters mean "none"; anything else must pass the schema. */
function parseFilters(raw: unknown) {
  if (raw === undefined || raw === null) return { ok: true as const, filters: undefined };
  const parsed = carePlanFiltersSchema.safeParse(raw);
  return parsed.success
    ? { ok: true as const, filters: parsed.data }
    : { ok: false as const, filters: undefined };
}

/** Loads the garden through garden-scoped queries and runs the engine. */
async function computePlan(reader: Reader, gardenId: string, today: string, scope?: PlanScope) {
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
    plan: planForSnapshot(snapshot, today, importCovered, scope),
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
 *
 * AI-19: optional `filters` ({from, to, plantIds, taskTypes}); invalid ones give
 * `planFiltersInvalid`. `from` without `to` ends at the end of that year (see
 * `scopeFromFilters`). Plant ids are only ever matched against this garden's own
 * plants, so an id of another garden behaves exactly like an unknown id: no tasks
 * and nothing in the response that tells the two apart. No filters = unchanged.
 */
export async function suggestCarePlan(
  gardenId: string,
  locale?: string,
  filters?: unknown,
): Promise<ActionResult<CarePlanSuggestion>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "view");
    const lang = localeSchema.parse(locale);
    const f = parseFilters(filters);
    if (!f.ok) return fail("planFiltersInvalid");
    const today = todayInAppZone();
    const { plan, snapshot, plantRows } = await computePlan(
      db,
      gardenId,
      today,
      scopeFromFilters(f.filters, today),
    );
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
 * - the plan is recomputed server-side WITH THE SAME `filters` as the preview and the
 *   client's `planVersion` must match (it covers the filters), so a garden that
 *   changed since the preview, or filters that differ from it, are refused
 *   (`planStale`) - unless every selected proposal already exists as a task, which
 *   is the harmless `alreadyAdded` no-op;
 * - at most `MAX_ACCEPT_PER_CALL` tasks per call;
 * - idempotent: a per-garden advisory lock serialises concurrent accepts, and a
 *   proposal whose `ruleId@plantId@year` (year of its due date) already exists as a task is
 *   counted as `alreadyAdded` instead of inserted again.
 */
export async function acceptCarePlan(
  gardenId: string,
  selection: unknown,
): Promise<ActionResult<{ created: number; alreadyAdded: number }>> {
  const result = await acceptCarePlanReport(gardenId, selection);
  if (!result.ok) return result;
  return ok({ created: result.data.created, alreadyAdded: result.data.alreadyAdded });
}

/** A task `acceptCarePlanReport` made, with the proposal it came from. */
export type CreatedCareTask = { taskId: string; proposalId: string };

/**
 * Same as `acceptCarePlan` (every rule above applies) and also says which tasks were created.
 * AI-20: the assistant lists what it saved and highlights those tasks in the task list; a count
 * alone cannot say which of the selected proposals were new and which already existed.
 * `acceptCarePlan` keeps its original, narrower result so its callers and tests are unchanged.
 */
export async function acceptCarePlanReport(
  gardenId: string,
  selection: unknown,
): Promise<
  ActionResult<{ created: number; alreadyAdded: number; createdTasks: CreatedCareTask[] }>
> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");

    const parsed = selectionSchema.safeParse(selection);
    if (!parsed.success) return fail("selectionInvalid");
    const lang = localeSchema.parse(parsed.data.locale);
    const f = parseFilters(parsed.data.filters);
    if (!f.ok) return fail("planFiltersInvalid");
    const today = todayInAppZone();
    const scope = scopeFromFilters(f.filters, today);

    const result = await db.transaction(async (tx) => {
      // Serialises accepts for this garden so two concurrent calls cannot both
      // pass the existence check below.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`care-plan:${gardenId}`}))`);

      const { plan, snapshot, plantObjects, importCovered } = await computePlan(
        tx,
        gardenId,
        today,
        scope,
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
        return ok({ created: 0, alreadyAdded: decision.alreadyAdded, createdTasks: [] });

      // Ids are made here (not by the column default) so the caller can be told which tasks are new.
      const createdTasks = decision.tasks.map((p) => ({
        taskId: crypto.randomUUID(),
        proposalId: p.proposalId,
      }));
      await tx.insert(tasks).values(
        decision.tasks.map((p, i) => ({
          ...taskRowFor(p, {
            gardenId,
            userId: user.id,
            locale: lang,
            objectId: plantObjects.get(p.plantId) ?? null,
          }),
          id: createdTasks[i].taskId,
        })),
      );
      return ok({
        created: decision.tasks.length,
        alreadyAdded: decision.alreadyAdded,
        createdTasks,
      });
    });

    if (result.ok) {
      revalidatePath("/");
      revalidatePath("/tasks");
      revalidatePath("/plan");
    }
    return result;
  });
}
