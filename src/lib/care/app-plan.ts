/**
 * AW-54: glue between a signed-in garden and the care plan engine.
 *
 * Pure (no DB, no clock): the server actions in `src/actions/care-plan.ts` load
 * rows, call these helpers and write the result. That keeps the mapping, the
 * stale-plan check, the cap and the idempotency rule unit-testable.
 *
 * Rules come from the repo's JSON (bundled at build time, so production does
 * NOT need the AW-53 tables loaded). Task rows have no `rule_id` column and no
 * migration is allowed here, so a task created from a proposal is tagged through
 * `series_id = "care:<ruleId>@<plantId>"`. That is the stable per-proposal key
 * used both for idempotency and to feed `ruleId` back to the engine.
 */
import applePlan from "../../../data/care-rules/apple.json";
import blackCurrant from "../../../data/care-rules/black-currant.json";
import carrot from "../../../data/care-rules/carrot.json";
import cherry from "../../../data/care-rules/cherry.json";
import cucumber from "../../../data/care-rules/cucumber.json";
import gooseberry from "../../../data/care-rules/gooseberry.json";
import pear from "../../../data/care-rules/pear.json";
import plum from "../../../data/care-rules/plum.json";
import potato from "../../../data/care-rules/potato.json";
import raspberry from "../../../data/care-rules/raspberry.json";
import redCurrant from "../../../data/care-rules/red-currant.json";
import strawberry from "../../../data/care-rules/strawberry.json";
import tomato from "../../../data/care-rules/tomato.json";
import varietiesJson from "../../../data/varieties.json";
import type { RecurrenceRule } from "@/lib/recurrence";
import type { CarePlanFilters } from "@/lib/validation";
import { parseImportSeriesId, plantHash } from "./plan-export";
import { buildCarePlan } from "./plan";
import { CARE_SERIES_PREFIX } from "./series";
import { createVarietyResolver } from "./rules";
import {
  DEFAULT_REGION,
  SPRAYING_LABEL_NOTICE,
  careRuleSetSchema,
  normalizeVarietyName,
  varietiesFileSchema,
  type CarePlanResult,
  type CareRuleSet,
  type GardenSnapshot,
  type PlanScope,
  type ProposedTask,
  type VarietiesFile,
} from "./schema";

export type CareLocale = "lt" | "en";
export const CARE_LOCALES: readonly CareLocale[] = ["lt", "en"];

/** Upper bound of tasks one `acceptCarePlan` call may create. */
export const MAX_ACCEPT_PER_CALL = 100;
/** Upper bound of plants fed to the engine (a garden has far fewer; this bounds memory). */
export const MAX_PLANTS = 1000;

export { CARE_SERIES_PREFIX };

// --- dataset ---------------------------------------------------------------

let cached: { ruleSet: CareRuleSet; varieties: VarietiesFile } | null = null;

/** Validated once per server instance. Throws if the repo's JSON is invalid (build-time bug). */
export function getCareDataset(): { ruleSet: CareRuleSet; varieties: VarietiesFile } {
  cached ??= {
    ruleSet: careRuleSetSchema.parse([
      applePlan,
      blackCurrant,
      carrot,
      cherry,
      cucumber,
      gooseberry,
      pear,
      plum,
      potato,
      raspberry,
      redCurrant,
      strawberry,
      tomato,
    ]),
    varieties: varietiesFileSchema.parse(varietiesJson),
  };
  return cached;
}

// --- keys ------------------------------------------------------------------

/** `ruleId@plantId`: the stored series key (no year, so no migration). */
export function careKey(ruleId: string, plantId: string): string {
  return `${ruleId}@${plantId}`;
}

/**
 * `ruleId@plantId@yyyy`: the duplicate key. The year is the one of the task's due
 * date, because the same rule next year is a new task. Never stored; derived on
 * the fly from the stored series id plus the due date.
 */
export function careYearKey(ruleId: string, plantId: string, dueDate: string): string {
  return `${careKey(ruleId, plantId)}@${dueDate.slice(0, 4)}`;
}

export function careSeriesId(ruleId: string, plantId: string): string {
  return `${CARE_SERIES_PREFIX}${careKey(ruleId, plantId)}`;
}

