"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import { TASK_NOTES_MAX } from "@/lib/validation";
import { importKey, parsePlanExport, type PlanExportTask } from "@/lib/care/plan-export";

const TITLE_MAX = 120;
const SOURCE_LABEL = { lt: "Šaltinis", en: "Source" } as const;

/**
 * The task title as stored. Imported tasks are not linked to a real plant, so
 * the plant's name is added to the title (when it fits) to keep "which tree?".
 */
function titleFor(t: PlanExportTask): string {
  const plant = t.plant
    ? t.plant.variety
      ? `${t.plant.name} · ${t.plant.variety}`
      : t.plant.name
    : "";
  const full = plant && !t.title.includes(t.plant!.name) ? `${t.title} (${plant})` : t.title;
  return (full.length <= TITLE_MAX ? full : t.title).trim();
}

/**
 * Notes as stored: the file's notes, plus the source when the notes do not already name it.
 * Never longer than `TASK_NOTES_MAX` (what editing accepts): the source line is shortened to
 * its title, then dropped, rather than overflowing.
 */
function notesFor(t: PlanExportTask, locale: "lt" | "en"): string | null {
  const base = t.notes?.trim() ?? "";
  const src = t.sources[0];
  const join = (...parts: string[]) => parts.filter(Boolean).join("\n\n");
  if (!src || (t.notes ?? "").includes(src.title)) return base || null;
  const label = SOURCE_LABEL[locale];
  for (const line of [`${label}: ${src.title}, ${src.url}`, `${label}: ${src.title}`]) {
    const full = join(base, line);
    if (full.length <= TASK_NOTES_MAX) return full;
  }
  return base || null;
}

/**
 * AW-55: creates the tasks of a demo-plan file in one garden, in one transaction.
 *
 * - editor+ only (`editContent`, checked FIRST: a viewer is `forbidden`, a
 *   non-member `notFound`, before the file is even looked at);
 * - `payload` is the file's text, validated by `parsePlanExport` (size, JSON,
 *   version, task cap, strict schema, dates, recurrence, checksum) - anything
 *   wrong is refused whole, nothing is partially imported;
 * - idempotent: each task carries an `import:` series id (`importKey`); a
 *   per-garden advisory lock serialises concurrent imports and a task whose key
 *   already exists in the garden counts as `alreadyAdded`.
 */
export async function importCarePlan(
  gardenId: string,
  payload: unknown,
  locale?: string,
): Promise<ActionResult<{ created: number; alreadyAdded: number }>> {
  return withAction(async () => {
    const { user } = await requireGardenAccess(gardenId, "editContent");

    const parsed = await parsePlanExport(payload);
    if (!parsed.ok) return fail(parsed.error);
    const lang = locale === "en" ? "en" : "lt";

    // Keys first (pure), de-duplicated inside the file: the first one wins.
    const keyed: { key: string; task: PlanExportTask }[] = [];
    const seen = new Set<string>();
    for (const task of parsed.plan.tasks) {
      const key = await importKey(task);
      if (seen.has(key)) continue;
      seen.add(key);
      keyed.push({ key, task });
    }
    const duplicatesInFile = parsed.plan.tasks.length - keyed.length;

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`care-import:${gardenId}`}))`);

      const existing = await tx
        .select({ seriesId: tasks.seriesId })
        .from(tasks)
        .where(
          and(
            eq(tasks.gardenId, gardenId),
            inArray(
              tasks.seriesId,
              keyed.map((k) => k.key),
            ),
          ),
        );
      const have = new Set(existing.map((r) => r.seriesId));
      const fresh = keyed.filter((k) => !have.has(k.key));

      if (fresh.length > 0) {
        await tx.insert(tasks).values(
          fresh.map(({ key, task }) => ({
            gardenId,
            objectId: null,
            bedId: null,
            plantId: null,
            title: titleFor(task),
            notes: notesFor(task, lang),
            type: task.type,
            dueDate: task.dueDate,
            recurrence: task.recurrence,
            recurrenceEndsAt: task.recurrence ? task.recurrenceEndsAt : null,
            seriesId: key,
            createdBy: user.id,
          })),
        );
      }
      return {
        created: fresh.length,
        alreadyAdded: keyed.length - fresh.length + duplicatesInFile,
      };
    });

    if (result.created > 0) {
      revalidatePath("/");
      revalidatePath("/tasks");
      revalidatePath("/plan");
    }
    return ok(result);
  });
}
