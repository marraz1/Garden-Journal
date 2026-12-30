/**
 * AW-55: the build half of the demo-plan export file (see `plan-export.ts` for
 * the format and the validating half). Kept free of the schema modules so the
 * static demo page can bundle it without pulling the whole care-rule schema in.
 */
import type { PlanExportTask, PlanExport } from "./plan-export";

export const PLAN_EXPORT_FORMAT = "garden-journal-care-plan";
export const PLAN_EXPORT_VERSION = 1;
/** Tasks per file; the import refuses more (and the demo never exports more). */
export const MAX_IMPORT_TASKS = 100;
/** Bytes per file, checked BEFORE parsing. 100 tasks at the field maxima fit well inside. */
export const MAX_IMPORT_BYTES = 256 * 1024;
/** Due dates must fall in these years: keeps date arithmetic and the UI sane. */
export const IMPORT_MIN_YEAR = 2000;
export const IMPORT_MAX_YEAR = 2100;

/** JSON with object keys sorted at every level: the same data always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(input: string): Promise<string> {
  return hex(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
}

/** `sha256:<hex>` over the canonical JSON of `doc` without its `checksum` field. */
export async function planChecksum(doc: Record<string, unknown>): Promise<string> {
  const { checksum: _ignored, ...rest } = doc;
  void _ignored;
  return `sha256:${await sha256Hex(canonicalJson(rest))}`;
}

/** A demo task as `getState().garden.tasks` holds it (only what the export reads). */
type DemoTaskLike = {
  title: string;
  notes: string | null;
  type: PlanExportTask["type"];
  dueDate: string;
  status: string;
  plantId: string | null;
  recurrence: PlanExportTask["recurrence"];
  recurrenceEndsAt: string | null;
  ruleId: string | null;
};
type DemoPlantLike = { id: string; species: string; variety: string | null };
type RuleFileLike = {
  species: string;
  names: { en?: string; lt?: string };
  rules: { id: string; source: { title: string; url: string } }[];
};

/**
 * Builds the export from the demo garden: its open tasks only (a done task has
 * nothing to carry over). Sources come from the care rule a task was made from.
 *
 * :param now: Injected clock for `generatedAt`; it is metadata, never a planning date.
 */
export async function buildPlanExport(input: {
  tasks: readonly DemoTaskLike[];
  plants: readonly DemoPlantLike[];
  rules: readonly RuleFileLike[];
  locale: "en" | "lt";
  now: Date;
}): Promise<PlanExport> {
  const plants = new Map(input.plants.map((p) => [p.id, p]));
  const ruleSource = new Map<string, { title: string; url: string }>();
  const names = new Map<string, string>();
  for (const file of input.rules) {
    names.set(file.species, file.names[input.locale] ?? file.names.en ?? file.species);
    for (const r of file.rules) ruleSource.set(r.id, { title: r.source.title, url: r.source.url });
  }

  const tasks: PlanExportTask[] = input.tasks
    .filter((t) => t.status === "open")
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
    .map((t) => {
      const plant = t.plantId ? plants.get(t.plantId) : undefined;
      const source = t.ruleId ? ruleSource.get(t.ruleId) : undefined;
      return {
        title: t.title,
        dueDate: t.dueDate,
        type: t.type,
        notes: t.notes,
        recurrence: t.recurrence,
        recurrenceEndsAt: t.recurrence ? t.recurrenceEndsAt : null,
        ruleId: t.ruleId,
        plant: plant
          ? {
              name: (names.get(plant.species) ?? plant.species).slice(0, 80),
              variety: plant.variety,
            }
          : null,
        sources: source ? [source] : [],
      };
    });

  const body = {
    format: PLAN_EXPORT_FORMAT,
    schemaVersion: PLAN_EXPORT_VERSION,
    generatedAt: input.now.toISOString(),
    locale: input.locale,
    tasks,
  } as const;
  return { ...body, checksum: await planChecksum(body) } as PlanExport;
}
