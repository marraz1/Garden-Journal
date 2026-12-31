"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, ne, or } from "drizzle-orm";
import { format, isValid, parseISO } from "date-fns";
import { z } from "zod";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { objectInGarden, taskLinksInGarden } from "@/lib/object-link";
import { taskSchema } from "@/lib/validation";
import { CARE_SERIES_PREFIX } from "@/lib/care/series";
import { monthlyAnchorDay, nextDueDate, nextOccurrenceValues } from "@/lib/recurrence";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";

function revalidateTaskViews() {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/plan");
  revalidatePath("/objects/[objectId]", "page");
}

async function loadTask(taskId: string) {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  return task ?? null;
}

/** A value that is too long is not "required"; say so (errors.fieldTooLong). */
function invalidKey(error: z.ZodError): string {
  return error.issues.some((i) => i.code === "too_big" && i.origin === "string")
    ? "fieldTooLong"
    : "required";
}

/** `yyyy-MM-dd` that is also a real calendar day (the shape check alone lets 2026-02-30 through). */
function isRealIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseISO(value);
  return isValid(parsed) && format(parsed, "yyyy-MM-dd") === value;
}

export async function createTask(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");

    const parsed = taskSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        invalidKey(parsed.error),
        z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
      );
    }
    const data = parsed.data;

    // The object must live in this garden; a foreign id must not link across gardens.
    if (data.objectId && !(await objectInGarden(data.objectId, gardenId))) return fail("notFound");
    if (!(await taskLinksInGarden(gardenId, data))) return fail("notFound");

    const [created] = await db
      .insert(tasks)
      .values({
        gardenId,
        objectId: data.objectId || null,
        bedId: data.bedId || null,
        plantId: data.plantId || null,
        title: data.title,
        notes: data.notes || null,
        type: data.type,
        dueDate: data.dueDate,
        recurrence: data.recurrence ?? null,
        recurrenceEndsAt: data.recurrenceEndsAt || null,
        createdBy: user.id,
      })
      .returning({ id: tasks.id });

    // A recurring task is its own series root.
    if (data.recurrence) {
      await db.update(tasks).set({ seriesId: created.id }).where(eq(tasks.id, created.id));
    }

    revalidateTaskViews();
    return ok({ id: created.id });
  });
}

export async function updateTask(taskId: string, input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    await requireGardenAccess(task.gardenId, "editContent");

    const parsed = taskSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        invalidKey(parsed.error),
        z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
      );
    }
    const data = parsed.data;

    // `undefined` leaves the link alone; `null` unlinks; an id must be in this garden.
    if (data.objectId && !(await objectInGarden(data.objectId, task.gardenId))) {
      return fail("notFound");
    }
    if (!(await taskLinksInGarden(task.gardenId, data, task))) return fail("notFound");

    await db
      .update(tasks)
      .set({
        ...(data.objectId !== undefined ? { objectId: data.objectId } : {}),
        bedId: data.bedId || null,
        plantId: data.plantId || null,
        title: data.title,
        notes: data.notes || null,
        type: data.type,
        dueDate: data.dueDate,
        recurrence: data.recurrence ?? null,
        recurrenceEndsAt: data.recurrenceEndsAt || null,
        // A care-plan task keeps its `care:` key even as a one-off: that key is how
        // the plan knows the proposal was already accepted (see lib/care/app-plan.ts).
        seriesId: data.recurrence
          ? (task.seriesId ?? task.id)
          : task.seriesId?.startsWith(CARE_SERIES_PREFIX)
            ? task.seriesId
            : null,
      })
      .where(eq(tasks.id, taskId));

    revalidateTaskViews();
    return ok();
  });
}

/**
 * Marks an occurrence done and materialises the next one. Returns the id of the
 * spawned task so the undo toast can remove it again.
 */
export async function completeTask(
  taskId: string,
): Promise<
  ActionResult<{ spawnedId: string | null; nextDate: string | null; alreadyDone: boolean }>