/** Inverse of `careSeriesId`; null for any other series id. */
export function parseCareSeriesId(
  seriesId: string | null,
): { ruleId: string; plantId: string } | null {
  if (!seriesId?.startsWith(CARE_SERIES_PREFIX)) return null;
  const [ruleId, plantId, ...rest] = seriesId.slice(CARE_SERIES_PREFIX.length).split("@");
  return ruleId && plantId && rest.length === 0 ? { ruleId, plantId } : null;
}

/** `<ruleId>@<plantId>@<yyyy-MM-dd>` -> `ruleId@plantId@yyyy` (year of the due date); null when malformed. */
export function keyOfProposalId(proposalId: string): string | null {
  const parts = proposalId.split("@");
  return parts.length === 3 && parts[0] && parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[2])
    ? careYearKey(parts[0], parts[1], parts[2])
    : null;
}

// --- garden -> engine input ------------------------------------------------

export type GardenPlantRow = {
  id: string;
  bedId: string | null;
  objectId: string | null;
  /** Lithuanian catalog name (matches `catalogName` in the rule files). */
  catalogNameLt: string | null;
  catalogNameEn: string | null;
  freeformName: string | null;
  variety: string | null;
  /** yyyy-MM-dd */
  plantedDate: string | null;
};

export type GardenTaskRow = {
  id: string;
  title: string;
  type: GardenSnapshot["tasks"][number]["type"];
  dueDate: string;
  status: "open" | "done" | "skipped";
  plantId: string | null;
  seriesId: string | null;
};

/** Normalised catalog name / species name -> rule species. */
function speciesIndex(ruleSet: CareRuleSet): Map<string, string> {
  const index = new Map<string, string>();
  for (const file of ruleSet) {
    const labels = [file.catalogName, file.names.lt, file.names.en].filter(
      (l): l is string => typeof l === "string" && l.length > 0,
    );
    for (const label of labels) {
      const norm = normalizeVarietyName(label);
      if (!index.has(norm)) index.set(norm, file.species);
    }
  }
  return index;
}

export function mapGardenToSnapshot(
  input: {
    beds: { id: string; name: string }[];
    plants: GardenPlantRow[];
    tasks: GardenTaskRow[];
  },
  ruleSet: CareRuleSet,
): { snapshot: GardenSnapshot; plantObjects: Map<string, string | null> } {
  const bySpecies = speciesIndex(ruleSet);
  const plantObjects = new Map<string, string | null>();
  const plantList: GardenSnapshot["plants"] = [];

  for (const p of [...input.plants].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const label = p.catalogNameLt ?? p.freeformName;
    const species = label ? bySpecies.get(normalizeVarietyName(label)) : undefined;
    if (!species) continue; // no rules for it: not the engine's business
    const year = p.plantedDate ? Number(p.plantedDate.slice(0, 4)) : null;
    plantList.push({
      id: p.id,
      species,
      variety: p.variety?.trim() ? p.variety.trim().slice(0, 80) : null,
      plantedYear: year !== null && year >= 1900 && year <= 2200 ? year : null,
      bedId: p.bedId,
      quantity: 1,
    });
    plantObjects.set(p.id, p.objectId);
  }

  const taskList: GardenSnapshot["tasks"] = [];
  for (const t of input.tasks) {
    const parsed = parseCareSeriesId(t.seriesId);
    if (!parsed) continue; // only tasks made from proposals count for idempotency
    taskList.push({
      id: t.id,
      title: t.title,
      type: t.type,
      dueDate: t.dueDate,
      status: t.status,
      plantId: t.plantId,
      ruleId: parsed.ruleId,
    });
  }

  return {
    snapshot: {
      region: DEFAULT_REGION,
      beds: [...input.beds].sort((a, b) => (a.id < b.id ? -1 : 1)),
      plants: plantList,
      tasks: taskList.sort((a, b) => (a.id < b.id ? -1 : 1)),
    },
    plantObjects,
  };
}

/**
 * `ruleId@plantId@yyyy` of every care-made task, any status, year taken from the
 * task's due date. A task planned this year does not hide next year's proposal;
 * one already planned for next year (e.g. spawned by a yearly series) hides it.
 */
