/**
 * The demo state module: `getState`, `addPlant`, `createTasks`, `completeTask`,
 * `rescheduleTask`, `removeTasks`, `reset` (+ `applyPlan`, `plan`, `subscribe`).
 * One code path for buttons and for the agent's site actions.
 *
 * Contract: no method throws. Invalid input, unknown ids and unexpected errors
 * come back as `{ok:false, reason}`; storage trouble degrades to in-memory state
 * plus a `notice` code. "Today" is only ever `options.today()`, which the
 * composition root wires to `todayInAppZone` (Vilnius), never the device clock.
 */
import * as z from "zod";
import { buildCarePlan } from "../plan";
import type { VarietyResolver } from "../rules";
import {
  computePlanVersion,
  dateOnlySchema,
  planScopeSchema,
  planVersionSchema,
  springOffsetDaysSchema,
  type CarePlanResult,
  type CareRuleSet,
  type GardenSnapshot,
  type PlanScope,
} from "../schema";
import * as ops from "./lifecycle";
import {
  MIN_YEAR,
  demoGardenSchema,
  fail,
  type DemoGarden,
  type DemoLocale,
  type NoticeCode,
  type Result,
} from "./model";
import { materialiseSeed } from "./seed";
import {
  DEMO_STORAGE_KEY,
  browserStorage,
  parseStored,
  serialize,
  type DemoStorage,
  type Migrations,
  MIGRATIONS,
} from "./storage";

/** Latest supported `today`; leaves room for seed offsets and recurrences below MAX_YEAR. */
const MAX_TODAY = "2100-12-31";
const FALLBACK_TODAY = "2000-01-01";

export type DemoStateOptions = {
  /** Parsed or raw `data/demo-garden.json`. */
  seed: unknown;
  /** Current Vilnius date (`yyyy-MM-dd`). Called on every operation. */
  today: () => string;
  /** Default: `window.localStorage`, or in-memory when unavailable. */
  storage?: DemoStorage | null;
  locale?: DemoLocale;
  storageKey?: string;
  migrations?: Migrations;
};

/** What a plan (and so a plan version) is computed from, besides the garden and today. */
export type PlanContext = {
  rules: CareRuleSet;
  scope?: PlanScope;
  springOffsetDays?: number;
};

export type DemoView = {
  today: string;
  garden: DemoGarden;
  /** Set when the module fell back to the seed or cannot persist; clear with `dismissNotice`. */
  notice: NoticeCode | null;
  /** False when changes live only in memory (storage missing or failing). */
  persistent: boolean;
};

export type ApplyPlanResult = Result<{
  created: string[];
  /** Proposal ids that already existed (idempotent re-apply). */
  alreadyApplied: string[];
}>;

