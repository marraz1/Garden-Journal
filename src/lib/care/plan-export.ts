/**
 * AW-55: the portable file that carries the demo's care plan into a real garden.
 *
 * Browser-safe on purpose (zod and `crypto.subtle` only): the static demo page
 * builds the file with `buildPlanExport`, the signed-in app previews it with
 * `parsePlanExport`, and the `importCarePlan` server action runs the very same
 * `parsePlanExport` again, so the two sides cannot drift.
 *
 * The checksum is SHA-256 over the canonical JSON of everything but the
 * checksum itself. It detects accidental damage and hand edits; it is NOT a
 * signature (anyone can recompute it), so the server never trusts a file just
 * because the checksum matches: every field is validated and bounded anyway.
 *
 * The file holds no key, no email, no id of any person or garden.
 */
import * as z from "zod";
import { recurrenceSchema, taskTypeSchema } from "./schema";

import {
  IMPORT_MAX_YEAR,
  IMPORT_MIN_YEAR,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_TASKS,
  PLAN_EXPORT_FORMAT,
  PLAN_EXPORT_VERSION,
  canonicalJson,
  planChecksum,
  sha256Hex,
} from "./plan-export-build";

export * from "./plan-export-build";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const importDate = z
  .string()
  .refine(isRealDate, "date must be a real yyyy-MM-dd date")
  .refine((d) => {
    const y = Number(d.slice(0, 4));
    return y >= IMPORT_MIN_YEAR && y <= IMPORT_MAX_YEAR;
  }, `year must be ${IMPORT_MIN_YEAR}-${IMPORT_MAX_YEAR}`);

/** A text with at least one visible character (no transform: the checksum covers the raw text). */
// U+0000 is refused by Postgres text columns and a lone surrogate cannot be encoded as UTF-8;
// either would surface as a server fault instead of "invalid file".
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => s.trim().length > 0, "must not be blank")
    .refine((s) => !s.includes("\u0000") && s.isWellFormed(), "invalid characters");

const httpUrl = z
  .string()
  .max(2048)
  .refine((u) => {
    if (/[\s\u0000-\u001f]/.test(u)) return false;
    try {
      const url = new URL(u);
      return (url.protocol === "https:" || url.protocol === "http:") && !url.username;
    } catch {
      return false;
    }
  }, "must be an http(s) URL");

export const planExportTaskSchema = z
  .strictObject({
    title: text(120),
    dueDate: importDate,
    type: taskTypeSchema,
    notes: z
      .string()
      .max(1500)
      .refine((s) => !s.includes("\u0000") && s.isWellFormed(), "invalid characters")
      .nullable(),
    /** Same shape `src/lib/recurrence.ts` accepts; checked with its `isValidRule` via the schema. */
    recurrence: recurrenceSchema.nullable(),
    recurrenceEndsAt: importDate.nullable(),
    /** The care rule the demo task came from; null for a task the visitor made. */
    ruleId: z
      .string()
      .regex(/^[a-z][a-z0-9.-]{0,79}$/, "invalid rule id")
      .nullable(),
    plant: z
      .strictObject({
        name: text(80),
        variety: text(80).nullable(),
      })
      .nullable(),
    sources: z.array(z.strictObject({ title: text(200), url: httpUrl })).max(5),
  })
  .superRefine((t, ctx) => {
    if (t.recurrence === null && t.recurrenceEndsAt !== null) {
      ctx.addIssue({ code: "custom", path: ["recurrenceEndsAt"], message: "needs a recurrence" });
    }
    if (t.recurrenceEndsAt !== null && t.recurrenceEndsAt < t.dueDate) {
      ctx.addIssue({ code: "custom", path: ["recurrenceEndsAt"], message: "before the due date" });
    }
  });
export type PlanExportTask = z.infer<typeof planExportTaskSchema>;

const CHECKSUM = /^sha256:[0-9a-f]{64}$/;

export const planExportSchema = z.strictObject({
  format: z.literal(PLAN_EXPORT_FORMAT),
  schemaVersion: z.literal(PLAN_EXPORT_VERSION),
  generatedAt: z.iso.datetime(),
  locale: z.enum(["en", "lt"]),
  tasks: z.array(planExportTaskSchema).max(MAX_IMPORT_TASKS),
  checksum: z.string().regex(CHECKSUM),
});
export type PlanExport = z.infer<typeof planExportSchema>;

