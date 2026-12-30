"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";
import { objectInGarden, taskLinksInGarden } from "@/lib/object-link";
import { taskSchema } from "@/lib/validation";
import { CARE_SERIES_PREFIX } from "@/lib/care/series";
import { nextDueDate, nextOccurrenceValues } from "@/lib/recurrence";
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
): Promise<ActionResult<{ spawnedId: string | null; nextDate: string | null }>> {
  return withAction(async () => {
    const task = await loadTask(taskId);
    if (!task) return fail("notFound");
    const { user } = await requireGardenAccess(task.gardenId, "editContent");

    if (task.status === "done") return ok({ spawnedId: null, nextDate: null });

    await db
      .update(tasks)
      .set({ status: "done", completedAt: new Date(), completedBy: user.id })
      .where(eq(tasks.id, taskId));

    let spawnedId: string | null = null;
    const next = nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt);

    if (next) {
      const [spawned] = await db
        .insert(tasks)
        .values(nextOccurrenceValues(task, next))
        .returning({ id: tasks.id });
      spawnedId = spawned.id;
    }

    revalidateTaskViews();
    return ok({ spawnedId, nextDate: next });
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
      await db
        .delete(tasks)
        .where(
          and(eq(tasks.id, spawnedId), eq(tasks.gardenId, task.gardenId), eq(tasks.status, "open")),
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