export function existingCareKeys(tasks: GardenSnapshot["tasks"]): Set<string> {
  const keys = new Set<string>();
  for (const t of tasks) {
    if (t.ruleId && t.plantId) keys.add(careYearKey(t.ruleId, t.plantId, t.dueDate));
  }
  return keys;
}

/**
 * Latest due date of the OPEN care tasks of each series (`ruleId@plantId`). Used by
 * `isCovered` for the rescheduled-forward rule.
 */
export function latestOpenDue(tasks: GardenSnapshot["tasks"]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const t of tasks) {
    if (!t.ruleId || !t.plantId || t.status !== "open") continue;
    const key = careKey(t.ruleId, t.plantId);
    const seen = latest.get(key);
    if (seen === undefined || t.dueDate > seen) latest.set(key, t.dueDate);
  }
  return latest;
}

/**
 * Whether a proposal (rule, plant, due date) is already covered by the garden. Exactly
 * two rules, nothing else (suggest and accept both call this, so they agree):
 *  1. SAME YEAR: a task of the series (open, done or skipped) is due in the year of the
 *     proposal's due date (`yearKeys`, see `existingCareKeys`). The same rule next
 *     year is a new task, so a task of another year does not count here.
 *  2. RESCHEDULED FORWARD: an OPEN task of the series is due on or after the proposal's
 *     own due date, in that year or any later one. A task moved from March 2026 to
 *     5 January 2027 therefore still hides the 2026 proposal, but not the March 2027
 *     one (5 January is before its due date). A done or skipped task never hides
 *     another year, so a task done this year does not hide next year's proposal.
 */
export function isCovered(
  ruleId: string,
  plantId: string,
  dueDate: string,
  yearKeys: ReadonlySet<string>,
  openLatest: ReadonlyMap<string, string>,
): boolean {
  if (yearKeys.has(careYearKey(ruleId, plantId, dueDate))) return true;
  const latest = openLatest.get(careKey(ruleId, plantId));
  return latest !== undefined && latest >= dueDate;
}

/**
 * AW-55: `ruleId@plantId@yyyy` keys of the garden's plants that a task imported from a demo
 * plan (`series_id = import:<ruleId>@<plantHash>`) already covers, so Suggest does not
 * propose, and Accept does not create, a second copy.
 *
 * The demo's plant ids mean nothing here, so the match is by plant description, the
 * way the importer hashed it: lower-cased name + variety. A garden plant can be named
 * in Lithuanian, English or free-form while the demo file used one language, so every
 * name the plant is known by is tried (catalog lt/en, free-form, the rule file's
 * lt/en/catalog names). The variety must be equal (both empty counts as equal).
 * Conservative on purpose: when nothing matches the proposal is still offered (a
 * duplicate the user can untick beats a silently missing task).
 */
export async function importCoveredKeys(
  importTasks: { seriesId: string | null; dueDate: string }[],
  plantRows: GardenPlantRow[],
  snapshotPlants: GardenSnapshot["plants"],
  ruleSet: CareRuleSet,
): Promise<Set<string>> {
  // plant hash -> "ruleId@yyyy" (year of the imported task's due date)
  const wanted = new Map<string, Set<string>>();
  for (const t of importTasks) {
    const parsed = parseImportSeriesId(t.seriesId);
    if (!parsed) continue;
    wanted.set(
      parsed.hash,
      (wanted.get(parsed.hash) ?? new Set()).add(`${parsed.ruleId}@${t.dueDate.slice(0, 4)}`),
    );
  }
  const covered = new Set<string>();
  if (wanted.size === 0) return covered;

  const rows = new Map(plantRows.map((p) => [p.id, p]));
  const files = new Map<string, CareRuleSet[number]>(ruleSet.map((f) => [f.species, f]));
  for (const plant of snapshotPlants) {
    const row = rows.get(plant.id);
    const file = files.get(plant.species);
    const names = new Set(
      [
        row?.catalogNameLt,
        row?.catalogNameEn,
        row?.freeformName,
        file?.catalogName,
        file?.names.lt,
        file?.names.en,
      ].filter((n): n is string => typeof n === "string" && n.trim().length > 0),
    );
    for (const name of names) {
      for (const ruleYear of wanted.get(await plantHash(name, plant.variety)) ?? []) {
        const [ruleId, year] = ruleYear.split("@");
        covered.add(`${careKey(ruleId, plant.id)}@${year}`);
      }
    }
  }
  return covered;
}

