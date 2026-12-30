import { describe, expect, it } from "vitest";
import { createGardenPage, MAX_RESULT_CHARS, MAX_REMEMBERED_PLANS } from "./agent-page";
import { SPRAYING_LABEL_NOTICE } from "./schema";
import { loadRules, loadVarieties, makeState, TODAY } from "./demo/testkit";

const rules = loadRules();
const varieties = loadVarieties()!;

function setup() {
  const made = makeState();
  const page = createGardenPage({ state: made.state, rules, varieties });
  const garden = () => made.state.getState().garden;
  return { ...made, page, garden };
}

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const asAny = (v: unknown) => v as Any;

describe("get_garden_state (AC: documented shape, < 64 KB)", () => {
  it("returns today, beds, plants with group and age, tasks and task types", () => {
    const { page } = setup();
    const s = asAny(page.getGardenState());
    expect(s.ok).toBe(true);
    expect(s.today).toBe(TODAY);
    expect(s.todayWeekday).toBe("Wed");
    expect(s.taskTypes).toContain("spraying");
    expect(s.beds.length).toBeGreaterThan(0);
    const melba = s.plants.find((p: Any) => p.variety === "Melba");
    expect(melba.varietyGroup).toBe("summer");
    expect(s.tasks.length).toBeGreaterThan(0);
    expect(s.taskCounts.open).toBeGreaterThan(0);
    expect(JSON.stringify(s).length).toBeLessThan(MAX_RESULT_CHARS);
  });

  it("stays under the cap with a huge task list and reports what it left out", () => {
    const { page, state } = setup();
    const inputs = Array.from({ length: 190 }, (_, i) => ({
      title: `Water bed number ${i} with a longish title to take up room`,
      type: "watering",
      dueDate: "2026-07-01",
      notes: null,
    }));
    for (let i = 0; i < 4; i++) expect(state.createTasks(inputs).ok).toBe(true);
    const s = asAny(page.getGardenState());
    expect(JSON.stringify(s).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(s.tasksOmitted).toBeGreaterThan(0);
    expect(s.tasks.length + s.tasksOmitted).toBe(
      s.taskCounts.open + Math.min(20, s.taskCounts.done),
    );
  });

  it("does not change state and hands out copies", () => {
    const { page, garden } = setup();
    const before = JSON.stringify(garden());
    asAny(page.getGardenState()).plants.length = 0;
    expect(JSON.stringify(garden())).toBe(before);
  });
});

describe("list_care_rules", () => {
  it("returns rules with window, reason and source", () => {
    const { page } = setup();
    const r = asAny(page.listCareRules({ species: "apple" }));
    expect(r.ok).toBe(true);
    expect(r.rules.length).toBeGreaterThan(0);
    for (const rule of r.rules) {
      expect(rule.species).toBe("apple");
      expect(rule.window.from).toMatch(/^\d{2}-\d{2}$/);
      expect(rule.reason.length).toBeGreaterThan(0);
      expect(rule.source.url).toMatch(/^https?:\/\//);
    }
    expect(JSON.stringify(r).length).toBeLessThan(MAX_RESULT_CHARS);
  });

  it("filters by task type and month and carries the spraying notice", () => {
    const { page } = setup();
    const r = asAny(page.listCareRules({ taskType: "spraying" }));
    expect(r.rules.length).toBeGreaterThan(0);
    for (const rule of r.rules) {
      expect(rule.taskType).toBe("spraying");
      expect(rule.safetyNotice).toBe(SPRAYING_LABEL_NOTICE.en);
    }
    const month = asAny(page.listCareRules({ species: "apple", month: 7 }));
    for (const rule of month.rules) {
      expect(Number(rule.window.from.slice(0, 2))).toBeLessThanOrEqual(7);
      expect(Number(rule.window.to.slice(0, 2))).toBeGreaterThanOrEqual(7);
    }
  });

  it("returns an empty list with a note when no rule matches", () => {
    const { page } = setup();
    const r = asAny(page.listCareRules({ species: "carrot", taskType: "spraying", month: 1 }));
    expect(r).toMatchObject({ ok: true, rules: [] });
    expect(r.note).toMatch(/No care rule/);
  });

  it("one species fits in one result; the whole dataset is capped with a note", () => {
    const { page } = setup();
    const one = asAny(page.listCareRules({ species: "apple" }));
    expect(one.omitted).toBeUndefined();
    const all = asAny(page.listCareRules({}));
    expect(JSON.stringify(all).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    if (all.omitted) expect(all.note).toMatch(/narrow/);
  });

  it.each([
    [{ species: "banana" }, "unknown-species"],
    [{ taskType: "dancing" }, "invalid-input"],
    [{ month: 13 }, "invalid-input"],
    [{ month: 1.5 }, "invalid-input"],
    [{ bogus: 1 }, "invalid-input"],
    ["text", "invalid-input"],
  ])("refuses bad arguments %j", (args, reason) => {
    const { page } = setup();
    expect(page.listCareRules(args)).toMatchObject({ ok: false, reason });
  });

  it("exposes enums built from the data", () => {
    const f = setup().page.schemaFacts();
    expect(f.species).toContain("apple");
    expect(f.varietyGroups).toContain("summer");
    expect(f.varietyGroups).not.toContain("*");
    expect(f.bedIds).toContain("bed-orchard");
  });
});

describe("preview_care_plan", () => {
  it("returns a planVersion with proposed, skipped and warnings and changes nothing", () => {
    const { page, garden } = setup();
    const before = JSON.stringify(garden());
    const r = asAny(page.previewCarePlan({}));
    expect(r.ok).toBe(true);
    expect(r.planVersion).toMatch(/^pv1-[0-9a-f]{14}$/);
    expect(Array.isArray(r.proposed)).toBe(true);
    expect(Array.isArray(r.skipped)).toBe(true);
    expect(Array.isArray(r.warnings)).toBe(true);
    expect(r.proposed.length).toBe(r.proposedCount);
    expect(r.proposed[0]).toMatchObject({
      proposalId: expect.any(String),
      dueDate: expect.any(String),
    });
    expect(JSON.stringify(r).length).toBeLessThan(MAX_RESULT_CHARS);
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("the token equals the state's current plan version and is stable", () => {
    const { page, state } = setup();
    const a = asAny(page.previewCarePlan({ species: ["apple"] }));
    const b = asAny(page.previewCarePlan({ species: ["apple"] }));
    expect(a.planVersion).toBe(b.planVersion);
    const cur = state.currentPlanVersion({ rules, scope: { species: ["apple"] } });
    expect(cur).toEqual({ ok: true, planVersion: a.planVersion });
  });

  it("scopes by species and task type", () => {
    const { page } = setup();
    const r = asAny(page.previewCarePlan({ species: ["apple"], taskTypes: ["pruning"] }));
    expect(r.proposed.length).toBeGreaterThan(0);
    for (const p of r.proposed) expect(p.type).toBe("pruning");
  });

  it.each([
    [{ plantIds: ["nope"] }, "unknown-plant"],
    [{ species: ["banana"] }, "invalid-input"],
    [{ taskTypes: ["x"] }, "invalid-input"],
    [{ from: "2026-02-30" }, "invalid-date"],
    [{ from: "2026-09-01", to: "2026-08-01" }, "invalid-date"],
    [{ plantIds: [] }, "invalid-input"],
    [{ extra: true }, "invalid-input"],
  ])("refuses bad arguments %j", (args, reason) => {
    const { page } = setup();
    expect(page.previewCarePlan(args)).toMatchObject({ ok: false, reason });
  });
});

describe("add_plant (AC: resolves group or unmapped; refusals change nothing)", () => {
  it("adds a mapped plant with its variety group", () => {
    const { page, garden } = setup();
    const r = asAny(
      page.addPlant({
        bedId: "bed-orchard",
        species: "apple",
        variety: "Melba",
        plantedYear: 2020,
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.plant).toMatchObject({ species: "apple", variety: "Melba", varietyGroup: "summer" });
    expect(r.note).toBeUndefined();
    expect(garden().plants.some((p) => p.id === r.plant.id)).toBe(true);
  });

  it("reports unmapped for an unknown cultivar and when no variety is given", () => {
    const { page } = setup();
    const a = asAny(
      page.addPlant({ bedId: "bed-orchard", species: "apple", variety: "Zzz", plantedYear: 2020 }),
    );
    expect(a.plant.varietyGroup).toBe("unmapped");
    expect(a.note).toMatch(/not in the variety list/);
    const b = asAny(page.addPlant({ bedId: "bed-orchard", species: "pear", plantedYear: 2019 }));
    expect(b.plant.varietyGroup).toBe("unmapped");
  });

  it.each([
    [{ bedId: "bed-nope", species: "apple", plantedYear: 2020 }, "unknown-bed", "bedId"],
    [{ bedId: "bed-orchard", species: "banana", plantedYear: 2020 }, "unknown-species", "species"],
    [{ bedId: "bed-orchard", species: "apple", plantedYear: 2999 }, "invalid-input", "plantedYear"],
    [{ bedId: "bed-orchard", species: "apple", plantedYear: 2030 }, "invalid-input", "plantedYear"],
    [
      { bedId: "bed-orchard", species: "apple", plantedYear: 2020, quantity: 0 },
      "invalid-input",
      "quantity",
    ],
    [{ species: "apple", plantedYear: 2020 }, "invalid-input", "bedId"],
    [
      { bedId: "bed-orchard", species: "apple", plantedYear: 2020, junk: 1 },
      "invalid-input",
      "junk",
    ],
  ])("refuses %j and changes nothing", (args, reason, field) => {
    const { page, garden } = setup();
    const before = JSON.stringify(garden());
    expect(page.addPlant(args)).toMatchObject({ ok: false, reason, field });
    expect(JSON.stringify(garden())).toBe(before);
  });
});

describe("complete_task / reschedule_task", () => {
  it("completes a task and materialises the next occurrence of a recurring one", () => {
    const { page, garden } = setup();
    const recurring = garden().tasks.find((t) => t.recurrence !== null && t.status === "open")!;
    const r = asAny(page.completeTask({ taskId: recurring.id }));
    expect(r.ok).toBe(true);
    expect(r.task).toMatchObject({ id: recurring.id, status: "done", completedOn: TODAY });
    expect(r.next).toMatchObject({ status: "open", title: recurring.title });
    expect(r.next.dueDate > recurring.dueDate).toBe(true);
  });

  it("completing a done task again is a no-op", () => {
    const { page, garden } = setup();
    const oneOff = garden().tasks.find((t) => t.recurrence === null && t.status === "open")!;
    page.completeTask({ taskId: oneOff.id });
    const before = JSON.stringify(garden());
    expect(page.completeTask({ taskId: oneOff.id })).toMatchObject({ ok: true, alreadyDone: true });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("reschedules one open task", () => {
    const { page, garden } = setup();
    const t = garden().tasks.find((x) => x.status === "open")!;
    const r = asAny(page.rescheduleTask({ taskId: t.id, date: "2026-09-01" }));
    expect(r).toMatchObject({ ok: true, task: { id: t.id, dueDate: "2026-09-01" } });
    expect(garden().tasks.find((x) => x.id === t.id)!.dueDate).toBe("2026-09-01");
  });

  it.each([
    [() => ({ taskId: "task-nope" }), "complete", "not-found"],
    [() => ({ taskId: "task-nope", date: "2026-09-01" }), "reschedule", "not-found"],
    [() => ({ taskId: "OPEN", date: "2026-02-30" }), "reschedule", "invalid-date"],
    [() => ({ taskId: "OPEN", date: "tomorrow" }), "reschedule", "invalid-date"],
    [() => ({ taskId: "OPEN", date: "3000-01-01" }), "reschedule", "invalid-date"],
    [() => ({ taskId: "OPEN" }), "reschedule", "invalid-input"],
    [() => ({}), "complete", "invalid-input"],
    [() => ({ taskId: "OPEN", extra: 1 }), "complete", "invalid-input"],
  ])("refuses bad input without changing anything (%#)", (args, which, reason) => {
    const { page, garden } = setup();
    const open = garden().tasks.find((t) => t.status === "open")!;
    const input = JSON.parse(JSON.stringify(args()).replace('"OPEN"', JSON.stringify(open.id)));
    const before = JSON.stringify(garden());
    const out = which === "complete" ? page.completeTask(input) : page.rescheduleTask(input);
    expect(out).toMatchObject({ ok: false, reason });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("refuses to reschedule a done task", () => {
    const { page, garden } = setup();
    const t = garden().tasks.find((x) => x.status === "open" && x.recurrence === null)!;
    page.completeTask({ taskId: t.id });
    expect(page.rescheduleTask({ taskId: t.id, date: "2026-09-01" })).toMatchObject({
      ok: false,
      reason: "task-done",
    });
  });
});

describe("apply_care_plan (irreversible)", () => {
  const preview = (page: ReturnType<typeof setup>["page"], scope: object = {}) =>
    asAny(page.previewCarePlan(scope));

  it("previews and applies a plan whose period was clamped to 12 months (AI-18)", () => {
    const { page, garden } = setup();
    const p = preview(page, { to: "2028-12-31" });
    expect(p.ok).toBe(true);
    expect(p.warnings.some((w: string) => w.startsWith("scope-clamped"))).toBe(true);
    const r = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    expect(r.ok).toBe(true);
    expect(r.createdCount).toBe(p.proposedCount);
    expect(garden().tasks.filter((t) => t.proposalId !== null).length).toBe(p.proposedCount);
  });

  it("previews and applies a plan that crosses the year (AI-18)", () => {
    const { page } = setup();
    const p = preview(page, { to: "2027-04-30" });
    expect(p.proposed.some((x: Any) => x.dueDate.startsWith("2027"))).toBe(true);
    expect(asAny(page.applyCarePlan({ planVersion: p.planVersion })).ok).toBe(true);
  });

  it("creates every proposal as a task with recurrence, reason, source and notice", () => {
    const { page, garden } = setup();
    const p = preview(page);
    const r = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    expect(r.ok).toBe(true);
    expect(r.createdCount).toBe(p.proposedCount);
    const created = garden().tasks.filter((t) => t.proposalId !== null);
    expect(created.length).toBe(p.proposedCount);
    const withRecurrence = created.filter((t) => t.recurrence !== null);
    expect(withRecurrence.length).toBeGreaterThan(0);
    for (const t of created) {
      expect(t.notes).toMatch(/Source: /);
      expect(t.notes!.length).toBeGreaterThan(40);
      expect(t.ruleId).not.toBeNull();
    }
    const spray = created.filter((t) => t.type === "spraying");
    for (const t of spray) expect(t.notes).toContain(SPRAYING_LABEL_NOTICE.en);
    expect(spray.length).toBeGreaterThan(0);
  });

  it("refuses an unknown planVersion without writing", () => {
    const { page, garden } = setup();
    const before = JSON.stringify(garden());
    expect(page.applyCarePlan({ planVersion: "pv1-00000000000000" })).toMatchObject({
      ok: false,
      reason: "unknown-plan",
    });
    expect(page.applyCarePlan({ planVersion: "garbage" })).toMatchObject({
      ok: false,
      reason: "invalid-input",
    });
    expect(page.applyCarePlan({})).toMatchObject({ ok: false, reason: "invalid-input" });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("refuses a stale planVersion without writing (garden changed)", () => {
    const { page, garden } = setup();
    const p = preview(page);
    page.addPlant({ bedId: "bed-orchard", species: "apple", variety: "Melba", plantedYear: 2020 });
    const before = JSON.stringify(garden());
    expect(page.applyCarePlan({ planVersion: p.planVersion })).toMatchObject({
      ok: false,
      reason: "stale-plan",
      field: "planVersion",
    });
    expect(page.reviewApplyCarePlan({ planVersion: p.planVersion })).toMatchObject({
      ok: false,
      reason: "stale-plan",
    });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("refuses a stale planVersion when the date moved on", () => {
    const { page, garden, now } = setup();
    const p = preview(page);
    now.value = "2026-06-11";
    const before = JSON.stringify(garden());
    expect(page.applyCarePlan({ planVersion: p.planVersion })).toMatchObject({
      reason: "stale-plan",
    });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("applying the same planVersion twice creates no duplicates", () => {
    const { page, garden } = setup();
    const p = preview(page);
    const first = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    const afterFirst = JSON.stringify(garden());
    const second = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    expect(second).toMatchObject({ ok: true, createdCount: 0, alreadyApplied: first.createdCount });
    expect(JSON.stringify(garden())).toBe(afterFirst);
    expect(new Set(garden().tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : []))).size).toBe(
      first.createdCount,
    );
  });

  it("selectedProposalIds limits what is created", () => {
    const { page, garden } = setup();
    const p = preview(page);
    expect(p.proposed.length).toBeGreaterThan(2);
    const pick = [p.proposed[0].proposalId, p.proposed[2].proposalId];
    const r = asAny(page.applyCarePlan({ planVersion: p.planVersion, selectedProposalIds: pick }));
    expect(r.createdCount).toBe(2);
    expect(
      garden()
        .tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : []))
        .sort(),
    ).toEqual([...pick].sort());
  });

  it("refuses an unknown proposal id and writes nothing, even beside valid ones", () => {
    const { page, garden } = setup();
    const p = preview(page);
    const before = JSON.stringify(garden());
    const out = page.applyCarePlan({
      planVersion: p.planVersion,
      selectedProposalIds: [p.proposed[0].proposalId, "apple.nope@plant-x@2026-07-01"],
    });
    expect(out).toMatchObject({ ok: false, reason: "unknown-proposal" });
    expect(
      page.applyCarePlan({ planVersion: p.planVersion, selectedProposalIds: [] }),
    ).toMatchObject({
      ok: false,
      reason: "invalid-input",
    });
    expect(JSON.stringify(garden())).toBe(before);
  });

  it("review lists exactly the tasks apply creates and changes nothing", () => {
    const { page, garden } = setup();
    const p = preview(page);
    const before = JSON.stringify(garden());
    const rev = asAny(page.reviewApplyCarePlan({ planVersion: p.planVersion }));
    expect(JSON.stringify(garden())).toBe(before);
    expect(rev.count).toBe(p.proposedCount);
    // The confirmation dialog shows why each task is added.
    for (const t of rev.tasks) expect(t.reason).not.toBe("");
    const r = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    expect(r.tasks.map((t: Any) => t.title).sort()).toEqual(
      rev.tasks.map((t: Any) => t.title).sort(),
    );
  });

  it("forgets the oldest remembered plans", () => {
    const { page } = setup();
    const first = preview(page, { species: ["apple"] });
    for (let i = 0; i < MAX_REMEMBERED_PLANS; i++) {
      preview(page, { from: `2026-07-${String(i + 1).padStart(2, "0")}` });
    }
    expect(page.applyCarePlan({ planVersion: first.planVersion })).toMatchObject({
      reason: "unknown-plan",
    });
  });
});

describe("no method throws", () => {
  it("survives hostile input", () => {
    const { page } = setup();
    const bad = [null, undefined, 1, "x", [], { __proto__: null }, { a: { b: 1 } }];
    for (const input of bad) {
      for (const fn of [
        page.listCareRules,
        page.previewCarePlan,
        page.addPlant,
        page.completeTask,
        page.rescheduleTask,
        page.reviewApplyCarePlan,
        page.applyCarePlan,
      ]) {
        expect(() => fn(input)).not.toThrow();
        expect(fn(input)).toHaveProperty("ok");
      }
    }
  });
});

describe("result cap at extreme garden sizes", () => {
  const fill = (state: ReturnType<typeof setup>["state"], target: number) => {
    const species = ["apple", "tomato", "pear", "cucumber", "carrot", "raspberry"];
    for (let i = 0; state.getState().garden.plants.length < target; i++) {
      const r = state.addPlant({
        species: species[i % species.length],
        variety: i % 3 === 0 ? "Unknown cultivar" : null,
        plantedYear: 2020,
        bedId: "bed-orchard",
      });
      if (!r.ok) throw new Error(JSON.stringify(r));
    }
  };

  it.each([60, 100])("preview and state stay under the cap with %i plants", (n) => {
    const { page, state } = setup();
    fill(state, n);
    const p = asAny(page.previewCarePlan({}));
    expect(p.ok).toBe(true);
    expect(p.planVersion).toMatch(/^pv1-/);
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(p.proposedCount).toBeGreaterThan(0);
    expect(p.skippedCount).toBe(
      Object.values(p.skippedByReason as Record<string, number>).reduce((a, b) => a + b, 0),
    );
    expect(JSON.stringify(asAny(page.getGardenState())).length).toBeLessThanOrEqual(
      MAX_RESULT_CHARS,
    );
    expect(JSON.stringify(asAny(page.listCareRules({}))).length).toBeLessThanOrEqual(
      MAX_RESULT_CHARS,
    );
  });

  it("the demo refuses more than its plant maximum", () => {
    const { page, state } = setup();
    fill(state, 100);
    expect(
      page.addPlant({ bedId: "bed-orchard", species: "apple", plantedYear: 2020 }),
    ).toMatchObject({ ok: false, reason: "limit-exceeded" });
  });

  it("a plan over the batch limit is refused cleanly; a selection or narrower scope applies", () => {
    const { page, state, garden } = setup();
    fill(state, 100);
    const p = asAny(page.previewCarePlan({}));
    expect(p.proposedCount).toBeGreaterThan(200);
    const before = JSON.stringify(garden());
    expect(page.applyCarePlan({ planVersion: p.planVersion })).toMatchObject({
      ok: false,
      reason: "limit-exceeded",
    });
    expect(page.reviewApplyCarePlan({ planVersion: p.planVersion })).toMatchObject({ ok: false });
    expect(JSON.stringify(garden())).toBe(before);
    const pick = p.proposed.slice(0, 5).map((x: Any) => x.proposalId);
    expect(
      page.applyCarePlan({ planVersion: p.planVersion, selectedProposalIds: pick }),
    ).toMatchObject({ ok: true, createdCount: 5 });
  });

  it("apply works from a trimmed preview: the full plan is kept", () => {
    const { page, state, garden } = setup();
    fill(state, 100);
    const p = asAny(page.previewCarePlan({ taskTypes: ["pruning"] }));
    const r = asAny(page.applyCarePlan({ planVersion: p.planVersion }));
    expect(r.ok).toBe(true);
    expect(r.createdCount).toBe(p.proposedCount);
    expect(garden().tasks.filter((t) => t.proposalId).length).toBe(p.proposedCount);
  });
});

describe("partial apply", () => {
  it("the original planVersion is stale afterwards; a re-preview works", () => {
    const { page, garden } = setup();
    const p = asAny(page.previewCarePlan({}));
    const pick = [p.proposed[0].proposalId];
    expect(
      page.applyCarePlan({ planVersion: p.planVersion, selectedProposalIds: pick }),
    ).toMatchObject({
      ok: true,
      createdCount: 1,
    });
    const rest = page.applyCarePlan({ planVersion: p.planVersion });
    expect(rest).toMatchObject({ ok: false, reason: "stale-plan" });
    const again = asAny(page.previewCarePlan({}));
    expect(again.planVersion).not.toBe(p.planVersion);
    expect(again.proposedCount).toBe(p.proposedCount - 1);
    const done = asAny(page.applyCarePlan({ planVersion: again.planVersion }));
    expect(done.createdCount).toBe(again.proposedCount);
    expect(garden().tasks.filter((t) => t.proposalId).length).toBe(p.proposedCount);
  });
});

describe("plan table feed (AW-33)", () => {
  const preview = (page: ReturnType<typeof setup>["page"]) => asAny(page.previewCarePlan({}));

  it("has no review before a preview, then mirrors reviewApplyCarePlan with source links", () => {
    const { page } = setup();
    expect(page.latestPlanReview()).toBeNull();
    const p = preview(page);
    const latest = asAny(page.latestPlanReview());
    expect(latest).toEqual(page.reviewApplyCarePlan({ planVersion: p.planVersion }));
    expect(latest.tasks.length).toBe(p.proposedCount);
    for (const task of latest.tasks) expect(task.sourceUrl).toMatch(/^https?:\/\//);
  });

  it("notifies listeners only after a successful preview, until stopped", () => {
    const { page } = setup();
    let calls = 0;
    const stop = page.onPreview(() => calls++);
    preview(page);
    page.previewCarePlan({ from: "nope" });
    expect(calls).toBe(1);
    stop();
    preview(page);
    expect(calls).toBe(1);
  });

  it("a throwing listener does not break the preview", () => {
    const { page } = setup();
    page.onPreview(() => {
      throw new Error("boom");
    });
    expect(asAny(page.previewCarePlan({})).ok).toBe(true);
  });
});

describe("plan table over the batch limit (AW-33)", () => {
  it("latestPlanReview reports the plan size and the limit", () => {
    const made = makeState();
    const page = createGardenPage({ state: made.state, rules, varieties });
    for (let i = 0; i < 100; i++) {
      made.state.addPlant({
        bedId: "bed-orchard",
        species: "apple",
        variety: null,
        plantedYear: 2020,
        quantity: 1,
      });
    }
    const p = asAny(page.previewCarePlan({}));
    expect(p.proposedCount).toBeGreaterThan(200);
    expect(page.latestPlanReview()).toMatchObject({
      ok: false,
      reason: "limit-exceeded",
      planSize: p.proposedCount,
      limit: 200,
    });
  });
});
