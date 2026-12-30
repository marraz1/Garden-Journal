import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getState: vi.fn() }));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.getState }));

import { ASSISTANT_HANDLERS } from "./handlers";
import { ASSISTANT_TOOLS } from "./tools";

beforeEach(() => h.getState.mockReset());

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
});