/**
 * AI-19: validated filters -> engine scope. Arrays are de-duplicated and sorted so the same
 * request always yields the same `planVersion`. `from` without `to` is closed at the end of
 * the year of `max(from, today)`: the engine would otherwise plan only the current year and
 * a next-year `from` would silently give an empty plan. No filters at all -> undefined, which
 * is exactly today's behaviour (the care plan sheet).
 */
export function scopeFromFilters(
  filters: CarePlanFilters | undefined,
  today: string,
): PlanScope | undefined {
  if (!filters) return undefined;
  const scope: PlanScope = {};
  if (filters.from !== undefined) scope.from = filters.from;
  if (filters.to !== undefined) scope.to = filters.to;
  else if (filters.from !== undefined) {
    const start = filters.from > today ? filters.from : today;
    scope.to = `${start.slice(0, 4)}-12-31`;
  }
  if (filters.plantIds) scope.plantIds = [...new Set(filters.plantIds)].sort();
  if (filters.taskTypes) scope.taskTypes = [...new Set(filters.taskTypes)].sort();
  return Object.keys(scope).length > 0 ? scope : undefined;
}

/** Runs the engine over a mapped garden. `today` is the Vilnius date from the caller. */
export function planForSnapshot(
  snapshot: GardenSnapshot,
  today: string,
  alsoCovered: ReadonlySet<string> = new Set(),
  /** Optional period / filters; default is today's behaviour (the rest of this year). */
  scope?: PlanScope,
): CarePlanResult {
  const { ruleSet, varieties } = getCareDataset();
  const plan = buildCarePlan({
    garden: snapshot,
    rules: ruleSet,
    today,
    scope,
    resolveVariety: createVarietyResolver(varieties),
  });
  const existing = new Set([...existingCareKeys(snapshot.tasks), ...alsoCovered]);
  const openLatest = latestOpenDue(snapshot.tasks);
  return {
    ...plan,
    proposed: plan.proposed.filter(
      (p) => !isCovered(p.ruleId, p.plantId, p.dueDate, existing, openLatest),
    ),
  };
}

/**
 * Group heading per plant, from the plant row (not the engine's label):
 * the plant's name in the UI language plus its variety, e.g. "Obelis · Antonovka".
 * Plants that would read the same get " (1)", " (2)" in a stable (id) order.
 */
export function plantHeadings(plants: GardenPlantRow[], locale: CareLocale): Map<string, string> {
  const upper = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
  const base = new Map<string, string>();
  for (const p of plants) {
    const name =
      (locale === "en" ? p.catalogNameEn : p.catalogNameLt) ?? p.catalogNameLt ?? p.freeformName;
    if (!name) continue;
    const variety = p.variety?.trim();
    base.set(p.id, upper(variety ? `${name} · ${variety}` : name));
  }
  const counts = new Map<string, number>();
  for (const h of base.values()) counts.set(h, (counts.get(h) ?? 0) + 1);
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const id of [...base.keys()].sort()) {
    const h = base.get(id)!;
    if ((counts.get(h) ?? 0) < 2) {
      out.set(id, h);
      continue;
    }
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    out.set(id, `${h} (${n})`);
  }
  return out;
}

// --- suggestion (what the UI sees) -----------------------------------------

export type SuggestedTask = {
  proposalId: string;
  plantId: string;
  plantLabel: string;
  type: ProposedTask["type"];
  title: string;
  dueDate: string;
  windowEnd: string;
  recurrence: RecurrenceRule | null;
  recurrenceEndsAt: string | null;
  /** Fixed label notice for spraying tasks, in the requested language; else null. */
  notice: string | null;
  source: { title: string; url: string };
};

export type CarePlanSuggestion = {
  planVersion: string;
  today: string;
  tasks: SuggestedTask[];
  /** Plants of this garden the dataset has rules for. 0 explains an empty plan. */
  matchedPlants: number;
};

