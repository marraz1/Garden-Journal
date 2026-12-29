/**
 * The page operations behind the agent's site actions (spec §6.4, AW-21..23).
 *
 * `createGardenPage` is the one object the page's buttons AND the agent's
 * actions call (`App.page` in the static site), so both follow the same rules.
 * It composes the demo state module, the rule set and the plan engine.
 *
 * Contract (skill rule "refuse by returning, not by throwing"):
 * - no method throws; a refusal is `{ok:false, reason, field?, detail?}` and
 *   changes nothing;
 * - every result is plain JSON of at most `MAX_RESULT_CHARS` characters
 *   (the runtime's limit is 64 KB);
 * - reads never change the garden.
 *
 * Browser-safe on purpose (no `node:*`, no `next/*`); hand-written argument
 * checks keep it free of extra dependencies.
 */
import { createVarietyResolver, type VarietyResolver } from "./rules";
import {
  CARE_SPECIES,
  CARE_TASK_TYPES,
  SPRAYING_LABEL_NOTICE,
  planScopeSchema,
  planVersionSchema,
  type CareRule,
  type CareRuleSet,
  type PlanScope,
  type ProposedTask,
  type VarietiesFile,
} from "./schema";
import type { DemoState, PlanContext } from "./demo/store";
import { MAX_BATCH } from "./demo/lifecycle";
import type { DemoLocale, DemoTask, FailReason } from "./demo/model";

/** Runtime limit is 65536 chars; stay clear of it. */
export const MAX_RESULT_CHARS = 60_000;
/** Plans remembered for `apply_care_plan`; the oldest is dropped first. */
export const MAX_REMEMBERED_PLANS = 16;
const DONE_TASKS_SHOWN = 20;

export type PageReason = FailReason | "unknown-species" | "unknown-plan" | "unknown-proposal";

export type PageFail = {
  ok: false;
  reason: PageReason;
  field?: string;
  detail?: string;
  /** Only on the plan table's over-the-limit refusal: tasks in the plan and the batch limit. */
  planSize?: number;
  limit?: number;
};
export type PageResult = ({ ok: true } & Record<string, unknown>) | PageFail;

const refuse = (reason: PageReason, field?: string, detail?: string): PageFail => ({
  ok: false,
  reason,
  ...(field === undefined ? {} : { field }),
  ...(detail === undefined ? {} : { detail }),
});

const FIELD_BY_REASON: Partial<Record<PageReason, string>> = {
  "invalid-date": "date",
  "unknown-bed": "bedId",
  "unknown-plant": "plantIds",
  "not-found": "taskId",
  "task-done": "taskId",
};

