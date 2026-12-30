import { describe, expect, it, vi } from "vitest";
import { buildCarePlan } from "../plan";
import { createVarietyResolver } from "../rules";
import { gardenSnapshotSchema, type ProposedTask } from "../schema";
import { MemoryStorage, TODAY, loadRules, loadVarieties, makeState, seedJson } from "./testkit";
import { createDemoState } from "./store";
import { materialiseSeed } from "./seed";

const rules = loadRules();
const varieties = loadVarieties();
const resolveVariety = varieties ? createVarietyResolver(varieties) : undefined;
const ctx = { rules };

function plan(state: ReturnType<typeof makeState>["state"], scope?: object) {
  const r = state.plan({ ...ctx, scope, resolveVariety });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.plan;
}

describe("state API", () => {
  it("exposes the seven spec methods", () => {
    const { state } = makeState();
    for (const m of [
      "getState",
      "addPlant",
      "createTasks",
      "completeTask",
      "rescheduleTask",
      "removeTasks",
      "reset",
    ] as const) {
      expect(typeof state[m]).toBe("function");
    }
  });

  it("starts from the seed for the injected today", () => {
    const { state } = makeState();
    const view = state.getState();
    expect(view.today).toBe(TODAY);
    expect(view.garden).toEqual(materialiseSeed(seedJson, TODAY, "en"));
    expect(view.notice).toBeNull();
    expect(view.persistent).toBe(true);
  });

  it("getState hands out copies: mutating them does not change the state", () => {
    const { state } = makeState();
    state.getState().garden.plants.length = 0;
    state.getSnapshot().plants.length = 0;
    expect(state.getState().garden.plants.length).toBeGreaterThan(0);
  });

  it("reset restores the seed exactly, even after many mutations", () => {
    const { state } = makeState();
    state.addPlant({ species: "apple" });
    state.completeTask("seed-water-cucumber");
    state.removeTasks({ taskIds: ["seed-harvest-potato"] });
    state.rescheduleTask("seed-water-tomato", "2026-09-01");
    expect(state.getState().garden).not.toEqual(materialiseSeed(seedJson, TODAY, "en"));
    expect(state.reset()).toEqual({ ok: true });
    expect(state.getState().garden).toEqual(materialiseSeed(seedJson, TODAY, "en"));
  });

  it("setLocale changes the language of later plans, keeps existing tasks, and rejects unknown codes", () => {
    const { state } = makeState();
    const before = state.getState().garden.tasks.map((t) => t.title);
    expect(state.setLocale("lt")).toEqual({ ok: true });
    expect(state.getState().garden.locale).toBe("lt");
    expect(state.getState().garden.tasks.map((t) => t.title)).toEqual(before);
    expect(state.setLocale("de")).toMatchObject({ ok: false, reason: "invalid-input" });
    expect(state.getState().garden.locale).toBe("lt");
  });

  it("reset re-bases dates on the current today and can switch locale", () => {
    const { state, now } = makeState();
    now.value = "2027-03-02";
    state.reset({ locale: "lt" });
    const g = state.getState().garden;
    expect(g).toEqual(materialiseSeed(seedJson, "2027-03-02", "lt"));
    expect(g.locale).toBe("lt");
    expect(state.reset({ locale: "xx" as never })).toMatchObject({
      ok: false,
      reason: "invalid-input",
    });
  });

  it("reset clears a notice; the restored state is what a reload sees", () => {
    const { state, storage } = makeState();
    storage.failWrites = true;
    state.addPlant({ species: "plum" });
    expect(state.getState().notice).toBe("storage-write-failed");
    storage.failWrites = false;
    state.reset();
    expect(state.getState()).toMatchObject({ notice: null, persistent: true });
    expect(makeState({ storage }).state.getState().garden).toEqual(state.getState().garden);
  });

  it("mutations persist, and a bad mutation leaves the stored state alone", () => {
    const { state, storage } = makeState();
    const key = [...storage.data.keys()][0];
    const before = storage.data.get(key);
    expect(state.completeTask("ghost")).toMatchObject({ ok: false, reason: "not-found" });
    expect(storage.data.get(key)).toBe(before);
    state.addPlant({ species: "plum" });
    expect(storage.data.get(key)).not.toBe(before);
  });

  it("never throws: every mutation answers {ok:false} on garbage", () => {
    const { state } = makeState();
    const garbage = [undefined, null, 0, "", "x", [], {}, { a: 1 }, Symbol.iterator] as unknown[];
    for (const g of garbage) {
      for (const r of [
        state.addPlant(g),
        state.createTasks(g),
        state.completeTask(g),
        state.rescheduleTask(g, g),
        state.removeTasks(g),
        state.applyPlan(g, g, ctx),
      ]) {
        expect(r.ok).toBe(false);
      }
    }
    expect(state.getState().garden).toEqual(materialiseSeed(seedJson, TODAY, "en"));
  });

  it("reports an unexpected failure as reason internal instead of throwing", () => {
    const { state, now } = makeState();
    now.value = "not-a-date";
    expect(state.completeTask("seed-water-tomato")).toMatchObject({
      ok: false,
      reason: "internal",
    });
    expect(state.reset()).toMatchObject({ ok: false, reason: "internal" });
  });

  it("takes 'today' only from the injected function, never the device clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2031-01-01T12:00:00Z"));
    try {
      const { state } = makeState();
      expect(state.getState().today).toBe(TODAY);
      state.completeTask("seed-water-tomato");
      const done = state.getState().garden.tasks.find((t) => t.id === "seed-water-tomato");
      expect(done?.completedOn).toBe(TODAY);
    } finally {
      vi.useRealTimers();
    }
  });

  it("notifies subscribers after successful changes only; unsubscribe stops it; a throwing listener is isolated", () => {
    const { state } = makeState();
    const a = vi.fn();
    const b = vi.fn(() => {
      throw new Error("bad listener");
    });
    const c = vi.fn();
    const off = state.subscribe(a);
    state.subscribe(b);
    state.subscribe(c);
    state.completeTask("ghost");
    expect(a).not.toHaveBeenCalled();
    expect(state.addPlant({ species: "plum" }).ok).toBe(true);
    expect(a).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(1);
    off();
    state.reset();
    expect(a).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(2);
  });

  it("returns ids the other methods accept (round trip)", () => {
    const { state } = makeState();
    const plant = state.addPlant({ species: "tomato", variety: "Roma", bedId: "bed-veg-a" });
    if (!plant.ok) throw new Error("addPlant");
    const t = state.createTasks([
      { title: "Stake", type: "other", dueDate: "2026-06-20", plantId: plant.plantId },
    ]);
    if (!t.ok) throw new Error("createTasks");
    expect(state.rescheduleTask(t.created[0], "2026-06-22").ok).toBe(true);
    expect(state.completeTask(t.created[0]).ok).toBe(true);
    expect(state.removeTasks({ taskIds: t.created }).ok).toBe(true);
  });

  it("the snapshot is a valid GardenSnapshot", () => {
    const { state } = makeState();
    expect(gardenSnapshotSchema.safeParse(state.getSnapshot()).success).toBe(true);
  });

  it("works without an injected storage in node (in-memory, notice)", () => {
    const state = createDemoState({ seed: seedJson, today: () => TODAY });
    expect(state.getState().notice).toBe("storage-unavailable");
  });
});

