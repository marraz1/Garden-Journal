import { describe, expect, it, vi } from "vitest";
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";
import { MAX_ACCEPT_PER_CALL } from "@/lib/care/app-plan";
import {
  ACCEPT_CHUNK,
  MODEL_PLAN_ROWS,
  chunkIds,
  emptyReason,
  modelPlanSummary,
  modelSavedSummary,
  saveSelection,
  showsYear,
  taskListPath,
  type SaveDeps,
} from "./care-review";

/** AI-20: the pure rules of reviewing and saving a care plan. No network, no database. */

function task(i: number, extra: Partial<SuggestedTask> = {}): SuggestedTask {
  const id = String(i).padStart(4, "0");
  return {
    proposalId: `rule${id}@plant1@2027-03-01`,
    plantId: "plant1",
    plantLabel: "Apple tree",
    type: "pruning",
    title: `Prune ${id}`,
    dueDate: "2027-03-01",
    windowEnd: "2027-03-31",
    recurrence: null,
    recurrenceEndsAt: null,
    notice: null,
    source: { title: "LAMMC", url: "https://example.org/lammc" },
    ...extra,
  };
}
function plan(n: number, version = "v1", matchedPlants = 1): CarePlanSuggestion {
  return {
    planVersion: version,
    today: "2027-01-15",
    matchedPlants,
    tasks: Array.from({ length: n }, (_, i) => task(i)),
  };
}

describe("constants and helpers", () => {
  it("the chunk size is the server's cap per call", () => {
    expect(ACCEPT_CHUNK).toBe(MAX_ACCEPT_PER_CALL);
  });

  it("splits a selection into chunks of at most 100, keeping every id once and in order", () => {
    const ids = Array.from({ length: 250 }, (_, i) => `id${i}`);
    const chunks = chunkIds(ids);
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunks.flat()).toEqual(ids);
    expect(chunkIds([])).toEqual([]);
    expect(chunkIds(ids.slice(0, 100))).toHaveLength(1);
    expect(chunkIds(ids.slice(0, 101)).map((c) => c.length)).toEqual([100, 1]);
  });

  it("explains an empty plan: no matching plants, or nothing to do in that period", () => {
    expect(emptyReason(plan(0, "v", 0))).toBe("noPlants");
    expect(emptyReason(plan(0, "v", 3))).toBe("nothingToDo");
    expect(emptyReason(plan(2))).toBeNull();
  });

  it("the task list path follows the locale prefix rule (lt unprefixed, en prefixed)", () => {
    expect(taskListPath("lt")).toBe("/tasks");
    expect(taskListPath("en")).toBe("/en/tasks");
  });
});

describe("what the model reads", () => {
  it("a plan is summarised with counts and a bounded list, and an editor is told to show the card", () => {
    const s = modelPlanSummary(plan(200), true);
    expect(s.taskCount).toBe(200);
    expect(s.tasks).toHaveLength(MODEL_PLAN_ROWS);
    expect(s.omitted).toBe(200 - MODEL_PLAN_ROWS);
    expect(s.note).toMatch(/call apply_care_plan/);
    expect(s.note).toMatch(/NOT seen/);
    // no ids of proposals reach the model: it must never be able to choose what is saved
    expect(JSON.stringify(s)).not.toMatch(/proposalId|rule0000@/);
  });

  it("flags a spraying row without carrying any product or dose text", () => {
    const p = { ...plan(1), tasks: [task(0, { notice: "Follow the label" })] };
    expect(modelPlanSummary(p, true).tasks[0].sprayingNotice).toBe(true);
    expect(JSON.stringify(modelPlanSummary(p, true))).not.toMatch(/Follow the label/);
  });

  it("a viewer is not told to save; an empty plan carries its reason", () => {
    expect(modelPlanSummary(plan(3), false).note).toMatch(/only view/);
    const empty = modelPlanSummary(plan(0, "v", 0), true);
    expect(empty.empty).toBe("noPlants");
    expect(empty.note).toMatch(/empty/);
  });

  it("a save summary says where the task list is and not to list the tasks again", () => {
    const s = modelSavedSummary(
      {
        created: 2,
        alreadyAdded: 0,
        notSaved: 0,
        rows: [
          { taskId: "t1", proposalId: "p1", title: "A", dueDate: "2027-03-01", plantLabel: "X" },
        ],
      },
      "/tasks",
    );
    expect(s).toMatchObject({ saved: 2, notSaved: 0, taskListPath: "/tasks" });
    expect(s.note).toMatch(/do not list them again/);
  });
});

