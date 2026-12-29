/**
 * Pure garden operations behind the demo state API. Each takes a `DemoGarden`
 * and returns a NEW garden (or a `Fail`); nothing mutates its input, so a
 * failed or half-applied operation can never leak into the stored state.
 * `today` is always a parameter (Vilnius date from the caller).
 */
import * as z from "zod";
import { isValidRule, nextDueDate } from "@/lib/recurrence";
import {
  SAFE_ID,
  gardenSnapshotSchema,
  proposedTaskSchema,
  recurrenceSchema,
  taskTypeSchema,
  type GardenSnapshot,
} from "../schema";
import {
  MAX_PLANTS,
  MAX_YEAR,
  demoDateSchema,
  MAX_TASKS,
  fail,
  proposalIdSchema,
  type DemoGarden,
  type DemoLocale,
  type DemoTask,
  type Fail,
  type FailReason,
  type Result,
} from "./model";

const id = z.string().regex(SAFE_ID);

/** Maps the first failing field of a Zod error to a stable reason code. */
function invalid(error: z.ZodError): Fail {
  const issue = error.issues[0];
  const field = issue?.path.find((p) => typeof p === "string");
  const reason: FailReason =
    field === "dueDate" || field === "recurrenceEndsAt"
      ? "invalid-date"
      : field === "recurrence"
        ? "invalid-recurrence"
        : "invalid-input";
  const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  return fail(reason, `${where}${issue?.message ?? "invalid input"}`);
}

// ---------------------------------------------------------------------------
// ids
// ---------------------------------------------------------------------------

function takeId(garden: DemoGarden, prefix: "task" | "plant"): { garden: DemoGarden; id: string } {
  const used = new Set<string>([
    ...garden.tasks.map((t) => t.id),
    ...garden.plants.map((p) => p.id),
  ]);
  let seq = garden.nextSeq;
  while (used.has(`${prefix}-${seq}`)) seq++;
  return { garden: { ...garden, nextSeq: seq + 1 }, id: `${prefix}-${seq}` };
}

// ---------------------------------------------------------------------------
// addPlant
// ---------------------------------------------------------------------------

export const addPlantInputSchema = z.strictObject({
  species: z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "species must be a kebab-case slug"),
  variety: z.string().trim().min(1).max(80).nullish(),
  plantedYear: z.number().int().min(1900).max(2200).nullish(),
  bedId: id.nullish(),
  quantity: z.number().int().min(1).max(10_000).default(1),
});

