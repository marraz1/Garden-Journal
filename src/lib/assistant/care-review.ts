import type { ActionResult } from "@/lib/action-result";
import type { CreatedCareTask } from "@/actions/care-plan";
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";
import type { CarePlanFilters } from "@/lib/validation";

/**
 * Reviewing and saving a care plan from the chat (AI-20, #346; R4.2, R4.4, R4.6).
 *
 * Pure: no React, no network. The conversation controller supplies the server actions, so the
 * rules here (what the model is told, how a long selection is split, what happens when the garden
 * changes in the middle of a save) can be tested with plain stubs.
 *
 * The review card is the confirmation for `apply_care_plan`. It is not a second question on top of
 * a first one: pressing its button is the one and only way the save is approved, and the ids that
 * are saved are the ones the user left ticked on the card, never anything the model sent.
 */

/** Tasks one `acceptCarePlan` call may create. Pinned equal to `MAX_ACCEPT_PER_CALL` by a test. */
export const ACCEPT_CHUNK = 100;
/** Retries of one chunk when the garden changed between two chunks of our own save. */
const CHUNK_RETRIES = 2;
/** Rows of a plan the model is told about. The user sees every row on the card. */
export const MODEL_PLAN_ROWS = 40;

/** What the review card shows. Built by the controller, drawn by `care-plan-review.tsx`. */
export interface PlanReview {
  plan: CarePlanSuggestion;
  /** The filters the plan was built with; sent back unchanged when saving. */
  filters: CarePlanFilters | undefined;
  /** False for a viewer: the list is shown without checkboxes and without a button. */
  editable: boolean;
  /** The garden changed after an earlier preview, so this plan is a rebuilt one (nothing was saved). */
  rebuilt: boolean;
  /** Ids ticked at first. Empty means "all rows". After a rebuild: the earlier ticks that still exist. */
  keep: readonly string[] | null;
  /** The plan is being checked against the garden after Add was pressed. */
  checking: boolean;
  /** An `errors.*` key when the check failed; the card stays open so the user can try again or decline. */
  error: string | null;
}

/** A read-only plan shown inside a reply (a viewer's preview, or an empty plan). */
export interface PlanView {
  plan: CarePlanSuggestion;
  /** The task types and period that were asked for, as sent. */
  filters: CarePlanFilters | undefined;
}

export type EmptyReason = "noPlants" | "filtered" | "nothingToDo";

/**
 * Why a plan has no rows. `noPlants`: no plant of the garden has care rules. `filtered`: there are
 * such plants, but the plants or task types that were asked for match nothing. `nothingToDo`: the
 * period itself has nothing due (windows passed, or the tasks are already in the list).
 */
export function emptyReason(
  plan: CarePlanSuggestion,
  filters?: CarePlanFilters,
): EmptyReason | null {
  if (plan.tasks.length > 0) return null;
  if (plan.matchedPlants === 0) return "noPlants";
  return filters?.plantIds || filters?.taskTypes ? "filtered" : "nothingToDo";
}

/** The plan as the model reads it: counts, the reason when empty, and a bounded list. */
export function modelPlanSummary(
  plan: CarePlanSuggestion,
  canSave: boolean,
  filters?: CarePlanFilters,
) {
  const reason = emptyReason(plan, filters);
  const shown = plan.tasks.slice(0, MODEL_PLAN_ROWS);
  return {
    taskCount: plan.tasks.length,
    matchedPlants: plan.matchedPlants,
    empty: reason,
    tasks: shown.map((t) => ({
      dueDate: t.dueDate,
      title: t.title,
      plant: t.plantLabel,
      type: t.type,
      sprayingNotice: t.notice !== null,
    })),
    omitted: plan.tasks.length - shown.length,
    note:
      reason !== null
        ? "The plan is empty and the app shows the user why. Do not guess another reason; say it briefly."
        : canSave
          ? "The user has NOT seen this plan yet. To show it for review, call apply_care_plan with the same arguments. Do not list the tasks yourself and do not say anything is saved."
          : "The app shows this plan to the user as a list. The user can only view this garden, so nothing can be saved. Do not list the tasks again.",
  };
}