export function createDemoState(options: DemoStateOptions) {
  const key = options.storageKey ?? DEMO_STORAGE_KEY;
  const migrations = options.migrations ?? MIGRATIONS;
  const storage: DemoStorage | null =
    options.storage === undefined ? browserStorage() : options.storage;

  let notice: NoticeCode | null = storage ? null : "storage-unavailable";

  /** Strict: throws on an unusable date. Only called inside try blocks that report it. */
  const todayNow = (): string => {
    const t = dateOnlySchema.parse(options.today());
    if (t < `${MIN_YEAR}-01-01` || t > MAX_TODAY) throw new RangeError("today is out of range");
    return t;
  };
  let lastGoodToday = FALLBACK_TODAY;
  /** Never throws: a bad clock yields the last good day and a `clock-invalid` notice. */
  const safeToday = (): string => {
    try {
      lastGoodToday = todayNow();
    } catch {
      notice = notice ?? "clock-invalid";
    }
    return lastGoodToday;
  };
  const seedGarden = (locale: DemoLocale) => materialiseSeed(options.seed, safeToday(), locale);

  let persistent = storage !== null;
  /** Raw string we last wrote or read; a different value means another tab wrote. */
  let lastRaw: string | null | undefined;
  const listeners = new Set<() => void>();

  const read = (): string | null | "error" => {
    if (!storage) return "error";
    try {
      return storage.getItem(key);
    } catch {
      return "error";
    }
  };

  const persist = (g: DemoGarden): void => {
    if (!storage) return;
    try {
      const raw = serialize(g);
      storage.setItem(key, raw);
      lastRaw = raw;
      persistent = true;
    } catch {
      persistent = false;
      lastRaw = undefined;
      notice = "storage-write-failed";
    }
  };

  const loadInitial = (): DemoGarden => {
    const locale = options.locale ?? "en";
    const raw = read();
    if (raw === "error") {
      persistent = false;
      notice = "storage-unavailable";
      return seedGarden(locale);
    }
    const outcome = parseStored(raw, migrations);
    lastRaw = raw;
    if (outcome.kind === "loaded") return outcome.garden;
    const fresh = seedGarden(locale);
    if (outcome.kind === "reset") notice = outcome.notice;
    persist(fresh);
    return fresh;
  };

  let garden: DemoGarden = loadInitial();

  /** Picks up a write from another tab before we act on stale memory. */
  const refresh = (): void => {
    if (!storage || !persistent) return;
    const raw = read();
    if (raw === "error" || raw === lastRaw) return;
    const outcome = parseStored(raw, migrations);
    lastRaw = raw;
    if (outcome.kind === "loaded") garden = outcome.garden;
    else {
      garden = seedGarden(garden.locale);
      if (outcome.kind === "reset") notice = outcome.notice;
      persist(garden);
    }
  };

  const notify = (): void => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch {
        // A broken subscriber must not stop the others or fail the mutation.
      }
    }
  };

  /** Safety net: a state that would not reload is never committed or persisted. */
  const isValid = (g: DemoGarden): boolean => demoGardenSchema.safeParse(g).success;

  const commit = (next: DemoGarden): void => {
    garden = next;
    persist(next);
    notify();
  };

  /** Runs an operation; converts any unexpected throw into `{ok:false, reason:"internal"}`. */
  const run = <T extends object>(
    fn: (today: string) => Result<T & { garden?: DemoGarden }>,
  ): Result<Omit<T, "garden">> => {
    try {
      refresh();
      const out = fn(todayNow());
      if (!out.ok) return out;
      const { garden: next, ...rest } = out as { garden?: DemoGarden } & Record<string, unknown>;
      if (next) {
        if (!isValid(next)) return fail("internal", "the change would produce an invalid garden");
        commit(next);
      }
      return { ok: true, ...rest } as Result<Omit<T, "garden">>;
    } catch (error) {
      return fail("internal", error instanceof Error ? error.message : "unexpected error");
    }
  };

  const snapshot = (): GardenSnapshot => ops.toSnapshot(garden);

  /**
   * The plan version for the CURRENT state. Hashes exactly what
   * `buildCarePlan` hashes:
   *   computePlanVersion({ today, scope: scope ?? {}, springOffsetDays (default 0),
   *                        garden: snapshot(), rules })
   * so it changes when the garden (plants, task ids/dates/status/ruleId), the
   * date, the scope, the spring offset or the rules change. `resolveVariety`
   * is not hashed (same as the engine).
   */
  const currentPlanVersion = (ctx: PlanContext): string =>
    computePlanVersion({
      today: todayNow(),
      scope: ctx.scope ?? {},
      springOffsetDays: springOffsetDaysSchema.parse(ctx.springOffsetDays),
      garden: snapshot(),
      rules: ctx.rules,
    });

  return {
    getState(): DemoView {
      refresh();
      const today = safeToday();
      return { today, garden: structuredClone(garden), notice, persistent };
    },

    /** `GardenSnapshot` for `buildCarePlan`. */
    getSnapshot(): GardenSnapshot {
      refresh();
      return structuredClone(snapshot());
    },

    addPlant(input: unknown) {
      return run((today) => ops.addPlant(garden, today, input));
    },

    createTasks(inputs: unknown) {
      return run(() => ops.createTasks(garden, inputs));
    },

    completeTask(taskId: unknown) {
      return run((today) => ops.completeTask(garden, today, taskId));
    },

    rescheduleTask(taskId: unknown, dueDate: unknown) {
      return run(() => ops.rescheduleTask(garden, taskId, dueDate));
    },

    removeTasks(input: unknown) {
      return run(() => ops.removeTasks(garden, input));
    },

    /** Restores the seed exactly (dates re-based on today). Keeps the locale unless given. */
    reset(opts?: { locale?: DemoLocale }) {
      try {
        refresh();
        const locale = opts?.locale ?? garden.locale;
        if (locale !== "en" && locale !== "lt") return fail("invalid-input", "unknown locale");
        notice = storage ? null : "storage-unavailable";
        const today = todayNow();
        commit(materialiseSeed(options.seed, today, locale));
        return { ok: true as const };
      } catch (error) {
        return fail("internal", error instanceof Error ? error.message : "unexpected error");
      }
    },

    /**
     * Switches the language of text produced from now on (plans, previews). Existing tasks
     * and bed names keep the language they were written in.
     */
    setLocale(locale: unknown) {
      try {
        refresh();
        if (locale !== "en" && locale !== "lt") return fail("invalid-input", "unknown locale");
        if (garden.locale !== locale) commit({ ...garden, locale });
        return { ok: true as const };
      } catch (error) {
        return fail("internal", error instanceof Error ? error.message : "unexpected error");
      }
    },

    dismissNotice(): void {
      if (notice !== null) {
        notice = null;
        notify();
      }
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** `buildCarePlan` over the current state; same inputs as `currentPlanVersion`. */
    plan(
      ctx: PlanContext & { resolveVariety?: VarietyResolver },
    ): Result<{ plan: CarePlanResult }> {
      try {
        refresh();
        return {
          ok: true,
          plan: buildCarePlan({
            garden: snapshot(),
            rules: ctx.rules,
            today: todayNow(),
            scope: ctx.scope,
            springOffsetDays: ctx.springOffsetDays,
            resolveVariety: ctx.resolveVariety,
          }),
        };
      } catch (error) {
        if (error instanceof z.ZodError) {
          return fail("invalid-input", error.issues[0]?.message ?? "invalid plan input");
        }
        return fail("internal", error instanceof Error ? error.message : "unexpected error");
      }
    },

    currentPlanVersion(ctx: PlanContext): Result<{ planVersion: string }> {
      try {
        refresh();
        return { ok: true, planVersion: currentPlanVersion(ctx) };
      } catch (error) {
        return error instanceof z.ZodError
          ? fail("invalid-input", error.issues[0]?.message ?? "invalid plan input")
          : fail("internal", error instanceof Error ? error.message : "unexpected error");
      }
    },

    /**
     * Creates the proposed tasks, all or nothing.
     *
     * Order of checks (each failure leaves the state untouched):
     * 1. shape: `proposed` must pass `proposedTaskSchema`, `planVersion` its format;
     * 2. idempotency: if EVERY proposal id already exists on a task, succeed with
     *    `created: []` (a retry after an unknown outcome is safe, even though the
     *    version moved on when the first apply landed);
     * 3. staleness: `planVersion` must equal `currentPlanVersion(ctx)`, else
     *    `stale-plan` (re-plan and ask again);
     * 4. references: plants/beds must exist; then one atomic commit. Proposals
     *    already present are skipped, never duplicated.
     */
    applyPlan(
      proposed: unknown,
      planVersion: unknown,
      ctx: PlanContext & { locale?: DemoLocale },
    ): ApplyPlanResult {
      try {
        refresh();
        const list = ops.proposedListSchema.safeParse(proposed);
        if (!list.success) {
          return fail("invalid-input", `proposed: ${list.error.issues[0]?.message ?? "invalid"}`);
        }
        const version = planVersionSchema.safeParse(planVersion);
        if (!version.success) return fail("invalid-input", "planVersion is malformed");
        const scope = planScopeSchema.safeParse(ctx.scope ?? {});
        if (!scope.success) return fail("invalid-input", "scope is invalid");
        const locale = ctx.locale ?? garden.locale;

        const existing = new Set(garden.tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : [])));
        const unique = [...new Map(list.data.map((p) => [p.proposalId, p])).values()];
        const fresh = unique.filter((p) => !existing.has(p.proposalId));
        const alreadyApplied = unique
          .filter((p) => existing.has(p.proposalId))
          .map((p) => p.proposalId);

        if (fresh.length === 0) return { ok: true, created: [], alreadyApplied };

        if (currentPlanVersion(ctx) !== version.data) {
          return fail("stale-plan", "the garden or plan inputs changed since this plan was built");
        }
        const out = ops.createTasks(garden, ops.proposalsToInputs(fresh, locale));
        if (!out.ok) return out;
        if (!isValid(out.garden)) {
          return fail("internal", "the change would produce an invalid garden");
        }
        commit(out.garden);
        return { ok: true, created: out.created, alreadyApplied };
      } catch (error) {
        if (error instanceof z.ZodError) {
          return fail("invalid-input", error.issues[0]?.message ?? "invalid input");
        }
        return fail("internal", error instanceof Error ? error.message : "unexpected error");
      }
    },
  };
}

export type DemoState = ReturnType<typeof createDemoState>;