export function addPlant(
  garden: DemoGarden,
  today: string,
  input: unknown,
): Result<{ garden: DemoGarden; plantId: string }> {
  const parsed = addPlantInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  if (p.plantedYear != null && p.plantedYear > Number(today.slice(0, 4))) {
    return fail("invalid-input", "plantedYear is in the future");
  }
  if (p.bedId != null && !garden.beds.some((b) => b.id === p.bedId)) {
    return fail("unknown-bed", `bed "${p.bedId}" does not exist`);
  }
  if (garden.plants.length >= MAX_PLANTS) return fail("limit-exceeded", "too many plants");

  const { garden: next, id: plantId } = takeId(garden, "plant");
  return {
    ok: true,
    plantId,
    garden: {
      ...next,
      plants: [
        ...next.plants,
        {
          id: plantId,
          species: p.species,
          variety: p.variety ?? null,
          plantedYear: p.plantedYear ?? null,
          bedId: p.bedId ?? null,
          quantity: p.quantity,
        },
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// createTasks
// ---------------------------------------------------------------------------

export const createTaskInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  notes: z.string().max(1500).nullish(),
  type: taskTypeSchema,
  dueDate: demoDateSchema,
  plantId: id.nullish(),
  bedId: id.nullish(),
  recurrence: recurrenceSchema.nullish(),
  recurrenceEndsAt: demoDateSchema.nullish(),
  seriesId: id.nullish(),
  ruleId: z.string().min(1).max(80).nullish(),
  proposalId: proposalIdSchema.nullish(),
});
export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

export const MAX_BATCH = 200;

/**
 * Creates tasks atomically: any invalid entry rejects the whole batch.
 * A `proposalId` that already exists (or repeats in the batch) is skipped, not
 * duplicated, which is what makes `applyPlan` retry-safe.
 */
export function createTasks(
  garden: DemoGarden,
  inputs: unknown,
): Result<{ garden: DemoGarden; created: string[]; skipped: string[] }> {
  const parsed = z.array(createTaskInputSchema).min(1).max(MAX_BATCH).safeParse(inputs);
  if (!parsed.success) return invalid(parsed.error);

  const seen = new Set(garden.tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : [])));
  const skipped: string[] = [];
  const toCreate: z.output<typeof createTaskInputSchema>[] = [];
  for (const t of parsed.data) {
    if (t.proposalId != null) {
      if (seen.has(t.proposalId)) {
        skipped.push(t.proposalId);
        continue;
      }
      seen.add(t.proposalId);
    }
    toCreate.push(t);
  }
  if (garden.tasks.length + toCreate.length > MAX_TASKS) {
    return fail("limit-exceeded", `a garden holds at most ${MAX_TASKS} tasks`);
  }

  let next = garden;
  const created: string[] = [];
  const added: DemoTask[] = [];
  for (const [i, t] of toCreate.entries()) {
    if (t.recurrence != null && !isValidRule(t.recurrence)) {
      return fail("invalid-recurrence", `tasks.${i}.recurrence: not accepted by isValidRule`);
    }
    if (t.recurrenceEndsAt != null) {
      if (t.recurrence == null) {
        return fail("invalid-recurrence", `tasks.${i}.recurrenceEndsAt requires a recurrence`);
      }
      if (t.recurrenceEndsAt < t.dueDate) {
        return fail("invalid-date", `tasks.${i}.recurrenceEndsAt is before dueDate`);
      }
    }
    const plant = t.plantId == null ? null : garden.plants.find((p) => p.id === t.plantId);
    if (t.plantId != null && !plant) {
      return fail("unknown-plant", `plant "${t.plantId}" does not exist`);
    }
    if (t.bedId != null && !garden.beds.some((b) => b.id === t.bedId)) {
      return fail("unknown-bed", `bed "${t.bedId}" does not exist`);
    }
    const taken = takeId(next, "task");
    next = taken.garden;
    created.push(taken.id);
    added.push({
      id: taken.id,
      title: t.title,
      notes: t.notes ?? null,
      type: t.type,
      dueDate: t.dueDate,
      status: "open",
      completedOn: null,
      plantId: t.plantId ?? null,
      // A task on a plant sits in the plant's bed unless told otherwise.
      bedId: t.bedId ?? plant?.bedId ?? null,
      recurrence: t.recurrence ?? null,
      recurrenceEndsAt: t.recurrenceEndsAt ?? null,
      // A series needs an id from its first occurrence so "remove series" works.
      seriesId: t.seriesId ?? (t.recurrence ? taken.id : null),
      ruleId: t.ruleId ?? null,
      proposalId: t.proposalId ?? null,
    });
  }
  return { ok: true, garden: { ...next, tasks: [...next.tasks, ...added] }, created, skipped };
}

// ---------------------------------------------------------------------------
// completeTask
// ---------------------------------------------------------------------------

/**
 * Mirrors `completeTask` in `src/actions/tasks.ts`:
 * - an already-done task is a successful no-op (no second occurrence);
 * - the next occurrence is `nextDueDate(recurrence, task.dueDate, recurrenceEndsAt)`,
 *   computed from the DUE date, not the completion date;
 * - it carries title, notes, type, links, recurrence and end; `seriesId` is
 *   `task.seriesId ?? task.id`.
 * Extra guard (not in the main app): no spawn if an open occurrence of the
 * series already sits on that date.
 */
export function completeTask(
  garden: DemoGarden,
  today: string,
  taskId: unknown,
): Result<{ garden: DemoGarden; spawnedId: string | null; nextDate: string | null }> {
  const parsedId = id.safeParse(taskId);
  if (!parsedId.success) return fail("invalid-input", "taskId is not a valid id");
  const task = garden.tasks.find((t) => t.id === parsedId.data);
  if (!task) return fail("not-found", `task "${parsedId.data}" does not exist`);
  if (task.status === "done") return { ok: true, garden, spawnedId: null, nextDate: null };

  let next = garden;
  const done: DemoTask = { ...task, status: "done", completedOn: today };
  const rawNext = nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt);
  // A series cannot run past the supported calendar range: it ends instead.
  const nextDate = rawNext !== null && rawNext > `${MAX_YEAR}-12-31` ? null : rawNext;
  const seriesId = task.seriesId ?? task.id;
  const duplicate =
    nextDate !== null &&
    garden.tasks.some(
      (t) =>
        t.id !== task.id &&
        t.status === "open" &&
        (t.seriesId ?? t.id) === seriesId &&
        t.dueDate === nextDate,
    );

  let spawned: DemoTask | null = null;
  if (nextDate !== null && !duplicate) {
    if (garden.tasks.length + 1 > MAX_TASKS) {
      return fail("limit-exceeded", `a garden holds at most ${MAX_TASKS} tasks`);
    }
    const taken = takeId(next, "task");
    next = taken.garden;
    spawned = {
      id: taken.id,
      title: task.title,
      notes: task.notes,
      type: task.type,
      dueDate: nextDate,
      status: "open",
      completedOn: null,
      plantId: task.plantId,
      bedId: task.bedId,
      recurrence: task.recurrence,
      recurrenceEndsAt: task.recurrenceEndsAt,
      seriesId,
      ruleId: task.ruleId,
      proposalId: null,
    };
  }
  return {
    ok: true,
    garden: {
      ...next,
      tasks: [
        ...next.tasks.map((t) => (t.id === task.id ? done : t)),
        ...(spawned ? [spawned] : []),
      ],
    },
    spawnedId: spawned?.id ?? null,
    nextDate: spawned ? nextDate : null,
  };
}

