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
import { buildCarePlan } from "./plan";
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
  type ProposedTask,
  type VarietiesFile,
} from "./schema";

export type CareLocale = "lt" | "en";
export const CARE_LOCALES: readonly CareLocale[] = ["lt", "en"];

/** Upper bound of tasks one `acceptCarePlan` call may create. */
export const MAX_ACCEPT_PER_CALL = 100;
/** Upper bound of plants fed to the engine (a garden has far fewer; this bounds memory). */
export const MAX_PLANTS = 1000;

export const CARE_SERIES_PREFIX = "care:";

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

/** `ruleId@plantId`: one task series per rule and plant, per planning year. */
export function careKey(ruleId: string, plantId: string): string {
  return `${ruleId}@${plantId}`;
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

/** `<ruleId>@<plantId>@<yyyy-MM-dd>` -> `ruleId@plantId`; null when malformed. */
export function keyOfProposalId(proposalId: string): string | null {
  const parts = proposalId.split("@");
  return parts.length === 3 && parts[0] && parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[2])
    ? `${parts[0]}@${parts[1]}`
    : null;
}

// --- garden -> engine input ------------------------------------------------

export type GardenPlantRow = {
  id: string;
  bedId: string | null;
  objectId: string | null;
  /** Lithuanian catalog name (matches `catalogName` in the rule files). */
  catalogNameLt: string | null;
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
      const key = normalizeVarietyName(label);
      if (!index.has(key)) index.set(key, file.species);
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

/** Runs the engine over a mapped garden. `today` is the Vilnius date from the caller. */
export function planForSnapshot(snapshot: GardenSnapshot, today: string): CarePlanResult {
  const { ruleSet, varieties } = getCareDataset();
  return buildCarePlan({
    garden: snapshot,
    rules: ruleSet,
    today,
    resolveVariety: createVarietyResolver(varieties),
  });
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
): CarePlanSuggestion {
  return {
    planVersion: plan.planVersion,
    today,
    matchedPlants,
    tasks: plan.proposed.map((p) => ({
      proposalId: p.proposalId,
      plantId: p.plantId,
      plantLabel: p.plantLabel,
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
 *  2. proposals whose `ruleId@plantId` already exists as a task this year are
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
}): AcceptDecision {
  const ids = [...new Set(args.proposalIds)];
  if (ids.length === 0) return { kind: "error", error: "selectionEmpty" };
  if (ids.length > MAX_ACCEPT_PER_CALL) return { kind: "error", error: "selectionTooLarge" };

  const keys = ids.map(keyOfProposalId);
  if (keys.some((k) => k === null)) return { kind: "error", error: "selectionInvalid" };

  const fresh = ids.filter((_, i) => !args.existingKeys.has(keys[i]!));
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