> {
  return withAction(async () => {
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    const { user } = await requireGardenAccess(task.gardenId, "editContent");

    if (task.status === "done") return ok({ spawnedId: null, nextDate: null, alreadyDone: true });

    // The status flip and the next occurrence commit together, and the flip only succeeds on a
    // row that is still open: of two parallel completions exactly one gets a row back and spawns.
    const outcome = await db.transaction(async (tx) => {
      const flipped = await tx
        .update(tasks)
        .set({ status: "done", completedAt: new Date(), completedBy: user.id })
        .where(and(eq(tasks.id, taskId), eq(tasks.status, "open")))
        .returning({ id: tasks.id });
      // Lost the race (another completion got there first): report it, spawn nothing.
      if (flipped.length === 0) return { spawnedId: null, nextDate: null, alreadyDone: true };

      // Limit: there is no stored anchor, so it is the series' earliest remaining due date. If
      // that first row has been deleted the anchor becomes the earliest surviving one (e.g. a
      // series that clamped to the 28th stays on the 28th). Fixing that needs a column.
      let anchorDay: number | undefined;
      if (task.recurrence?.freq === "monthly") {
        const sid = task.seriesId ?? task.id;
        const [first] = await tx
          .select({ dueDate: tasks.dueDate })
          .from(tasks)
          .where(
            and(eq(tasks.gardenId, task.gardenId), or(eq(tasks.seriesId, sid), eq(tasks.id, sid))),
          )
          .orderBy(asc(tasks.dueDate))
          .limit(1);
        anchorDay = monthlyAnchorDay(task.dueDate, first?.dueDate);
      }

      const next = nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt, anchorDay);
      if (!next) return { spawnedId: null, nextDate: null, alreadyDone: false };
      const [spawned] = await tx
        .insert(tasks)
        .values(nextOccurrenceValues(task, next))
        .returning({ id: tasks.id });
      return { spawnedId: spawned.id, nextDate: next, alreadyDone: false };
    });

    revalidateTaskViews();
    return ok(outcome);
  });
}

/** Undo for `completeTask`: reopen the occurrence and drop the spawned one. */
export async function reopenTask(taskId: string, spawnedId?: string): Promise<ActionResult> {
  return withAction(async () => {
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    await requireGardenAccess(task.gardenId, "editContent");

    await db
      .update(tasks)
      .set({ status: "open", completedAt: null, completedBy: null })
      .where(eq(tasks.id, taskId));

    if (spawnedId) {
      await db.delete(tasks).where(
        and(
          eq(tasks.id, spawnedId),
          eq(tasks.gardenId, task.gardenId),
          eq(tasks.status, "open"),
          // Only an occurrence of this same series; never another task that happens to be open.
          eq(tasks.seriesId, task.seriesId ?? task.id),
          ne(tasks.id, taskId),
        ),
      );
    }

    revalidateTaskViews();
    return ok();
  });
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  return withAction(async () => {
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    await requireGardenAccess(task.gardenId, "editContent");

    await db.delete(tasks).where(eq(tasks.id, taskId));

    revalidateTaskViews();
    return ok();
  });
}

/**
 * Moves one open task to another day and changes nothing else (AI-16). `updateTask` takes a whole
 * task, so a date change through it could blank notes or recurrence; this writes the one column.
 * For a repeating task only this occurrence moves: the rule, the series and the other occurrences
 * stay, and the next one is still worked out from this date when it is completed.
 */
export async function rescheduleTask(
  taskId: string,
  dueDate: string,
): Promise<ActionResult<{ id: string; title: string; dueDate: string; previousDueDate: string }>> {
  return withAction(async () => {
    if (typeof taskId !== "string" || taskId.length === 0) return fail("notFound");
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    // Before the date check: a non-member must learn nothing, not even that the date was bad.
    await requireGardenAccess(task.gardenId, "editContent");

    if (!isRealIsoDate(dueDate)) return fail("invalidDate");
    if (task.status !== "open") return fail("taskNotOpen");

    // `status = open` in the write closes the race with a completion between the read and the write.
    const [moved] = await db
      .update(tasks)
      .set({ dueDate })
      .where(and(eq(tasks.id, taskId), eq(tasks.gardenId, task.gardenId), eq(tasks.status, "open")))
      .returning({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate });
    if (!moved) return fail("taskNotOpen");

    revalidateTaskViews();
    return ok({ ...moved, previousDueDate: task.dueDate });
  });
}
