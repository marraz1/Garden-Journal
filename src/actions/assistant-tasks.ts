"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import { TASK_TYPES } from "@/lib/task-types";
import { TASK_NOTES_MAX } from "@/lib/validation";
import { completeTask, createTask, reopenTask } from "@/actions/tasks";

/**
 * Task tools of the in-app assistant (AI-15, #341): create one task, mark one done, and undo that.
 *
 * They wrap the existing task actions (same validation, same recurrence, same revalidation) and add
 * what the chat path needs: the garden comes from the app and never from the model, so a task id of
 * another garden is "not found" even when the user is a member of both, and the model's arguments
 * are checked strictly (an unknown key or a date that is not a real calendar day is refused).
 * Every path runs `requireGardenAccess(gardenId, "editContent")` before it reads or writes.
 */

const id = z.string().trim().min(1).max(64);
const optionalId = id.nullish().transform((v) => v ?? null);

/** `yyyy-MM-dd` that is a real calendar day (`2026-02-31` is not). */
const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  });

const createInput = z.strictObject({
  title: z.string().trim().min(1).max(120),
  dueDate: realDate,
  type: z.enum(TASK_TYPES).default("other"),
  notes: z.string().trim().max(TASK_NOTES_MAX).optional(),
  bedId: optionalId,
  plantId: optionalId,
  objectId: optionalId,
});

export interface AssistantCreatedTask {
  id: string;
  title: string;
  dueDate: string;
  type: string;
}

function revalidateTaskViews() {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/plan");
  revalidatePath("/objects/[objectId]", "page");
}

/**
 * Creates one non-repeating task. A missing or impossible date is `invalidDate` (the model is told to
 * ask the user, never to guess). A bed, plant or object that is not in this garden is `notFound`
 * and nothing is stored (checked inside `createTask`).
 */
export async function createTaskForAssistant(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<AssistantCreatedTask>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "editContent");

    const parsed = createInput.safeParse(input);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((i) => i.path[0]);
      if (paths.includes("dueDate")) return fail("invalidDate");
      const tooLong = parsed.error.issues.some((i) => i.code === "too_big");
      return fail(tooLong ? "fieldTooLong" : "required");
    }
    const data = parsed.data;

    const created = await createTask(gardenId, {
      title: data.title,
      dueDate: data.dueDate,
      type: data.type,
      notes: data.notes,
      bedId: data.bedId,
      plantId: data.plantId,
      objectId: data.objectId,
    });
    if (!created.ok) return created;
    return ok({ id: created.data.id, title: data.title, dueDate: data.dueDate, type: data.type });
  });
}

export interface AssistantCompletedTask {
  taskId: string;
  title: string;
  dueDate: string;
  /** True when the task was already done: nothing was changed and no next occurrence was made. */
  alreadyDone: boolean;
  /** The occurrence that was created for a repeating task; null otherwise. */
  next: { id: string; dueDate: string } | null;
}

async function taskInGarden(gardenId: string, taskId: string) {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.gardenId, gardenId)))
    .limit(1);
  return task ?? null;
}

/** Marks one task of the active garden done; a repeating task gets its next occurrence. */
export async function completeTaskForAssistant(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<AssistantCompletedTask>> {
  return withAction<AssistantCompletedTask>(async () => {
    await requireGardenAccess(gardenId, "editContent");

    const parsed = z.strictObject({ taskId: id }).safeParse(input);
    if (!parsed.success) return fail("required");

    const task = await taskInGarden(gardenId, parsed.data.taskId);
    if (!task) return fail("notFound");
    const summary = { taskId: task.id, title: task.title, dueDate: task.dueDate };
    if (task.status === "done") return ok({ ...summary, alreadyDone: true, next: null });

    const done = await completeTask(task.id);
    if (!done.ok) return done;
    const { spawnedId, nextDate, alreadyDone } = done.data;
    // Lost a race with another completion: the task is done, but not by this call.
    if (alreadyDone) return ok({ ...summary, alreadyDone: true, next: null });
    return ok({
      ...summary,
      alreadyDone: false,
      next: spawnedId && nextDate ? { id: spawnedId, dueDate: nextDate } : null,
    });
  });
}

/**
 * Undo of `completeTaskForAssistant`, from the Undo button (not a model tool): reopens the task and
 * removes the occurrence that completing it created. The occurrence must still be an untouched open
 * task of the same series; if the user already finished it, undo is refused rather than leaving two
 * open copies.
 */
export async function undoCompleteTaskForAssistant(
  gardenId: string,
  taskId: string,
  nextId: string | null,
): Promise<ActionResult<{ removedNext: boolean }>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "editContent");

    const task = await taskInGarden(gardenId, taskId);
    if (!task) return fail("notFound");
    // Already open (undone twice, or reopened by hand): nothing to do, and nothing to delete.
    if (task.status !== "done") return ok({ removedNext: false });

    let removeNext = false;
    if (nextId) {
      const next = await taskInGarden(gardenId, nextId);
      if (next) {
        const sameSeries = next.id !== task.id && next.seriesId === (task.seriesId ?? task.id);
        if (!sameSeries || next.status !== "open") return fail("undoUnavailable");
        removeNext = true;
      } else if (task.recurrence) {
        // The occurrence completing created is gone or not ours to find: reopening alone would
        // leave two open copies of a repeating task, so nothing is changed.
        return fail("undoUnavailable");
      }
    }

    const reopened = await reopenTask(task.id, removeNext ? (nextId ?? undefined) : undefined);
    if (!reopened.ok) return reopened;
    revalidateTaskViews();
    return ok({ removedNext: removeNext });
  });
}
