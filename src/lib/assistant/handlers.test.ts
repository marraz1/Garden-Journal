import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getState: vi.fn(),
  careRules: vi.fn(),
  reschedule: vi.fn(),
  addPlant: vi.fn(),
  openPage: vi.fn(),
}));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.getState }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: h.careRules }));
vi.mock("@/actions/tasks", () => ({ rescheduleTask: h.reschedule }));
vi.mock("@/actions/assistant-plants", () => ({ addPlantFromAssistant: h.addPlant }));
vi.mock("@/actions/assistant-links", () => ({ openPageForAssistant: h.openPage }));

import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { ASSISTANT_HANDLERS } from "./handlers";
import { ASSISTANT_TOOLS } from "./tools";

beforeEach(() => {
  h.getState.mockReset();
  h.careRules.mockReset();
  h.reschedule.mockReset();
  h.addPlant.mockReset();
  h.openPage.mockReset();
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

  it("add_plant is a confirmed write tool with a handler, card labels and step sentences in both catalogs", () => {
    const tool = ASSISTANT_TOOLS.find((t) => t.name === "add_plant");
    expect(tool).toMatchObject({
      implemented: true,
      action: "editContent",
      effect: "irreversible",
    });
    // One plant, no list argument: the switch decides, so no batchArg.
    expect(tool?.batchArg).toBeUndefined();
    const props = Object.keys(
      (ASSISTANT_HANDLERS.add_plant.inputSchema as { properties: object }).properties,
    );
    for (const catalog of [en, lt] as unknown as Array<{
      assistant: {
        confirm: { tools: Record<string, string>; field: Record<string, string> };
        step: { tools: Record<string, Record<string, string>> };
      };
    }>) {
      expect(catalog.assistant.confirm.tools.add_plant).toBeTruthy();
      for (const key of props) expect(catalog.assistant.confirm.field[key], key).toBeTruthy();
      for (const name of ["add_plant", "open_page"]) {
        for (const state of ["running", "done", "failed", "stopped"]) {
          expect(catalog.assistant.step.tools[name][state], `${name}.${state}`).toBeTruthy();
        }
      }
    }
  });

  it("add_plant passes only the plant fields and the app's garden; the model cannot choose a garden", async () => {
    const result = { ok: true as const, data: { id: "p1" } };
    h.addPlant.mockResolvedValue(result);
    const handler = ASSISTANT_HANDLERS.add_plant;
    expect(handler.inputSchema).toMatchObject({
      required: ["bedId", "name"],
      additionalProperties: false,
    });
    expect((handler.inputSchema as { properties: object }).properties).not.toHaveProperty(
      "gardenId",
    );
    const args = { bedId: "b1", name: "Obelis", gardenId: "other" };
    expect(await handler.execute(args, { gardenId: "g1" })).toBe(result);
    expect(h.addPlant).toHaveBeenCalledWith("g1", args);
  });

  it("add_plant passes a refusal through as a result", async () => {
    h.addPlant.mockResolvedValue({ ok: false, error: "notFound" });
    expect(
      await ASSISTANT_HANDLERS.add_plant.execute(
        { bedId: "x", name: "Obelis" },
        { gardenId: "g1" },
      ),
    ).toEqual({ ok: false, error: "notFound" });
  });

  it("open_page is a read tool: the garden and the locale come from the app, kinds are the creatable ones", async () => {
    const tool = ASSISTANT_TOOLS.find((t) => t.name === "open_page");
    expect(tool).toMatchObject({ implemented: true, action: "view", effect: "read" });
    const result = { ok: true as const, data: { path: "/en/plan" } };
    h.openPage.mockResolvedValue(result);
    const args = { target: "plan", addKind: "tree" };
    expect(await ASSISTANT_HANDLERS.open_page.execute(args, { gardenId: "g1", locale: "en" })).toBe(
      result,
    );
    expect(h.openPage).toHaveBeenCalledWith("g1", args, "en");
    const props = (
      ASSISTANT_HANDLERS.open_page.inputSchema as {
        properties: Record<string, { enum?: string[] }>;
      }
    ).properties;
    expect(props.addKind.enum).toContain("tree");
    expect(props.addKind.enum).not.toContain("lawn");
    expect(props).not.toHaveProperty("gardenId");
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