describe("date limits and the commit safety net (QA D1)", () => {
  const daily = { title: "x", type: "watering", recurrence: { freq: "daily", interval: 1 } };

  it("rejects out-of-range dates in createTasks, rescheduleTask and recurrenceEndsAt", () => {
    const { state } = makeState();
    const before = state.getState().garden;
    expect(state.createTasks([{ ...daily, dueDate: "9999-12-31" }])).toMatchObject({
      reason: "invalid-date",
    });
    expect(
      state.createTasks([{ ...daily, dueDate: "2026-06-10", recurrenceEndsAt: "9999-01-01" }]),
    ).toMatchObject({
      reason: "invalid-date",
    });
    expect(state.createTasks([{ ...daily, dueDate: "0001-01-01" }])).toMatchObject({
      reason: "invalid-date",
    });
    expect(state.rescheduleTask("seed-water-tomato", "9999-12-31")).toMatchObject({
      reason: "invalid-date",
    });
    expect(state.getState().garden).toEqual(before);
  });

  it("a series at the end of the supported range ends instead of corrupting storage", () => {
    const { state, storage } = makeState();
    const created = state.createTasks([{ ...daily, dueDate: "2200-12-31" }]);
    if (!created.ok) throw new Error(JSON.stringify(created));
    const done = state.completeTask(created.created[0]);
    expect(done).toMatchObject({ ok: true, spawnedId: null, nextDate: null });
    const reloaded = makeState({ storage }).state.getState();
    expect(reloaded.notice).toBeNull();
    expect(reloaded.garden).toEqual(state.getState().garden);
  });

  it("never commits a state that would not reload (generic safety net)", () => {
    // Bypass the input checks with a task that is only invalid once stored.
    const { state, storage } = makeState();
    const key = [...storage.data.keys()][0];
    const raw = storage.data.get(key);
    const real = JSON.parse(raw!);
    real.garden.tasks[0].dueDate = "2200-12-31";
    real.garden.tasks[0].recurrence = { freq: "daily", interval: 1 };
    real.garden.tasks[0].status = "open";
    real.garden.tasks[0].completedOn = null;
    storage.setItem(key, JSON.stringify(real));
    const id = real.garden.tasks[0].id;
    // Loaded fine; completing would spawn 2201-01-01, which the range check turns into a series end.
    expect(state.completeTask(id)).toMatchObject({ ok: true, spawnedId: null });
    expect(makeState({ storage }).state.getState().notice).toBeNull();
  });
});