export function chunkIds<T>(ids: readonly T[], size = ACCEPT_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/** One saved task, as the reply lists it. */
export interface SavedRow {
  taskId: string;
  proposalId: string;
  title: string;
  dueDate: string;
  plantLabel: string;
}

export interface SavedPlan {
  /** The garden's today (yyyy-MM-dd), so the list can show the year of dates outside this year. */
  today?: string;
  created: number;
  /** Selected tasks that were already in the garden's task list. */
  alreadyAdded: number;
  /** Selected tasks that could not be saved (the plan changed while saving, or a later chunk failed). */
  notSaved: number;
  rows: SavedRow[];
}

export type SaveOutcome =
  | { ok: true; saved: SavedPlan }
  /** `saved` holds whatever was saved before the failure (empty when nothing was). */
  | { ok: false; error: string; saved: SavedPlan };

export interface SaveDeps {
  suggest: (filters: CarePlanFilters | undefined) => Promise<ActionResult<CarePlanSuggestion>>;
  accept: (selection: {
    planVersion: string;
    proposalIds: string[];
    filters: CarePlanFilters | undefined;
  }) => Promise<
    ActionResult<{ created: number; alreadyAdded: number; createdTasks: CreatedCareTask[] }>
  >;
}

const emptySaved = (today?: string): SavedPlan => ({
  ...(today ? { today } : {}),
  created: 0,
  alreadyAdded: 0,
  notSaved: 0,
  rows: [],
});

/**
 * True when dates in this list should carry their year: they span more than one calendar year, or
 * the year is not the garden's current one. A bare "1 Mar" is then ambiguous.
 */
export function showsYear(dates: readonly string[], today?: string): boolean {
  const years = new Set(dates.map((d) => d.slice(0, 4)));
  if (today) years.add(today.slice(0, 4));
  return years.size > 1;
}

/** Rows a review list draws at first, and how many each "Show more" adds. The rest are still counted and saved. */
export const LIST_PAGE = 50;

/**
 * Saves the ticked proposals, at most `ACCEPT_CHUNK` per server call, losing none of them.
 *
 * The first call carries the plan version the user reviewed: if the garden changed since, the
 * server refuses (`planStale`) and NOTHING is saved. After a call that saved something the plan
 * version has changed (the saved tasks now cover their proposals), so every later chunk first asks
 * for the plan again and uses its version. A proposal that has left the plan in the meantime is
 * counted in `notSaved` and reported; it is never dropped silently. A failure part-way returns
 * what was saved so far together with the error.
 */
export async function saveSelection(
  input: { plan: CarePlanSuggestion; filters: CarePlanFilters | undefined; ids: readonly string[] },
  deps: SaveDeps,
): Promise<SaveOutcome> {
  const shown = new Map<string, SuggestedTask>(input.plan.tasks.map((t) => [t.proposalId, t]));
  const ids = [...new Set(input.ids)];
  if (ids.length === 0) return { ok: false, error: "selectionEmpty", saved: emptySaved() };
  if (ids.some((id) => !shown.has(id)))
    return { ok: false, error: "selectionInvalid", saved: emptySaved() };

  const saved = emptySaved(input.plan.today);
  const chunks = chunkIds(ids);

  for (let i = 0; i < chunks.length; i++) {
    let todo = chunks[i];
    let version = input.plan.planVersion;
    let done = false;
    for (let attempt = 0; !done; attempt++) {
      if (i > 0 || attempt > 0) {
        const fresh = await deps.suggest(input.filters);
        if (!fresh.ok) return partial(saved, ids.length, fresh.error);
        version = fresh.data.planVersion;
        const present = new Set(fresh.data.tasks.map((t) => t.proposalId));
        for (const id of todo) if (!present.has(id)) saved.notSaved++;
        todo = todo.filter((id) => present.has(id));
        if (todo.length === 0) break;
      }
      const result = await deps.accept({
        planVersion: version,
        proposalIds: todo,
        filters: input.filters,
      });
      if (result.ok) {
        saved.created += result.data.created;
        saved.alreadyAdded += result.data.alreadyAdded;
        for (const c of result.data.createdTasks) {
          const row = shown.get(c.proposalId);
          if (row) {
            saved.rows.push({
              taskId: c.taskId,
              proposalId: c.proposalId,
              title: row.title,
              dueDate: row.dueDate,
              plantLabel: row.plantLabel,
            });
          }
        }
        done = true;
      } else if (result.error === "planStale" && i > 0 && attempt < CHUNK_RETRIES) {
        // The garden changed between two of our own chunks: look again and keep going.
        continue;
      } else {
        // First chunk and stale: nothing was saved. Later chunk: report what was saved so far.
        return partial(saved, ids.length, result.error);
      }
    }
  }
  return { ok: true, saved };
}

/** The failure result, counting every selected task that is neither saved nor already there. */
function partial(saved: SavedPlan, total: number, error: string): SaveOutcome {
  const accounted = saved.created + saved.alreadyAdded + saved.notSaved;
  return { ok: false, error, saved: { ...saved, notSaved: saved.notSaved + (total - accounted) } };
}

/** What the model reads after a successful save. The app also draws the list and the link itself. */
export function modelSavedSummary(saved: SavedPlan, taskListPath: string) {
  const shown = saved.rows.slice(0, MODEL_PLAN_ROWS);
  return {
    saved: saved.created,
    alreadyInList: saved.alreadyAdded,
    notSaved: saved.notSaved,
    tasks: shown.map((r) => ({ dueDate: r.dueDate, title: r.title, plant: r.plantLabel })),
    omitted: saved.rows.length - shown.length,
    ...(saved.rows.length > 0 ? { taskListPath } : {}),
    note:
      "The tasks are saved. The app shows the list of saved tasks and a link to the task list under your reply, so do not list them again. Say in one or two short sentences how many were saved (and how many were not, if notSaved is above 0). Ask nothing that needs a yes." +
      (saved.rows.length === 0 ? " Nothing new was added, so give no link to the task list." : ""),
  };
}

/** Path of the task list for a locale (`lt` is unprefixed, `en` is prefixed). */
export function taskListPath(locale: string): string {
  return locale === "en" ? "/en/tasks" : "/tasks";
}
