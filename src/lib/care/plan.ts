/**
 * Deterministic care plan engine (spec §6.3, decisions D2/D4).
 *
 * Pure: no clock, no I/O, no randomness. `today` is an input (callers use
 * `todayInAppZone`). Same input, same output, in the same order.
 *
 * Planning model:
 * - The planning year is `year(today)`. Windows of earlier years are never
 *   considered. Without `scope.to` only the planning year is planned. An explicit
 *   `scope.to` may reach into next year, at most 12 months from `today` (a later
 *   end is limited to that and reported as a warning). Each calendar year the
 *   period touches is planned on its own: the plant's age and the duplicate
 *   check (`ruleId@plantId@year`, the year of the task) use that year.
 * - A rule window is `MM-DD..MM-DD` in the year being planned, shifted as a whole
 *   by `springOffsetDays` when `springShiftable`, then clamped to that year.
 * - Window already over (end < today) -> skipped `window-passed`.
 * - Window currently open (start <= today <= end) -> due TODAY (a gardener who
 *   asks mid-window still gets the task, with `windowEnd` showing the deadline).
 * - Window in the future -> due on the window start.
 * - Scope narrows what is proposed. Items excluded by scope are omitted (the
 *   user filtered them out), not listed as skipped.
 */
import {
  SPRAYING_LABEL_NOTICE,
  computePlanVersion,
  makeProposalId,
  planScopeSchema,
  springOffsetDaysSchema,
  dateOnlySchema,
  type Bilingual,
  type CarePlanResult,
  type CareRule,
  type CareRuleSet,
  type GardenSnapshot,
  type PlanScope,
  type ProposedTask,
  type SkipReason,
  type SkippedItem,
  type SnapshotPlant,
} from "./schema";
import { UNMAPPED, indexBySpecies, ruleAppliesToGroup, type VarietyResolver } from "./rules";

export type BuildCarePlanInput = {
  garden: GardenSnapshot;
  rules: CareRuleSet;
  /** yyyy-MM-dd in Europe/Vilnius. */
  today: string;
  scope?: PlanScope;
  /** Integer -60..60; default 0. */
  springOffsetDays?: number;
  /** Maps a cultivar to a variety group id or `"unmapped"`. Default: everything unmapped. */
  resolveVariety?: VarietyResolver;
};

const NOTES_MAX = 1500;

// --- date helpers (UTC arithmetic: independent of the host time zone) ------

const DAY_MS = 86_400_000;

function toUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  return fromUtc(toUtc(iso) + days * DAY_MS);
}
function clampToYear(iso: string, year: number): string {
  const lo = `${year}-01-01`;
  const hi = `${year}-12-31`;
  return iso < lo ? lo : iso > hi ? hi : iso;
}
/** `iso` plus whole months; a day the target month lacks falls back to its last day (29 Feb -> 28 Feb). */
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = total % 12; // 0-based
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(ty, 4)}-${pad(tm + 1, 2)}-${pad(Math.min(d, lastDay), 2)}`;
}
/** A period may end at most this many months after `today`. */
export const MAX_PLAN_MONTHS = 12;

/** The date `scope.to` is limited to, or null when it is absent or within the limit. */
function clampedPeriodEnd(today: string, scopeTo: string | undefined): string | null {
  if (scopeTo === undefined) return null;
  const horizon = addMonths(today, MAX_PLAN_MONTHS);
  return scopeTo > horizon ? horizon : null;
}

/**
 * The one definition of `planVersion`. `buildCarePlan` reports it and every caller
 * that must predict it (the demo store's stale-plan check) calls this, so the two
 * cannot drift. Defaults are normalised first so `undefined` and `{}` / `0` hash
 * alike; `clampedTo` is present only when the period was cut, so plans without
 * clamping hash as they always did.
 */
export function planVersionFor(input: {
  garden: GardenSnapshot;
  rules: CareRuleSet;
  today: string;
  scope?: PlanScope;
  springOffsetDays?: number;
}): string {
  const { today, scope } = input;
  const scopeParsed = planScopeSchema.parse(scope ?? {});
  const clampedTo = clampedPeriodEnd(today, scopeParsed.to);
  return computePlanVersion({
    today,
    scope: scope ?? {},
    ...(clampedTo === null ? {} : { clampedTo }),
    springOffsetDays: springOffsetDaysSchema.parse(input.springOffsetDays),
    garden: input.garden,
    rules: input.rules,
  });
}
const maxDate = (a: string, b: string) => (a > b ? a : b);
const minDate = (a: string, b: string) => (a < b ? a : b);

// --- helpers ---------------------------------------------------------------

function plantLabelOf(plant: SnapshotPlant): string {
  return plant.variety ?? plant.species;
}

function buildNotes(rule: CareRule): Bilingual {
  const build = (lang: "en" | "lt", withUrl: boolean) => {
    const s = rule.source;
    const label = lang === "en" ? "Source" : "Šaltinis";
    const ref = withUrl ? `${s.title}, ${s.url}, ${s.retrieved}` : `${s.title}, ${s.retrieved}`;
    const parts = [rule.reason[lang], `${label}: ${ref}`];
    if (rule.taskType === "spraying") parts.push(SPRAYING_LABEL_NOTICE[lang]);
    return parts.join("\n\n");
  };
  const fit = (lang: "en" | "lt") => {
    const full = build(lang, true);
    // The URL is the only unbounded part; it stays in `source` if notes would overflow.
    return full.length <= NOTES_MAX ? full : build(lang, false);
  };
  return { en: fit("en"), lt: fit("lt") };
}

function hasRepeatInsideWindow(rule: CareRule): boolean {
  const r = rule.recurrence;
  return r !== null && !(r.freq === "monthly" && r.interval >= 12);
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Sortable<T> = { item: T; keys: string[] };
function sortStable<T>(rows: Sortable<T>[]): T[] {
  return rows
    .sort((x, y) => {
      for (let i = 0; i < x.keys.length; i++) {
        const c = cmp(x.keys[i], y.keys[i]);
        if (c !== 0) return c;
      }
      return 0;
    })
    .map((r) => r.item);
}

// --- engine ----------------------------------------------------------------

export function buildCarePlan(input: BuildCarePlanInput): CarePlanResult {
  const { garden, rules, today, scope, resolveVariety } = input;
  const springOffsetDays = springOffsetDaysSchema.parse(input.springOffsetDays);
  dateOnlySchema.parse(today);
  const scopeParsed = planScopeSchema.parse(scope ?? {});

  const year = Number(today.slice(0, 4));
  const yearEnd = `${year}-12-31`;
  const warnings = new Set<string>();

  const from = maxDate(scopeParsed.from ?? today, today);
  // Default horizon is the end of the planning year ("plan my year"). An explicit
  // `scope.to` may run into next year, but never past today + 12 months.
  const hasPeriod = scopeParsed.from !== undefined || scopeParsed.to !== undefined;
  const clampedTo = clampedPeriodEnd(today, scopeParsed.to);
  const to =
    scopeParsed.to === undefined ? yearEnd : minDate(scopeParsed.to, clampedTo ?? scopeParsed.to);
  let excludedAfterTo = 0;
  if (clampedTo !== null) {
    warnings.add(
      `scope-clamped: a period may end at most ${MAX_PLAN_MONTHS} months from today; scope.to was limited to ${clampedTo}`,
    );
  }
  if (scopeParsed.from !== undefined && scopeParsed.from > to) {
    warnings.add(
      `scope-outside-horizon: scope.from ${scopeParsed.from} is after the end of the period (${to}); nothing can be planned`,
    );
  }
  const lastYear = Number(to.slice(0, 4));

  const speciesFilter = scopeParsed.species ? new Set<string>(scopeParsed.species) : null;
  const typeFilter = scopeParsed.taskTypes ? new Set<string>(scopeParsed.taskTypes) : null;
  const plantFilter = scopeParsed.plantIds ? new Set(scopeParsed.plantIds) : null;
  if (plantFilter) {
    const known = new Set(garden.plants.map((p) => p.id));
    for (const id of [...plantFilter].sort()) {
      if (!known.has(id)) warnings.add(`scope-unknown-plant: plantId "${id}" is not in the garden`);
    }
  }

  // Idempotency index: ruleId@plantId@year of the task's due date, any status.
  // The year is part of the key: the same rule next year is a new task.
  const planned = new Set<string>();
  for (const t of garden.tasks) {
    if (t.ruleId !== null && t.plantId !== null) {
      planned.add(`${t.ruleId}@${t.plantId}@${t.dueDate.slice(0, 4)}`);
    }
  }

  const speciesIndex = indexBySpecies(rules);
  const proposed: Sortable<ProposedTask>[] = [];
  const skipped: Sortable<SkippedItem>[] = [];

  const skip = (
    plant: SnapshotPlant,
    ruleId: string | null,
    reason: SkipReason,
    detail?: string,
  ) => {
    const item: SkippedItem = {
      plantId: plant.id,
      bedId: plant.bedId,
      plantLabel: plantLabelOf(plant),
      ruleId,
      reason,
      ...(detail === undefined ? {} : { detail }),
    };
    skipped.push({
      item,
      keys: [plant.species, item.plantLabel, plant.id, ruleId ?? "", reason],
    });
  };

  for (const plant of garden.plants) {
    if (plantFilter && !plantFilter.has(plant.id)) continue;
    if (speciesFilter && !speciesFilter.has(plant.species)) continue;

    const file = speciesIndex.get(plant.species);
    if (!file) {
      warnings.add(`unknown-species: no care rules for species "${plant.species}"`);
      skip(plant, null, "no-rule-for-species", `No care rules for species "${plant.species}"`);
      continue;
    }

    const group = resolveVariety ? resolveVariety(plant.species, plant.variety) : UNMAPPED;
    if (group === UNMAPPED && plant.variety !== null) {
      warnings.add(
        `variety-unmapped: ${plant.species} variety "${plant.variety}" is not mapped to a variety group; only rules for all varieties apply`,
      );
    }
    for (const rule of file.rules) {
      if (typeFilter && !typeFilter.has(rule.taskType)) continue;

      // Region and variety group do not depend on the year: judged (and skipped) once.
      if (!rule.appliesTo.regions.includes(garden.region)) {
        skip(
          plant,
          rule.id,
          "region-mismatch",
          `Rule is for ${rule.appliesTo.regions.join(", ")}; garden is ${garden.region}`,
        );
        continue;
      }
      if (!ruleAppliesToGroup(rule, group)) {
        skip(
          plant,
          rule.id,
          "variety-group-mismatch",
          group === UNMAPPED
            ? `Rule is for variety groups ${rule.appliesTo.varietyGroups.join(", ")}; the variety is not mapped`
            : `Rule is for variety groups ${rule.appliesTo.varietyGroups.join(", ")}; the plant is in "${group}"`,
        );
        continue;
      }

      for (let planYear = year; planYear <= lastYear; planYear++) {
        // The planning year is always judged (today's behaviour); a later year
        // only when the requested period reaches into it.
        if (
          planYear > year &&
          !(hasPeriod && from <= `${planYear}-12-31` && to >= `${planYear}-01-01`)
        ) {
          continue;
        }
        const yearStart = `${planYear}-01-01`;
        const planYearEnd = `${planYear}-12-31`;
        // The plant's age is its age in the year of the task.
        const age = plant.plantedYear === null ? null : planYear - plant.plantedYear;

        const limit = rule.appliesTo.ageYears;
        if (limit) {
          if (age === null) {
            skip(plant, rule.id, "age-unknown", "Rule has an age limit and plantedYear is unknown");
            continue;
          }
          if (
            (limit.min !== undefined && age < limit.min) ||
            (limit.max !== undefined && age > limit.max)
          ) {
            skip(
              plant,
              rule.id,
              "age-out-of-range",
              `Plant age is ${age} years${planYear === year ? "" : ` in ${planYear}`}; rule needs ${limit.min ?? 0}-${limit.max ?? "any"}`,
            );
            continue;
          }
        }
        if (planned.has(`${rule.id}@${plant.id}@${planYear}`)) {
          skip(
            plant,
            rule.id,
            "already-planned",
            `A task for this rule already exists in ${planYear}`,
          );
          continue;
        }

        // Window in the year being planned, shifted as a whole, clamped to the year.
        const shift = rule.springShiftable ? springOffsetDays : 0;
        const rawStart = addDays(`${planYear}-${rule.window.from}`, shift);
        const rawEnd = addDays(`${planYear}-${rule.window.to}`, shift);
        // A window shifted entirely out of the year is not fabricated into a
        // one-day window. Partial overlap clamps only the side that spills over.
        if (rawStart > planYearEnd || rawEnd < yearStart) {
          warnings.add(
            `shift-out-of-year: rule "${rule.id}" moves entirely outside ${planYear} with springOffsetDays ${springOffsetDays}`,
          );
          skip(
            plant,
            rule.id,
            "shift-out-of-year",
            `Shifted window ${rawStart}..${rawEnd} is outside ${planYear}`,
          );
          continue;
        }
        const start = clampToYear(rawStart, planYear);
        const end = clampToYear(rawEnd, planYear);

        if (end < today) {
          skip(plant, rule.id, "window-passed", `Window ended ${end}`);
          continue;
        }
        const dueDate = maxDate(maxDate(start, today), from);
        if (dueDate > end) continue; // scope.from is past the window: out of scope
        if (dueDate > to) {
          excludedAfterTo++;
          continue;
        }

        const task: ProposedTask = {
          proposalId: makeProposalId(rule.id, plant.id, dueDate),
          ruleId: rule.id,
          plantId: plant.id,
          bedId: plant.bedId,
          plantLabel: plantLabelOf(plant),
          type: rule.taskType,
          title: { ...rule.title },
          notes: buildNotes(rule),
          dueDate,
          windowEnd: end,
          recurrence: rule.recurrence ? structuredClone(rule.recurrence) : null,
          recurrenceEndsAt: hasRepeatInsideWindow(rule) ? end : null,
          safety: rule.safety,
          source: { ...rule.source },
        };
        proposed.push({
          item: task,
          keys: [dueDate, plant.species, task.plantLabel, rule.id, plant.id],
        });
      }
    }
  }

  if (scopeParsed.to !== undefined && excludedAfterTo > 0) {
    warnings.add(`scope-excluded: ${excludedAfterTo} task(s) after ${to}`);
  }

  return {
    // Defaults are normalised first so `undefined` and `{}` / `0` hash alike.
    planVersion: planVersionFor({ garden, rules, today, scope, springOffsetDays }),
    proposed: sortStable(proposed),
    skipped: sortStable(skipped),
    warnings: [...warnings].sort(cmp),
  };
}