/** A fake server: tracks the garden's version, which changes after every save. */
function fakeServer(initial: CarePlanSuggestion, opts: { failOnCall?: number } = {}) {
  let remaining = [...initial.tasks];
  let version = 1;
  let calls = 0;
  const acceptCalls: { planVersion: string; proposalIds: string[] }[] = [];
  const deps: SaveDeps = {
    suggest: vi.fn(async () => ({
      ok: true as const,
      data: { ...initial, planVersion: `v${version}`, tasks: [...remaining] },
    })),
    accept: vi.fn(async (sel) => {
      calls++;
      acceptCalls.push({ planVersion: sel.planVersion, proposalIds: sel.proposalIds });
      if (opts.failOnCall === calls) return { ok: false as const, error: "generic" };
      if (sel.planVersion !== `v${version}`) return { ok: false as const, error: "planStale" };
      if (sel.proposalIds.length > MAX_ACCEPT_PER_CALL)
        return { ok: false as const, error: "selectionTooLarge" };
      remaining = remaining.filter((t) => !sel.proposalIds.includes(t.proposalId));
      version++; // saving changes the plan version
      return {
        ok: true as const,
        data: {
          created: sel.proposalIds.length,
          alreadyAdded: 0,
          createdTasks: sel.proposalIds.map((p: string) => ({
            taskId: `task-${p}`,
            proposalId: p,
          })),
        },
      };
    }),
  };
  return {
    deps,
    acceptCalls,
    bump: () => version++,
    drop: (ids: string[]) => (remaining = remaining.filter((t) => !ids.includes(t.proposalId))),
  };
}

describe("saveSelection", () => {
  it("saves only the ids it is given, with the plan version the user reviewed", async () => {
    const shown = { ...plan(5), planVersion: "v1" };
    const server = fakeServer(shown);
    const picked = [shown.tasks[1].proposalId, shown.tasks[3].proposalId];
    const out = await saveSelection({ plan: shown, filters: undefined, ids: picked }, server.deps);
    expect(out.ok).toBe(true);
    expect(server.acceptCalls).toEqual([{ planVersion: "v1", proposalIds: picked }]);
    expect(out.saved.created).toBe(2);
    expect(out.saved.rows.map((r) => r.title)).toEqual(["Prune 0001", "Prune 0003"]);
  });

  it("saves a plan of more than 100 tasks in chunks without losing any selected task", async () => {
    const shown = { ...plan(250), planVersion: "v1" };
    const server = fakeServer(shown);
    const ids = shown.tasks.map((t) => t.proposalId);
    const out = await saveSelection({ plan: shown, filters: undefined, ids }, server.deps);
    expect(out.ok).toBe(true);
    expect(server.acceptCalls.map((c) => c.proposalIds.length)).toEqual([100, 100, 50]);
    // the first chunk carries the reviewed version; the later ones the new version after each save
    expect(server.acceptCalls.map((c) => c.planVersion)).toEqual(["v1", "v2", "v3"]);
    expect(out.saved.created).toBe(250);
    expect(out.saved.notSaved).toBe(0);
    expect(new Set(out.saved.rows.map((r) => r.proposalId))).toEqual(new Set(ids));
  });

  it("exactly 100 is one call, 101 is two", async () => {
    for (const [n, calls] of [
      [100, 1],
      [101, 2],
    ] as const) {
      const shown = plan(n);
      const server = fakeServer(shown);
      const out = await saveSelection(
        { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
        server.deps,
      );
      expect(out.saved.created).toBe(n);
      expect(server.acceptCalls).toHaveLength(calls);
    }
  });

  it("a garden that changed after the preview saves nothing (first call refused as stale)", async () => {
    const shown = plan(120);
    const server = fakeServer(shown);
    server.bump(); // someone changed the garden after the card was drawn
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out).toMatchObject({ ok: false, error: "planStale" });
    expect(out.saved.created).toBe(0);
    expect(out.saved.rows).toEqual([]);
    expect(server.acceptCalls).toHaveLength(1); // the second chunk is never tried
    expect(out.saved.notSaved).toBe(120);
  });

  it("a failure part-way reports what was saved and counts the rest as not saved", async () => {
    const shown = plan(250);
    const server = fakeServer(shown, { failOnCall: 2 });
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out).toMatchObject({ ok: false, error: "generic" });
    expect(out.saved.created).toBe(100);
    expect(out.saved.notSaved).toBe(150);
    expect(out.saved.created + out.saved.notSaved).toBe(250);
  });

  it("a proposal that left the plan between chunks is reported, not silently dropped", async () => {
    const shown = plan(150);
    const server = fakeServer(shown);
    const gone = [shown.tasks[120].proposalId, shown.tasks[121].proposalId];
    let first = true;
    const accept = server.deps.accept;
    server.deps.accept = async (sel) => {
      const r = await accept(sel);
      if (first) {
        first = false;
        server.drop(gone); // someone else added them while we were saving the first chunk
      }
      return r;
    };
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out.ok).toBe(true);
    expect(out.saved.created).toBe(148);
    expect(out.saved.notSaved).toBe(2);
    expect(out.saved.created + out.saved.notSaved).toBe(150);
  });

  it("the garden changing between two of our own chunks is retried with the new version", async () => {
    const shown = plan(150);
    const server = fakeServer(shown);
    let first = true;
    const accept = server.deps.accept;
    server.deps.accept = async (sel) => {
      const r = await accept(sel);
      if (first) {
        first = false;
        server.bump(); // an unrelated change after chunk 1
      }
      return r;
    };
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out.ok).toBe(true);
    expect(out.saved.created).toBe(150);
  });

  it("refuses an empty selection and ids that were not on the card, calling nothing", async () => {
    const shown = plan(3);
    const server = fakeServer(shown);
    expect(
      await saveSelection({ plan: shown, filters: undefined, ids: [] }, server.deps),
    ).toMatchObject({
      ok: false,
      error: "selectionEmpty",
    });
    expect(
      await saveSelection(
        { plan: shown, filters: undefined, ids: ["made-up@p@2027-01-01"] },
        server.deps,
      ),
    ).toMatchObject({ ok: false, error: "selectionInvalid" });
    expect(server.deps.accept).not.toHaveBeenCalled();
  });

  it("de-duplicates ids and passes the filters of the preview to every call", async () => {
    const shown = plan(2);
    const filters = { from: "2027-03-01", to: "2027-03-31" };
    const server = fakeServer(shown);
    const id = shown.tasks[0].proposalId;
    await saveSelection({ plan: shown, filters, ids: [id, id] }, server.deps);
    expect(server.deps.accept).toHaveBeenCalledWith({
      planVersion: "v1",
      proposalIds: [id],
      filters,
    });
  });
});

