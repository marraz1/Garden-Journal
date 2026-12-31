import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getState: vi.fn(),
  careRules: vi.fn(),
  reschedule: vi.fn(),
  suggest: vi.fn(),
  accept: vi.fn(),
}));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.getState }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: h.careRules }));
vi.mock("@/actions/tasks", () => ({ rescheduleTask: h.reschedule }));
vi.mock("@/actions/care-plan", () => ({
  suggestCarePlan: h.suggest,
  acceptCarePlanReport: h.accept,
}));

import type { CarePlanSuggestion } from "@/lib/care/app-plan";
import { ASSISTANT_HANDLERS } from "./handlers";
import { ASSISTANT_TOOLS } from "./tools";

beforeEach(() => {
  h.getState.mockReset();
  h.careRules.mockReset();
  h.reschedule.mockReset();
  h.suggest.mockReset();
  h.accept.mockReset();
});

describe("assistant tool handlers", () => {
  it("every implemented tool has a handler, and every handler belongs to an implemented tool", () => {
    const implemented = ASSISTANT_TOOLS.filter((t) => t.implemented)
      .map((t) => t.name)
      .sort();
    expect(Object.keys(ASSISTANT_HANDLERS).sort()).toEqual(implemented);
  });

  it("only registry tools have handlers (no typo that the engine would silently drop)", () => {
    const names = new Set(ASSISTANT_TOOLS.map((t) => t.name));
    for (const name of Object.keys(ASSISTANT_HANDLERS)) expect(names.has(name), name).toBe(true);
  });

  it("every tool that changes data and takes a list sets batchArg, so a batch always asks", () => {
    for (const tool of ASSISTANT_TOOLS.filter((t) => t.implemented && t.effect !== "read")) {
      const props = (ASSISTANT_HANDLERS[tool.name].inputSchema.properties ?? {}) as Record<
        string,
        { type?: string }
      >;
      const lists = Object.entries(props).filter(([, p]) => p.type === "array");
      if (lists.length > 0) {
        expect(tool.batchArg ?? tool.alwaysConfirm, tool.name).toBeTruthy();
        if (tool.batchArg) expect(props[tool.batchArg]?.type, tool.name).toBe("array");
      }
    }
  });

  it("get_garden_state takes no arguments from the model and reads the app's active garden", async () => {
    const result = { ok: true as const, data: { today: "2026-12-30" } };
    h.getState.mockResolvedValue(result);
    const handler = ASSISTANT_HANDLERS.get_garden_state;
    expect(handler.inputSchema).toMatchObject({ type: "object", properties: {} });
    // A garden id smuggled in by the model is ignored.
    expect(await handler.execute({ gardenId: "other" }, { gardenId: "g1" })).toBe(result);
    expect(h.getState).toHaveBeenCalledWith("g1");
  });

  it("passes a failure through as a result, not an exception", async () => {
    h.getState.mockResolvedValue({ ok: false, error: "notFound" });
    expect(await ASSISTANT_HANDLERS.get_garden_state.execute({}, { gardenId: "g1" })).toEqual({
      ok: false,
      error: "notFound",
    });
  });

  it("reschedule_task is a confirmed write tool with a handler and card labels", () => {
    const tool = ASSISTANT_TOOLS.find((t) => t.name === "reschedule_task");
    expect(tool).toMatchObject({
      implemented: true,
      action: "editContent",
      effect: "irreversible",
    });
    // One task, no list: no batchArg is needed, and the switch decides whether to ask.
    expect(tool?.batchArg).toBeUndefined();
    expect(Object.keys(ASSISTANT_HANDLERS)).toContain("reschedule_task");
  });

  it("reschedule_task passes only taskId and dueDate; the model cannot choose a garden", async () => {
    const result = { ok: true as const, data: { id: "t1" } };
    h.reschedule.mockResolvedValue(result);
    const handler = ASSISTANT_HANDLERS.reschedule_task;
    expect(handler.inputSchema).toMatchObject({
      required: ["taskId", "dueDate"],
      additionalProperties: false,
    });
    expect(
      await handler.execute(
        { taskId: "t1", dueDate: "2026-05-09", gardenId: "x" },
        { gardenId: "g1" },
      ),
    ).toBe(result);
    expect(h.reschedule).toHaveBeenCalledWith("t1", "2026-05-09");
  });

  it("reschedule_task passes a refusal through as a result", async () => {
    h.reschedule.mockResolvedValue({ ok: false, error: "taskNotOpen" });
    expect(
      await ASSISTANT_HANDLERS.reschedule_task.execute(
        { taskId: "t1", dueDate: "2026-05-09" },
        { gardenId: "g1" },
      ),
    ).toEqual({ ok: false, error: "taskNotOpen" });
  });

  it("list_care_rules passes the model's filters and the app locale to the action", async () => {
    const result = { ok: true as const, data: { found: false } };
    h.careRules.mockResolvedValue(result);
    const args = { species: "apple", month: 4 };
    expect(
      await ASSISTANT_HANDLERS.list_care_rules.execute(args, { gardenId: "g1", locale: "en" }),
    ).toBe(result);
    expect(h.careRules).toHaveBeenCalledWith(args, "en");
  });

  it("list_care_rules schema offers species, taskType, month 1-12 and varietyGroup", () => {
    const props = (
      ASSISTANT_HANDLERS.list_care_rules.inputSchema as {
        properties: Record<string, Record<string, unknown>>;
      }
    ).properties;
    expect(Object.keys(props).sort()).toEqual(["month", "species", "taskType", "varietyGroup"]);
    expect(props.month).toMatchObject({ minimum: 1, maximum: 12 });
    expect(props.species.enum).toContain("apple");
  });
});

