import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getState: vi.fn(), careRules: vi.fn() }));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.getState }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: h.careRules }));

import { ASSISTANT_HANDLERS } from "./handlers";
import { ASSISTANT_TOOLS } from "./tools";

beforeEach(() => {
  h.getState.mockReset();
  h.careRules.mockReset();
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

  it("the registry lists exactly get_garden_state and list_care_rules, each with a handler", () => {
    expect(Object.keys(ASSISTANT_HANDLERS).sort()).toEqual(["get_garden_state", "list_care_rules"]);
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