describe("unusable today() (QA D2)", () => {
  it("construction and getState do not throw; a fallback day and notice are reported", () => {
    const { state, now } = makeState({ now: { value: "nope" } });
    expect(now.value).toBe("nope");
    const view = state.getState();
    expect(view.notice).toBe("clock-invalid");
    expect(view.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(() => state.getSnapshot()).not.toThrow();
    expect(state.plan({ rules })).toMatchObject({ ok: expect.any(Boolean) });
  });

  it("mutations answer ok:false instead of throwing, for non-dates and out-of-range dates", () => {
    for (const bad of ["nope", "2026-02-30", "9999-12-31", "", undefined as unknown as string]) {
      const { state } = makeState({ now: { value: bad } });
      expect(() => state.getState()).not.toThrow();
      for (const r of [
        state.completeTask("x"),
        state.addPlant({ species: "apple" }),
        state.reset(),
      ]) {
        expect(r).toMatchObject({ ok: false, reason: "internal" });
      }
    }
  });

  it("after recovery the module uses the real date again", () => {
    const { state, now } = makeState();
    now.value = "nope";
    expect(state.getState().today).toBe(TODAY);
    now.value = "2026-07-01";
    expect(state.getState().today).toBe("2026-07-01");
  });
});

describe("plan version and applyPlan", () => {
  function planned() {
    const h = makeState();
    const p = plan(h.state);
    return { ...h, p };
  }

  it("currentPlanVersion equals the version buildCarePlan reports for the state's snapshot", () => {
    const { state, p } = planned();
    expect(state.currentPlanVersion(ctx)).toEqual({ ok: true, planVersion: p.planVersion });
    const scope = { species: ["apple" as const], from: "2026-06-12" };
    const scoped = plan(state, scope);
    expect(state.currentPlanVersion({ ...ctx, scope, springOffsetDays: 0 })).toMatchObject({
      planVersion: scoped.planVersion,
    });
    const shifted = state.plan({ ...ctx, springOffsetDays: 5, resolveVariety });
    expect(shifted.ok && shifted.plan.planVersion).toBe(
      (state.currentPlanVersion({ ...ctx, springOffsetDays: 5 }) as { planVersion: string })
        .planVersion,
    );
    expect(shifted.ok && shifted.plan.planVersion).not.toBe(p.planVersion);
  });

  it("the store's version always equals the engine's (none, in-year, crossing years, clamped)", () => {
    const { state } = makeState();
    const scopes: (object | undefined)[] = [
      undefined,
      {},
      { to: "2026-09-30" },
      { from: "2026-12-01", to: "2027-03-31" },
      { to: "2027-06-10" },
      { to: "2028-12-31" },
      { from: "2028-01-01", to: "2028-12-31" },
    ];
    for (const scope of scopes) {
      const direct = buildCarePlan({
        garden: state.getSnapshot(),
        rules,
        today: TODAY,
        scope,
        resolveVariety,
      });
      expect(state.currentPlanVersion({ ...ctx, scope }), JSON.stringify(scope)).toEqual({
        ok: true,
        planVersion: direct.planVersion,
      });
    }
  });

  it("the version changes with plants, tasks, status, dates, today and rules", () => {
    const { state, now, p } = planned();
    const v = () => (state.currentPlanVersion(ctx) as { planVersion: string }).planVersion;
    const seen = new Set([p.planVersion]);
    const step = (f: () => unknown) => {
      f();
      seen.add(v());
    };
    step(() => state.addPlant({ species: "plum" }));
    step(() => state.rescheduleTask("seed-water-tomato", "2026-07-01"));
    step(() => state.completeTask("seed-harvest-potato"));
    step(() => {
      now.value = "2026-06-11";
    });
    expect(seen.size).toBe(5);
    expect(
      (state.currentPlanVersion({ rules: rules.slice(1) }) as { planVersion: string }).planVersion,
    ).not.toBe(v());
  });

  it("applies a plan: tasks carry ruleId, plantId and proposalId", () => {
    const { state, p } = planned();
    expect(p.proposed.length).toBeGreaterThan(5);
    const r = state.applyPlan(p.proposed, p.planVersion, ctx);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.created).toHaveLength(p.proposed.length);
    expect(r.alreadyApplied).toEqual([]);
    const tasks = state.getState().garden.tasks;
    for (const prop of p.proposed) {
      const t = tasks.find((x) => x.proposalId === prop.proposalId)!;
      expect(t).toMatchObject({
        ruleId: prop.ruleId,
        plantId: prop.plantId,
        bedId: prop.bedId,
        type: prop.type,
        dueDate: prop.dueDate,
        title: prop.title.en,
        notes: prop.notes.en,
        status: "open",
      });
    }
  });

  it("stores text in the requested locale", () => {
    const { state, p } = planned();
    state.applyPlan(p.proposed, p.planVersion, { ...ctx, locale: "lt" });
    const prop = p.proposed[0];
    expect(state.getState().garden.tasks.find((t) => t.proposalId === prop.proposalId)?.title).toBe(
      prop.title.lt,
    );
  });

  it("a recurring proposal gets its own series and keeps the rule end", () => {
    const { state, p } = planned();
    const rec = p.proposed.find((x) => x.recurrence !== null)!;
    state.applyPlan(p.proposed, p.planVersion, ctx);
    const t = state.getState().garden.tasks.find((x) => x.proposalId === rec.proposalId)!;
    expect(t.seriesId).toBe(t.id);
    expect(t.recurrence).toEqual(rec.recurrence);
    expect(t.recurrenceEndsAt).toBe(rec.recurrenceEndsAt);
  });

  it("refuses a stale planVersion and changes nothing", () => {
    const { state, storage, p } = planned();
    state.addPlant({ species: "plum" });
    const before = structuredClone(state.getState().garden);
    const key = [...storage.data.keys()][0];
    const raw = storage.data.get(key);
    const r = state.applyPlan(p.proposed, p.planVersion, ctx);
    expect(r).toMatchObject({ ok: false, reason: "stale-plan" });
    expect(state.getState().garden).toEqual(before);
    expect(storage.data.get(key)).toBe(raw);
  });

  it("refuses a plan built on another day (today is part of the version)", () => {
    const { state, now, p } = planned();
    now.value = "2026-06-11";
    expect(state.applyPlan(p.proposed, p.planVersion, ctx)).toMatchObject({ reason: "stale-plan" });
  });

  it("refuses when the caller's scope or offset differ from the plan's", () => {
    const { state, p } = planned();
    expect(
      state.applyPlan(p.proposed, p.planVersion, { ...ctx, springOffsetDays: 7 }),
    ).toMatchObject({
      reason: "stale-plan",
    });
    expect(
      state.applyPlan(p.proposed, p.planVersion, { ...ctx, scope: { species: ["apple"] } }),
    ).toMatchObject({ reason: "stale-plan" });
  });

  it("double apply is idempotent: no duplicates, second call is a no-op success", () => {
    const { state, p } = planned();
    const first = state.applyPlan(p.proposed, p.planVersion, ctx);
    const count = state.getState().garden.tasks.length;
    const second = state.applyPlan(p.proposed, p.planVersion, ctx);
    expect(first.ok && second.ok).toBe(true);
    if (second.ok) {
      expect(second.created).toEqual([]);
      expect(second.alreadyApplied).toHaveLength(p.proposed.length);
    }
    expect(state.getState().garden.tasks).toHaveLength(count);
    const ids = state
      .getState()
      .garden.tasks.map((t) => t.proposalId)
      .filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("duplicates inside one request are created once", () => {
    const { state, p } = planned();
    const one = p.proposed[0];
    const r = state.applyPlan([one, one, structuredClone(one)], p.planVersion, ctx);
    expect(r.ok && r.created).toHaveLength(1);
  });

  it("is atomic: one unknown plant rejects the whole batch", () => {
    const { state, p } = planned();
    const ghost: ProposedTask = {
      ...p.proposed[1],
      plantId: "ghost",
      proposalId: `${p.proposed[1].ruleId}@ghost@${p.proposed[1].dueDate}`,
    };
    const before = structuredClone(state.getState().garden);
    const r = state.applyPlan([p.proposed[0], ghost], p.planVersion, ctx);
    expect(r).toMatchObject({ ok: false, reason: "unknown-plant" });
    expect(state.getState().garden).toEqual(before);
  });

  it("is atomic on the limit: nothing is created when the batch cannot fit", () => {
    const { state, p } = planned();
    const room = 5; // fewer slots than proposals
    expect(p.proposed.length).toBeGreaterThan(room);
    while (state.getState().garden.tasks.length < 1000 - room) {
      const n = Math.min(200, 1000 - room - state.getState().garden.tasks.length);
      state.createTasks(
        Array.from({ length: n }, () => ({ title: "x", type: "other", dueDate: "2026-07-01" })),
      );
    }
    // Filler tasks have no ruleId, so the plan is unchanged apart from its version.
    const p2 = plan(state);
    expect(p2.proposed).toHaveLength(p.proposed.length);
    const before = structuredClone(state.getState().garden);
    expect(state.applyPlan(p2.proposed, p2.planVersion, ctx)).toMatchObject({
      ok: false,
      reason: "limit-exceeded",
    });
    expect(state.getState().garden).toEqual(before);
  });

  it("rejects forged proposals (schema) and malformed versions", () => {
    const { state, p } = planned();
    const forged = { ...p.proposed[0], proposalId: "x@y@2026-01-01" };
    expect(state.applyPlan([forged], p.planVersion, ctx)).toMatchObject({
      reason: "invalid-input",
    });
    expect(state.applyPlan(p.proposed, "nope", ctx)).toMatchObject({ reason: "invalid-input" });
    expect(
      state.applyPlan(p.proposed, p.planVersion, { ...ctx, scope: { from: "x" } as never }),
    ).toMatchObject({
      reason: "invalid-input",
    });
    expect(state.applyPlan("nope", p.planVersion, ctx)).toMatchObject({ reason: "invalid-input" });
  });

  it("an empty plan is a successful no-op", () => {
    const { state, p } = planned();
    expect(state.applyPlan([], p.planVersion, ctx)).toEqual({
      ok: true,
      created: [],
      alreadyApplied: [],
    });
  });

  it("a partial retry (some proposals already applied) creates only the missing ones", () => {
    const { state, p } = planned();
    const [first, ...rest] = p.proposed;
    // Applying a subset first moves the version, so re-plan like the agent would.
    expect(state.applyPlan([first], p.planVersion, ctx).ok).toBe(true);
    const p2 = plan(state);
    expect(p2.proposed.some((x) => x.proposalId === first.proposalId)).toBe(false);
    const r = state.applyPlan([first, ...rest], p2.planVersion, ctx);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.alreadyApplied).toEqual([first.proposalId]);
    expect(r.created).toHaveLength(rest.length);
  });
});

describe("integration: buildCarePlan on the seed", () => {
  it("proposes tasks that apply cleanly and are all already-planned on re-plan", () => {
    const { state } = makeState();
    const first = plan(state);
    expect(first.proposed.length).toBeGreaterThan(0);
    const applied = state.applyPlan(first.proposed, first.planVersion, ctx);
    expect(applied.ok).toBe(true);

    const again = plan(state);
    expect(again.proposed).toEqual([]);
    const planned = again.skipped.filter((s) => s.reason === "already-planned");
    expect(planned.length).toBeGreaterThanOrEqual(first.proposed.length);
    const proposedKeys = new Set(first.proposed.map((x) => `${x.ruleId}@${x.plantId}`));
    const plannedKeys = new Set(planned.map((s) => `${s.ruleId}@${s.plantId}`));
    for (const k of proposedKeys) expect(plannedKeys.has(k), k).toBe(true);
  });

  it("completing a planned recurring task keeps the plan idempotent", () => {
    const { state } = makeState();
    const first = plan(state);
    state.applyPlan(first.proposed, first.planVersion, ctx);
    const rec = state
      .getState()
      .garden.tasks.find((t) => t.proposalId !== null && t.recurrence !== null);
    if (rec) expect(state.completeTask(rec.id).ok).toBe(true);
    expect(plan(state).proposed).toEqual([]);
  });

  it("the plan covers apple groups when varieties.json is present", () => {
    if (!resolveVariety) return;
    const { state } = makeState();
    const p = plan(state);
    const apples = new Set(
      p.proposed
        .filter((x) => x.plantLabel && /^(Melba|Auksis|Lobo)$/.test(x.plantLabel))
        .map((x) => x.plantLabel),
    );
    expect(apples).toEqual(new Set(["Melba", "Auksis", "Lobo"]));
    expect(
      p.warnings.filter((w) => w.startsWith("variety-unmapped") && /apple|pear/.test(w)),
    ).toEqual([]);
  });

  it("matches a direct buildCarePlan call on the snapshot", () => {
    const { state } = makeState();
    const direct = buildCarePlan({
      garden: state.getSnapshot(),
      rules,
      today: TODAY,
      resolveVariety,
    });
    expect(plan(state)).toEqual(direct);
  });
});

describe("storage independence", () => {
  it("two visitors (two storages) never share state", () => {
    const a = makeState();
    const b = makeState({ storage: new MemoryStorage() });
    a.state.addPlant({ species: "plum" });
    expect(b.state.getState().garden.plants.length).toBe(
      a.state.getState().garden.plants.length - 1,
    );
  });
});