describe("care plan handlers (AI-19, AI-20)", () => {
  const plan: CarePlanSuggestion = {
    planVersion: "v1",
    today: "2027-01-15",
    matchedPlants: 1,
    tasks: [
      {
        proposalId: "r1@p1@2027-03-01",
        plantId: "p1",
        plantLabel: "Apple tree",
        type: "pruning",
        title: "Prune",
        dueDate: "2027-03-01",
        windowEnd: "2027-03-31",
        recurrence: null,
        recurrenceEndsAt: null,
        notice: null,
        source: { title: "LAMMC", url: "https://example.org" },
      },
    ],
  };

  it("both tools take only a period and filters: the model has no field for task ids", () => {
    for (const name of ["preview_care_plan", "apply_care_plan"]) {
      const schema = ASSISTANT_HANDLERS[name].inputSchema as {
        properties: Record<string, unknown>;
        additionalProperties: boolean;
      };
      expect(Object.keys(schema.properties).sort()).toEqual([
        "from",
        "plantIds",
        "taskTypes",
        "to",
      ]);
      expect(schema.additionalProperties).toBe(false);
    }
  });

  it("preview reads for the app's garden and hands the full plan to the chat, the model a summary", async () => {
    h.suggest.mockResolvedValue({ ok: true, data: plan });
    const onPlan = vi.fn();
    const out = await ASSISTANT_HANDLERS.preview_care_plan.execute(
      { from: "2027-03-01", to: "2027-03-31" },
      { gardenId: "g1", locale: "en", canEdit: true, onPlan },
    );
    expect(h.suggest).toHaveBeenCalledWith("g1", "en", { from: "2027-03-01", to: "2027-03-31" });
    expect(onPlan).toHaveBeenCalledWith(plan, { from: "2027-03-01", to: "2027-03-31" });
    expect(out).toMatchObject({ ok: true, data: { taskCount: 1 } });
    expect(JSON.stringify(out)).not.toContain("r1@p1");
  });

  it("preview with no arguments asks for no filters; a failure passes through", async () => {
    h.suggest.mockResolvedValue({ ok: false, error: "planFiltersInvalid" });
    expect(await ASSISTANT_HANDLERS.preview_care_plan.execute({}, { gardenId: "g1" })).toEqual({
      ok: false,
      error: "planFiltersInvalid",
    });
    expect(h.suggest).toHaveBeenCalledWith("g1", undefined, undefined);
  });

  it("apply without an approved review saves nothing, whatever the model sent", async () => {
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute(
      { proposalIds: ["r1@p1@2027-03-01"], approval: { ids: ["x"] } },
      { gardenId: "g1" },
    );
    expect(out).toEqual({ ok: false, error: "reviewRequired" });
    expect(h.accept).not.toHaveBeenCalled();
    expect(h.suggest).not.toHaveBeenCalled();
  });

  it("apply without a review because the plan could not be built reports that reason", async () => {
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute(
      {},
      { gardenId: "g1", reviewError: "planFiltersInvalid" },
    );
    expect(out).toEqual({ ok: false, error: "planFiltersInvalid" });
    expect(h.accept).not.toHaveBeenCalled();
  });

  it("apply saves exactly the approved ids, ignoring the model's arguments", async () => {
    h.accept.mockResolvedValue({
      ok: true,
      data: {
        created: 1,
        alreadyAdded: 0,
        createdTasks: [{ taskId: "t1", proposalId: "r1@p1@2027-03-01" }],
      },
    });
    const onSaved = vi.fn();
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute(
      { from: "2030-01-01" },
      {
        gardenId: "g1",
        locale: "lt",
        onSaved,
        approval: { plan, filters: undefined, ids: ["r1@p1@2027-03-01"] },
      },
    );
    expect(h.accept).toHaveBeenCalledWith("g1", {
      planVersion: "v1",
      proposalIds: ["r1@p1@2027-03-01"],
      filters: undefined,
      locale: "lt",
    });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ created: 1 }));
    expect(out).toMatchObject({ ok: true, data: { saved: 1, taskListPath: "/tasks" } });
  });

  it("a stale plan on the first call is a failure and nothing is reported as saved", async () => {
    h.accept.mockResolvedValue({ ok: false, error: "planStale" });
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute(
      {},
      { gardenId: "g1", approval: { plan, filters: undefined, ids: ["r1@p1@2027-03-01"] } },
    );
    expect(out).toEqual({ ok: false, error: "planStale" });
  });
});