// --- parse (app side) ------------------------------------------------------

export type PlanImportError =
  | "importTooLarge"
  | "importInvalid"
  | "importUnsupportedVersion"
  | "importTooManyTasks"
  | "importChecksum"
  | "importEmpty";

export type ParsedPlan = { ok: true; plan: PlanExport } | { ok: false; error: PlanImportError };

/**
 * Validates a file's text. Order matters: size (before any parsing), JSON,
 * format and version (so an old or foreign file gets its own message), task
 * count, the strict schema, and last the checksum, so a tampered file is
 * refused even when it is otherwise well-formed.
 */
export async function parsePlanExport(raw: unknown): Promise<ParsedPlan> {
  if (typeof raw !== "string") return { ok: false, error: "importInvalid" };
  // Cheap length check first; then the real byte count (non-ASCII text is longer in UTF-8).
  if (raw.length > MAX_IMPORT_BYTES || new TextEncoder().encode(raw).length > MAX_IMPORT_BYTES) {
    return { ok: false, error: "importTooLarge" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "importInvalid" };
  }
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    return { ok: false, error: "importInvalid" };
  }
  const doc = json as Record<string, unknown>;
  if (doc.format !== PLAN_EXPORT_FORMAT) return { ok: false, error: "importInvalid" };
  if (doc.schemaVersion !== PLAN_EXPORT_VERSION) {
    return { ok: false, error: "importUnsupportedVersion" };
  }
  if (Array.isArray(doc.tasks) && doc.tasks.length > MAX_IMPORT_TASKS) {
    return { ok: false, error: "importTooManyTasks" };
  }
  const parsed = planExportSchema.safeParse(doc);
  if (!parsed.success) return { ok: false, error: "importInvalid" };
  if ((await planChecksum(doc)) !== parsed.data.checksum) {
    return { ok: false, error: "importChecksum" };
  }
  if (parsed.data.tasks.length === 0) return { ok: false, error: "importEmpty" };
  return { ok: true, plan: parsed.data };
}

// --- import keys -----------------------------------------------------------

/** Tag on `task.series_id` for imported tasks (the `care:` prefix is reserved for AW-54). */
export const IMPORT_SERIES_PREFIX = "import:";

/**
 * Stable idempotency key of an imported task, stored as its `series_id`:
 *  - from a care rule:  `import:<ruleId>@<hash of plant name + variety>`. The
 *    demo's plant ids mean nothing in a real garden, so (like AW-54's
 *    `ruleId@plantId`) the pair "rule + plant" identifies it, with the plant
 *    described by name and variety. Not the due date: a later export of the
 *    same plan (dates moved) must not import twice;
 *  - made by the visitor: `import:custom@<hash of type + title + due date>`.
 * Not `care:`-compatible by design: there is no real plant id to put in it, and
 * an imported task must not make AW-54 believe a real plant is already planned.
 */
/** Hash of a plant as the import key sees it: lower-cased, trimmed name and variety. */
export async function plantHash(name: string | null, variety: string | null): Promise<string> {
  const plant = canonicalJson({
    name: name?.trim().toLowerCase() ?? null,
    variety: variety?.trim().toLowerCase() ?? null,
  });
  return (await sha256Hex(plant)).slice(0, 16);
}

/** `import:<ruleId>@<plantHash>` -> parts; null for `import:custom@...` and anything else. */
export function parseImportSeriesId(
  seriesId: string | null,
): { ruleId: string; hash: string } | null {
  const m = /^import:([a-z][a-z0-9.-]{0,79})@([0-9a-f]{16})$/.exec(seriesId ?? "");
  return m && m[1] !== "custom" ? { ruleId: m[1], hash: m[2] } : null;
}

export async function importKey(task: PlanExportTask): Promise<string> {
  if (task.ruleId) {
    const hash = await plantHash(task.plant?.name ?? null, task.plant?.variety ?? null);
    return `${IMPORT_SERIES_PREFIX}${task.ruleId}@${hash}`;
  }
  const own = canonicalJson({
    type: task.type,
    title: task.title.trim().toLowerCase(),
    dueDate: task.dueDate,
  });
  return `${IMPORT_SERIES_PREFIX}custom@${(await sha256Hex(own)).slice(0, 16)}`;
}