export function toSuggestion(
  plan: CarePlanResult,
  locale: CareLocale,
  today: string,
  matchedPlants: number,
  headings: ReadonlyMap<string, string> = new Map(),
): CarePlanSuggestion {
  return {
    planVersion: plan.planVersion,
    today,
    matchedPlants,
    tasks: plan.proposed.map((p) => ({
      proposalId: p.proposalId,
      plantId: p.plantId,
      plantLabel: headings.get(p.plantId) ?? p.plantLabel,
      type: p.type,
      title: p.title[locale],
      dueDate: p.dueDate,
      windowEnd: p.windowEnd,
      recurrence: p.recurrence,
      recurrenceEndsAt: p.recurrenceEndsAt,
      notice: p.safety ? SPRAYING_LABEL_NOTICE[locale] : null,
      source: { title: p.source.title, url: p.source.url },
    })),
  };
}

// --- acceptance ------------------------------------------------------------

export type AcceptDecision =
  | {
      kind: "error";
      error: "selectionEmpty" | "selectionTooLarge" | "selectionInvalid" | "planStale";
    }
  | { kind: "create"; tasks: ProposedTask[]; alreadyAdded: number }
  | { kind: "nothing"; alreadyAdded: number };

/**
 * Decides what an accept call does, in order:
 *  1. shape and cap of the selection (before any plan work matters);
 *  2. proposals already covered by the garden (`isCovered`: same year, or an open task rescheduled forward) are
 *     dropped as `alreadyAdded` - this is what makes a second accept (double
 *     click, retry, two devices) a harmless no-op;
 *  3. anything left must be in the freshly recomputed plan AND the client's
 *     `planVersion` must still match, otherwise the plan is stale.
 */
export function decideAcceptance(args: {
  plan: CarePlanResult;
  planVersion: string;
  proposalIds: string[];
  existingKeys: ReadonlySet<string>;
  /** `latestOpenDue(tasks)`: the rescheduled-forward rule of `isCovered`. */
  openLatest?: ReadonlyMap<string, string>;
}): AcceptDecision {
  const ids = [...new Set(args.proposalIds)];
  if (ids.length === 0) return { kind: "error", error: "selectionEmpty" };
  if (ids.length > MAX_ACCEPT_PER_CALL) return { kind: "error", error: "selectionTooLarge" };

  if (ids.some((id) => keyOfProposalId(id) === null))
    return { kind: "error", error: "selectionInvalid" };

  const openLatest = args.openLatest ?? new Map<string, string>();
  // Shape was validated above, so every id splits into rule, plant and due date.
  const fresh = ids.filter((id) => {
    const [ruleId, plantId, dueDate] = id.split("@");
    return !isCovered(ruleId, plantId, dueDate, args.existingKeys, openLatest);
  });
  const alreadyAdded = ids.length - fresh.length;
  if (fresh.length === 0) return { kind: "nothing", alreadyAdded };

  if (args.plan.planVersion !== args.planVersion) return { kind: "error", error: "planStale" };
  const byId = new Map(args.plan.proposed.map((p) => [p.proposalId, p]));
  const picked: ProposedTask[] = [];
  for (const id of fresh) {
    const p = byId.get(id);
    if (!p) return { kind: "error", error: "planStale" };
    picked.push(p);
  }
  return { kind: "create", tasks: picked, alreadyAdded };
}

/**
 * Row for `tasks`, shaped like `createTask` writes it, so `completeTask` /
 * `nextOccurrenceValues` materialise later occurrences unchanged. `seriesId` is
 * the stable care key (also the series root for recurring ones).
 */
export function taskRowFor(
  p: ProposedTask,
  ctx: { gardenId: string; userId: string; locale: CareLocale; objectId: string | null },
) {
  return {
    gardenId: ctx.gardenId,
    objectId: ctx.objectId,
    bedId: p.bedId,
    plantId: p.plantId,
    title: p.title[ctx.locale],
    notes: p.notes[ctx.locale],
    type: p.type,
    dueDate: p.dueDate,
    recurrence: p.recurrence,
    recurrenceEndsAt: p.recurrence ? p.recurrenceEndsAt : null,
    seriesId: careSeriesId(p.ruleId, p.plantId),
    createdBy: ctx.userId,
  };
}