// ---------------------------------------------------------------------------
// rescheduleTask / removeTasks
// ---------------------------------------------------------------------------

/**
 * Moves ONE occurrence. Series id, recurrence and the other occurrences are
 * untouched. Moving past `recurrenceEndsAt` is allowed: the next completion
 * then ends the series (same as `nextDueDate`).
 */
export function rescheduleTask(
  garden: DemoGarden,
  taskId: unknown,
  dueDate: unknown,
): Result<{ garden: DemoGarden }> {
  const parsedId = id.safeParse(taskId);
  if (!parsedId.success) return fail("invalid-input", "taskId is not a valid id");
  const date = demoDateSchema.safeParse(dueDate);
  if (!date.success) return fail("invalid-date", "dueDate must be a real yyyy-MM-dd date");
  const task = garden.tasks.find((t) => t.id === parsedId.data);
  if (!task) return fail("not-found", `task "${parsedId.data}" does not exist`);
  if (task.status === "done") return fail("task-done", "a completed task cannot be rescheduled");
  return {
    ok: true,
    garden: {
      ...garden,
      tasks: garden.tasks.map((t) => (t.id === task.id ? { ...t, dueDate: date.data } : t)),
    },
  };
}

export const removeTasksInputSchema = z.union([
  z.strictObject({ taskIds: z.array(id).min(1).max(MAX_BATCH) }),
  z.strictObject({ seriesId: id }),
]);

/**
 * `{taskIds}` removes exactly those occurrences (all must exist, else nothing
 * is removed); `{seriesId}` removes every occurrence of the series, open and
 * done. Removing a series that has no tasks is `not-found`.
 */
export function removeTasks(
  garden: DemoGarden,
  input: unknown,
): Result<{ garden: DemoGarden; removed: string[] }> {
  const parsed = removeTasksInputSchema.safeParse(input);
  if (!parsed.success) {
    return fail("invalid-input", "give exactly one of { taskIds: string[] } or { seriesId }");
  }
  let ids: Set<string>;
  if ("taskIds" in parsed.data) {
    ids = new Set(parsed.data.taskIds);
    const known = new Set(garden.tasks.map((t) => t.id));
    const missing = [...ids].filter((x) => !known.has(x));
    if (missing.length) return fail("not-found", `unknown task id(s): ${missing.join(", ")}`);
  } else {
    const { seriesId } = parsed.data;
    ids = new Set(garden.tasks.filter((t) => t.seriesId === seriesId).map((t) => t.id));
    if (ids.size === 0) return fail("not-found", `series "${seriesId}" has no tasks`);
  }
  return {
    ok: true,
    garden: { ...garden, tasks: garden.tasks.filter((t) => !ids.has(t.id)) },
    removed: garden.tasks.filter((t) => ids.has(t.id)).map((t) => t.id),
  };
}

// ---------------------------------------------------------------------------
// snapshot and applyPlan
// ---------------------------------------------------------------------------

/** The exact `garden` input for `buildCarePlan` (and for the plan version). */
export function toSnapshot(garden: DemoGarden): GardenSnapshot {
  return gardenSnapshotSchema.parse({
    region: garden.location.region,
    beds: garden.beds.map((b) => ({ id: b.id, name: b.name })),
    plants: garden.plants,
    tasks: garden.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      type: t.type,
      dueDate: t.dueDate,
      status: t.status,
      plantId: t.plantId,
      ruleId: t.ruleId,
    })),
  });
}

export const proposedListSchema = z.array(proposedTaskSchema).max(MAX_BATCH);

/**
 * Turns validated proposals into task inputs in `locale`. The proposal's
 * `ruleId`, `plantId` and `proposalId` are stored on the task. `bedId` and
 * `windowEnd` come from the proposal; `windowEnd` is not stored (it is
 * guidance in the notes, not a task field in the main model).
 */
export function proposalsToInputs(
  proposed: z.output<typeof proposedListSchema>,
  locale: DemoLocale,
): CreateTaskInput[] {
  return proposed.map((p) => ({
    title: p.title[locale],
    notes: p.notes[locale],
    type: p.type,
    dueDate: p.dueDate,
    plantId: p.plantId,
    bedId: p.bedId,
    recurrence: p.recurrence,
    recurrenceEndsAt: p.recurrenceEndsAt,
    ruleId: p.ruleId,
    proposalId: p.proposalId,
  }));
}