/** Converts a state-module failure into the page's refusal shape. */
function fromState(f: { reason: PageReason; detail?: string }, field?: string): PageFail {
  return refuse(f.reason, field ?? FIELD_BY_REASON[f.reason], f.detail);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isFail = (v: unknown): v is PageFail => isObject(v) && v.ok === false;

/** Strict argument object: every key must be in `allowed` (the schema rejects extras too). */
function argsOf(raw: unknown, allowed: readonly string[]): Record<string, unknown> | PageFail {
  const args = raw === undefined || raw === null ? {} : raw;
  if (!isObject(args)) return refuse("invalid-input", undefined, "arguments must be an object");
  const extra = Object.keys(args).find((k) => !allowed.includes(k));
  return extra === undefined ? args : refuse("invalid-input", extra, `unknown argument "${extra}"`);
}

function stringArg(
  args: Record<string, unknown>,
  key: string,
  required: boolean,
): string | undefined | PageFail {
  const v = args[key];
  if (v === undefined || v === null) {
    return required ? refuse("invalid-input", key, `${key} is required`) : undefined;
  }
  return typeof v === "string" && v.length > 0 && v.length <= 200
    ? v
    : refuse("invalid-input", key, `${key} must be a non-empty string`);
}

function stringList(
  args: Record<string, unknown>,
  key: string,
  allowed?: readonly string[],
): string[] | undefined | PageFail {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (
    !Array.isArray(v) ||
    v.length === 0 ||
    v.length > 500 ||
    !v.every((x) => typeof x === "string")
  ) {
    return refuse("invalid-input", key, `${key} must be a non-empty list of strings`);
  }
  if (allowed) {
    const bad = v.find((x) => !allowed.includes(x));
    if (bad !== undefined) return refuse("invalid-input", key, `${key}: "${bad}" is not allowed`);
  }
  return v as string[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
function weekdayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Drops items from the end until `build(items)` serialises under the cap. */
function fitToCap<T>(items: T[], build: (kept: T[]) => object): { kept: T[]; omitted: number } {
  let kept = items;
  while (kept.length > 0 && JSON.stringify(build(kept)).length > MAX_RESULT_CHARS) {
    kept = kept.slice(0, Math.floor(kept.length * 0.8));
  }
  return { kept, omitted: items.length - kept.length };
}

export type GardenPageOptions = {
  state: DemoState;
  /** Parsed with `careRuleSetSchema` (defaults applied), not raw JSON. */
  rules: CareRuleSet;
  /** Parsed with `varietiesFileSchema`. */
  varieties: VarietiesFile;
};

type RememberedPlan = { ctx: PlanContext; proposed: ProposedTask[] };

export function createGardenPage(options: GardenPageOptions) {
  const { state, rules } = options;
  const resolveVariety: VarietyResolver = createVarietyResolver(options.varieties);
  const plans = new Map<string, RememberedPlan>();
  /** The plan the page's preview table shows: the newest successful preview. */
  let latestVersion: string | null = null;
  const previewListeners = new Set<() => void>();

  const varietyGroups = [
    ...new Set(rules.flatMap((f) => f.rules.flatMap((r) => r.appliesTo.varietyGroups))),
  ]
    .filter((g) => g !== "*")
    .sort();
  const locale = (): DemoLocale => state.getState().garden.locale;

  /** Runs `fn`; anything unexpected becomes an `internal` refusal, never a throw. */
  const guarded = (fn: () => PageResult): PageResult => {
    try {
      return fn();
    } catch (error) {
      return refuse("internal", undefined, error instanceof Error ? error.message : "unexpected");
    }
  };

  const rememberPlan = (version: string, plan: RememberedPlan) => {
    plans.delete(version);
    plans.set(version, plan);
    while (plans.size > MAX_REMEMBERED_PLANS) {
      const oldest = plans.keys().next().value;
      if (oldest === undefined) break;
      plans.delete(oldest);
    }
  };

  const taskView = (t: DemoTask) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    dueDate: t.dueDate,
    status: t.status,
    completedOn: t.completedOn,
    plantId: t.plantId,
    bedId: t.bedId,
    recurrence: t.recurrence,
    ruleId: t.ruleId,
  });

  const ruleView = (species: string, rule: CareRule, lang: DemoLocale) => ({
    id: rule.id,
    species,
    taskType: rule.taskType,
    varietyGroups: rule.appliesTo.varietyGroups,
    ageYears: rule.appliesTo.ageYears ?? null,
    window: rule.window,
    recurrence: rule.recurrence,
    title: rule.title[lang],
    reason: rule.reason[lang],
    source: { title: rule.source.title, url: rule.source.url, retrieved: rule.source.retrieved },
    safetyNotice: rule.taskType === "spraying" ? SPRAYING_LABEL_NOTICE[lang] : null,
  });

  const reasonByRuleId = new Map(
    rules.flatMap((f) => f.rules.map((r) => [r.id, r.reason] as const)),
  );

  const proposalView = (p: ProposedTask, lang: DemoLocale) => ({
    proposalId: p.proposalId,
    ruleId: p.ruleId,
    plantId: p.plantId,
    plantLabel: p.plantLabel,
    bedId: p.bedId,
    type: p.type,
    title: p.title[lang],
    dueDate: p.dueDate,
    windowEnd: p.windowEnd,
    recurrence: p.recurrence,
    recurrenceEndsAt: p.recurrenceEndsAt,
    source: p.source.title,
    safetyNotice: p.safety === null ? null : SPRAYING_LABEL_NOTICE[lang],
  });

  /** Resolves `planVersion` + `selectedProposalIds` against the remembered preview; read-only. */
  function resolveSelection(raw: unknown) {
    const args = argsOf(raw, ["planVersion", "selectedProposalIds"]);
    if (isFail(args)) return args;
    const version = planVersionSchema.safeParse(args.planVersion);
    if (!version.success) return refuse("invalid-input", "planVersion", "planVersion is malformed");
    const plan = plans.get(version.data);
    if (!plan) {
      return refuse(
        "unknown-plan",
        "planVersion",
        "no preview with this planVersion; call preview_care_plan again",
      );
    }
    const ids = stringList(args, "selectedProposalIds");
    if (isFail(ids)) return ids;
    let chosen = plan.proposed;
    if (ids !== undefined) {
      const known = new Map(plan.proposed.map((p) => [p.proposalId, p]));
      const missing = ids.find((id) => !known.has(id));
      if (missing !== undefined) {
        return refuse(
          "unknown-proposal",
          "selectedProposalIds",
          `"${missing}" is not in this plan`,
        );
      }
      chosen = [...new Set(ids)].map((id) => known.get(id)!);
    }
    if (chosen.length > MAX_BATCH) {
      return refuse(
        "limit-exceeded",
        "selectedProposalIds",
        `a plan applies at most ${MAX_BATCH} tasks at once; pass selectedProposalIds or narrow the preview scope`,
      );
    }
    return { version: version.data, plan, chosen };
  }

  /** Selection plus the staleness check; the single read-only pre-check. */
  function review(raw: unknown) {
    const sel = resolveSelection(raw);
    if (isFail(sel)) return sel;
    const existing = new Set(
      state.getState().garden.tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : [])),
    );
    const pending = sel.chosen.filter((p) => !existing.has(p.proposalId));
    if (pending.length > 0) {
      const current = state.currentPlanVersion(sel.plan.ctx);
      if (!current.ok) return fromState(current);
      if (current.planVersion !== sel.version) {
        return refuse(
          "stale-plan",
          "planVersion",
          "the garden changed since this plan was built; call preview_care_plan again",
        );
      }
    }
    return { ...sel, pending };
  }

  /** What the confirmation dialog lists and the plan table shows: one function, one truth. */
  function reviewForDialog(raw: unknown): PageResult {
    return guarded(() => {
      const r = review(raw);
      if (isFail(r)) return r;
      const lang = locale();
      return {
        ok: true,
        count: r.pending.length,
        alreadyApplied: r.chosen.length - r.pending.length,
        // The reason is only here (not in previews) so the dialog can show why each task is added.
        tasks: r.pending.map((p) => ({
          ...proposalView(p, lang),
          reason: reasonByRuleId.get(p.ruleId)?.[lang] ?? "",
          sourceUrl: p.source.url,
        })),
      };
    });
  }

  return {
    /** Facts the action schemas are built from (enums from real data). */
    schemaFacts() {
      return {
        species: [...CARE_SPECIES],
        taskTypes: [...CARE_TASK_TYPES],
        varietyGroups,
        bedIds: state.getState().garden.beds.map((b) => b.id),
      };
    },

    getGardenState(): PageResult {
      return guarded(() => {
        const view = state.getState();
        const g = view.garden;
        const year = Number(view.today.slice(0, 4));
        const base = {
          ok: true as const,
          today: view.today,
          todayWeekday: weekdayOf(view.today),
          locale: g.locale,
          location: g.location,
          taskTypes: [...CARE_TASK_TYPES],
          beds: g.beds.map(({ id, name, sun, soil }) => ({ id, name, sun, soil })),
          plants: g.plants.map((p) => ({
            id: p.id,
            species: p.species,
            variety: p.variety,
            varietyGroup: resolveVariety(p.species, p.variety),
            plantedYear: p.plantedYear,
            ageYears: p.plantedYear === null ? null : Math.max(0, year - p.plantedYear),
            bedId: p.bedId,
            quantity: p.quantity,
          })),
          taskCounts: {
            open: g.tasks.filter((t) => t.status === "open").length,
            done: g.tasks.filter((t) => t.status === "done").length,
          },
        };
        const open = g.tasks
          .filter((t) => t.status === "open")
          .sort((a, b) => (a.dueDate + a.id < b.dueDate + b.id ? -1 : 1));
        const done = g.tasks
          .filter((t) => t.status === "done")
          .sort((a, b) => ((b.completedOn ?? "") < (a.completedOn ?? "") ? -1 : 1))
          .slice(0, DONE_TASKS_SHOWN);
        const { kept, omitted } = fitToCap([...open, ...done], (items) => ({
          ...base,
          tasks: items.map(taskView),
          tasksOmitted: 0,
        }));
        return { ...base, tasks: kept.map(taskView), tasksOmitted: omitted };
      });
    },

    listCareRules(raw: unknown): PageResult {
      return guarded(() => {
        const args = argsOf(raw, ["species", "varietyGroup", "taskType", "month"]);
        if (isFail(args)) return args;
        const species = stringArg(args, "species", false);
        if (isFail(species)) return species;
        if (species !== undefined && !(CARE_SPECIES as readonly string[]).includes(species)) {
          return refuse("unknown-species", "species", `"${species}" is not a supported species`);
        }
        const group = stringArg(args, "varietyGroup", false);
        if (isFail(group)) return group;
        const taskType = stringArg(args, "taskType", false);
        if (isFail(taskType)) return taskType;
        if (taskType !== undefined && !(CARE_TASK_TYPES as readonly string[]).includes(taskType)) {
          return refuse("invalid-input", "taskType", `"${taskType}" is not a task type`);
        }
        const month = args.month;
        if (month !== undefined && month !== null) {
          if (typeof month !== "number" || !Number.isInteger(month) || month < 1 || month > 12) {
            return refuse("invalid-input", "month", "month must be an integer 1-12");
          }
        }
        const lang = locale();
        const matches = rules
          .filter((f) => species === undefined || f.species === species)
          .flatMap((f) => f.rules.map((r) => ({ species: f.species, rule: r })))
          .filter(({ rule }) => {
            if (taskType !== undefined && rule.taskType !== taskType) return false;
            if (group !== undefined) {
              const g = rule.appliesTo.varietyGroups;
              if (!g.includes("*") && !g.includes(group)) return false;
            }
            if (typeof month === "number") {
              const from = Number(rule.window.from.slice(0, 2));
              const to = Number(rule.window.to.slice(0, 2));
              if (month < from || month > to) return false;
            }
            return true;
          })
          .map(({ species: s, rule }) => ruleView(s, rule, lang));
        if (matches.length === 0) {
          return {
            ok: true,
            rules: [],
            note: "No care rule matches these filters. Do not invent one; tell the visitor none exists.",
          };
        }
        const { kept, omitted } = fitToCap(matches, (items) => ({
          ok: true,
          rules: items,
          omitted: 0,
        }));
        return {
          ok: true,
          rules: kept,
          ...(omitted > 0
            ? {
                omitted,
                note: "Too many rules to list; narrow the filters (species, taskType, month).",
              }
            : {}),
        };
      });
    },

    previewCarePlan(raw: unknown): PageResult {
      return guarded(() => {
        const args = argsOf(raw, ["plantIds", "species", "taskTypes", "from", "to"]);
        if (isFail(args)) return args;
        const plantIds = stringList(args, "plantIds");
        if (isFail(plantIds)) return plantIds;
        const species = stringList(args, "species", CARE_SPECIES);
        if (isFail(species)) return species;
        const taskTypes = stringList(args, "taskTypes", CARE_TASK_TYPES);
        if (isFail(taskTypes)) return taskTypes;
        const from = stringArg(args, "from", false);
        if (isFail(from)) return from;
        const to = stringArg(args, "to", false);
        if (isFail(to)) return to;
        if (plantIds) {
          const known = new Set(state.getState().garden.plants.map((p) => p.id));
          const unknown = plantIds.find((id) => !known.has(id));
          if (unknown !== undefined) {
            return refuse("unknown-plant", "plantIds", `plant "${unknown}" does not exist`);
          }
        }
        const scopeInput: Record<string, unknown> = {};
        if (plantIds) scopeInput.plantIds = plantIds;
        if (species) scopeInput.species = species;
        if (taskTypes) scopeInput.taskTypes = taskTypes;
        if (from) scopeInput.from = from;
        if (to) scopeInput.to = to;
        const parsed = planScopeSchema.safeParse(scopeInput);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const key = issue?.path[0];
          const field = typeof key === "string" ? key : undefined;
          return refuse(
            field === "from" || field === "to" || field === undefined
              ? "invalid-date"
              : "invalid-input",
            field,
            issue?.message,
          );
        }
        const scope: PlanScope = parsed.data;
        const ctx: PlanContext = { rules, scope };
        const out = state.plan({ ...ctx, resolveVariety });
        if (!out.ok) return fromState(out);
        const { plan } = out;
        rememberPlan(plan.planVersion, { ctx, proposed: plan.proposed });
        latestVersion = plan.planVersion;
        const lang = locale();
        const head = { ok: true as const, planVersion: plan.planVersion, scope };
        const skippedByReason: Record<string, number> = {};
        for (const k of plan.skipped)
          skippedByReason[k.reason] = (skippedByReason[k.reason] ?? 0) + 1;
        const warnings = plan.warnings.slice(0, 30).map((w) => w.slice(0, 300));
        const allViews = plan.proposed.map((p) => proposalView(p, lang));
        // Trim whichever list is bigger until the whole result fits, whatever the garden size.
        let nP = allViews.length;
        let nS = plan.skipped.length;
        const build = () => ({
          ...head,
          proposedCount: plan.proposed.length,
          proposed: allViews.slice(0, nP),
          skippedCount: plan.skipped.length,
          skippedByReason,
          skipped: plan.skipped.slice(0, nS),
          warnings,
          ...(nP < allViews.length || nS < plan.skipped.length
            ? {
                proposedOmitted: allViews.length - nP,
                skippedOmitted: plan.skipped.length - nS,
                note: "Lists are shortened to the earliest items; apply_care_plan still applies the whole plan unless selectedProposalIds is given.",
              }
            : {}),
        });
        while (JSON.stringify(build()).length > MAX_RESULT_CHARS && (nP > 0 || nS > 0)) {
          const pBytes = JSON.stringify(allViews.slice(0, nP)).length;
          const sBytes = JSON.stringify(plan.skipped.slice(0, nS)).length;
          if (nS > 0 && (sBytes >= pBytes || nP === 0)) nS = Math.floor(nS * 0.8);
          else nP = Math.floor(nP * 0.8);
        }
        const result = build();
        for (const listener of [...previewListeners]) {
          try {
            listener();
          } catch (error) {
            console.error("Plan preview listener failed", error);
          }
        }
        return result;
      });
    },

    /**
     * The newest preview as the plan table shows it: exactly what `reviewApplyCarePlan` returns
     * for that plan (the same data the confirmation dialog lists), or null before any preview.
     */
    latestPlanReview(): PageResult | null {
      if (latestVersion === null) return null;
      const review = reviewForDialog({ planVersion: latestVersion });
      // Over the limit the dialog is refused; the table says how big the plan is.
      if (!review.ok && review.reason === "limit-exceeded") {
        return {
          ...review,
          planSize: plans.get(latestVersion)?.proposed.length ?? 0,
          limit: MAX_BATCH,
        };
      }
      return review;
    },

    /** Calls `listener` after every successful preview. Returns the function that stops it. */
    onPreview(listener: () => void): () => void {
      previewListeners.add(listener);
      return () => previewListeners.delete(listener);
    },

    addPlant(raw: unknown): PageResult {
      return guarded(() => {
        const args = argsOf(raw, ["bedId", "species", "variety", "plantedYear", "quantity"]);
        if (isFail(args)) return args;
        const species = stringArg(args, "species", true);
        if (isFail(species) || species === undefined) return species ?? refuse("internal");
        if (!(CARE_SPECIES as readonly string[]).includes(species)) {
          return refuse("unknown-species", "species", `"${species}" is not a supported species`);
        }
        const bedId = stringArg(args, "bedId", true);
        if (isFail(bedId)) return bedId;
        const variety = stringArg(args, "variety", false);
        if (isFail(variety)) return variety;
        const out = state.addPlant({
          species,
          bedId,
          variety: variety ?? null,
          plantedYear: args.plantedYear ?? null,
          quantity: args.quantity ?? 1,
        });
        if (!out.ok) {
          const field = /^(\w+)(?::| is )/.exec(out.detail ?? "")?.[1];
          return fromState(out, out.reason === "invalid-input" ? field : undefined);
        }
        const plant = state.getState().garden.plants.find((p) => p.id === out.plantId);
        if (!plant) return refuse("internal", undefined, "the new plant was not found");
        const varietyGroup = resolveVariety(plant.species, plant.variety);
        return {
          ok: true,
          plant: { ...plant, varietyGroup },
          ...(varietyGroup === "unmapped"
            ? {
                note: "This variety is not in the variety list, so only rules for all varieties apply.",
              }
            : {}),
        };
      });
    },

    completeTask(raw: unknown): PageResult {
      return guarded(() => {
        const args = argsOf(raw, ["taskId"]);
        if (isFail(args)) return args;
        const taskId = stringArg(args, "taskId", true);
        if (isFail(taskId) || taskId === undefined) return taskId ?? refuse("internal");
        const before = state.getState().garden.tasks.find((t) => t.id === taskId);
        if (before?.status === "done") {
          return { ok: true, alreadyDone: true, task: taskView(before), next: null };
        }
        const out = state.completeTask(taskId);
        if (!out.ok) return fromState(out);
        const tasks = state.getState().garden.tasks;
        const task = tasks.find((t) => t.id === taskId);
        const next = out.spawnedId ? tasks.find((t) => t.id === out.spawnedId) : undefined;
        return {
          ok: true,
          alreadyDone: false,
          task: task ? taskView(task) : null,
          next: next ? taskView(next) : null,
        };
      });
    },

    rescheduleTask(raw: unknown): PageResult {
      return guarded(() => {
        const args = argsOf(raw, ["taskId", "date"]);
        if (isFail(args)) return args;
        const taskId = stringArg(args, "taskId", true);
        if (isFail(taskId) || taskId === undefined) return taskId ?? refuse("internal");
        const date = stringArg(args, "date", true);
        if (isFail(date)) return date;
        const out = state.rescheduleTask(taskId, date);
        if (!out.ok) return fromState(out);
        const task = state.getState().garden.tasks.find((t) => t.id === taskId);
        return { ok: true, task: task ? taskView(task) : null };
      });
    },

    /**
     * Read-only pre-check for `apply_care_plan`; the confirmation dialog calls
     * it before opening (spec §6.4) and `applyCarePlan` runs the same check
     * first. Returns exactly the tasks an apply would create, or the refusal.
     */
    reviewApplyCarePlan: reviewForDialog,

    /** Creates the previewed tasks. All or nothing; idempotent per `planVersion`. */
    applyCarePlan(raw: unknown): PageResult {
      return guarded(() => {
        const r = review(raw);
        if (isFail(r)) return r;
        const out = state.applyPlan(r.chosen, r.version, r.plan.ctx);
        if (!out.ok) return fromState(out, out.reason === "stale-plan" ? "planVersion" : undefined);
        const created = new Set(out.created);
        const tasks = state
          .getState()
          .garden.tasks.filter((t) => created.has(t.id))
          .map(taskView);
        return {
          ok: true,
          createdCount: out.created.length,
          createdTaskIds: out.created,
          alreadyApplied: out.alreadyApplied.length,
          tasks,
        };
      });
    },
  };
}

export type GardenPage = ReturnType<typeof createGardenPage>;