describe("later-chunk retry (AI-20 QA)", () => {
  it("a plan version that moves between the re-read and the save of a later chunk is retried", async () => {
    const shown = plan(150);
    const server = fakeServer(shown);
    let suggestCalls = 0;
    const suggest = server.deps.suggest;
    server.deps.suggest = async (f) => {
      const r = await suggest(f);
      suggestCalls++;
      if (suggestCalls === 1) server.bump(); // the version we just read is already old when we save
      return r;
    };
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out.ok).toBe(true);
    expect(out.saved.created).toBe(150);
    // chunk 1, chunk 2 refused as stale, chunk 2 again with the re-read version
    expect(server.acceptCalls.map((c) => c.proposalIds.length)).toEqual([100, 50, 50]);
    expect(suggestCalls).toBe(2);
  });

  it("saves nothing when even the first chunk is already stale", async () => {
    const shown = plan(150);
    const server = fakeServer(shown);
    const suggest = server.deps.suggest;
    server.deps.suggest = async (f) => {
      const r = await suggest(f);
      server.bump(); // always stale by the time we save
      return r;
    };
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    // the first chunk used the reviewed version (no re-read), so it is stale too: nothing saved
    expect(out).toMatchObject({ ok: false, error: "planStale" });
    expect(out.saved.created + out.saved.notSaved).toBe(150);
  });

  it("a later chunk that stays stale stops after two retries, keeping the first chunk", async () => {
    const shown = plan(150);
    const server = fakeServer(shown);
    let suggestCalls = 0;
    const suggest = server.deps.suggest;
    server.deps.suggest = async (f) => {
      const r = await suggest(f);
      suggestCalls++;
      server.bump();
      return r;
    };
    // chunk 1 uses the version the user reviewed, which is still current
    const out = await saveSelection(
      { plan: shown, filters: undefined, ids: shown.tasks.map((t) => t.proposalId) },
      server.deps,
    );
    expect(out).toMatchObject({ ok: false, error: "planStale" });
    expect(out.saved.created).toBe(100);
    expect(out.saved.notSaved).toBe(50);
    expect(suggestCalls).toBe(3); // the first look and two retries
  });
});

describe("empty reasons with filters, years and links (AI-20 QA)", () => {
  it("a filter that matches nothing is its own reason, never 'nothing to do in that period'", () => {
    expect(emptyReason(plan(0, "v", 3), { plantIds: ["p9"] })).toBe("filtered");
    expect(emptyReason(plan(0, "v", 3), { taskTypes: ["pruning"] })).toBe("filtered");
    // a period alone is not a plant or task type filter
    expect(emptyReason(plan(0, "v", 3), { from: "2027-03-01", to: "2027-03-31" })).toBe(
      "nothingToDo",
    );
    // no plants beats everything
    expect(emptyReason(plan(0, "v", 0), { plantIds: ["p9"] })).toBe("noPlants");
    expect(modelPlanSummary(plan(0, "v", 3), true, { taskTypes: ["pruning"] }).empty).toBe(
      "filtered",
    );
  });

  it("shows the year when dates span years or differ from the garden's year", () => {
    expect(showsYear(["2027-03-01", "2027-09-01"], "2027-01-15")).toBe(false);
    expect(showsYear(["2027-12-01", "2028-03-01"], "2027-01-15")).toBe(true);
    expect(showsYear(["2028-03-01"], "2027-01-15")).toBe(true);
    expect(showsYear(["2028-03-01"])).toBe(false);
  });

  it("no link is offered to the model when nothing new was added", () => {
    const only = { created: 0, alreadyAdded: 3, notSaved: 0, rows: [] };
    const s = modelSavedSummary(only, "/tasks");
    expect(s).not.toHaveProperty("taskListPath");
    expect(s.note).toMatch(/no link/);
  });
});
