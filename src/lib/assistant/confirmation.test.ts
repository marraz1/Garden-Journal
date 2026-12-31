import { describe, expect, it } from "vitest";
import {
  buildConfirmItems,
  confirmationDecision,
  isBatchChange,
  namesFromGardenState,
} from "./confirmation";
import type { AssistantGardenState } from "./garden-state";
import { ASSISTANT_TOOLS, changesData, engineEffect, type AssistantToolSpec } from "./tools";

const tool = (name: string, extra: Partial<AssistantToolSpec> = {}): AssistantToolSpec => ({
  name,
  description: "x",
  action: "editContent",
  effect: "irreversible",
  story: "AI-99",
  implemented: true,
  ...extra,
});
const TOOLS = [
  tool("one"),
  tool("many", { batchArg: "tasks" }),
  tool("always", { alwaysConfirm: true }),
  tool("reader", { action: "view", effect: "read" }),
  tool("loose", { effect: "write" }),
];
const ON = { askBeforeChange: true };
const OFF = { askBeforeChange: false };
const call = (action: string, args: Record<string, unknown> = {}) => ({ action, arguments: args });

describe("effects", () => {
  it("registers every tool that changes data as irreversible, so the engine always asks", () => {
    expect(engineEffect({ effect: "write" })).toBe("irreversible");
    expect(engineEffect({ effect: "irreversible" })).toBe("irreversible");
    expect(engineEffect({ effect: "read" })).toBe("read");
    expect(changesData({ effect: "read" })).toBe(false);
  });

  it("the registry's saving tools are never `read` and the care plan always asks", () => {
    for (const t of ASSISTANT_TOOLS.filter((t) => t.action === "editContent")) {
      expect(t.effect).not.toBe("read");
    }
    expect(ASSISTANT_TOOLS.find((t) => t.name === "apply_care_plan")?.alwaysConfirm).toBe(true);
  });
});

describe("confirmationDecision", () => {
  it("asks for a change when the switch is on, and does not mark it forced", () => {
    expect(confirmationDecision([call("one")], ON, TOOLS)).toEqual({ ask: true, forced: false });
  });

  it("runs a single change without asking when the switch is off", () => {
    expect(confirmationDecision([call("one")], OFF, TOOLS)).toEqual({ ask: false, forced: false });
    expect(confirmationDecision([call("website_loose")], OFF, TOOLS).ask).toBe(false);
  });

  it("asks for several at once whatever the switch says", () => {
    const two = call("many", { tasks: [{ title: "a" }, { title: "b" }] });
    expect(confirmationDecision([two], OFF, TOOLS)).toEqual({ ask: true, forced: true });
    expect(confirmationDecision([two], ON, TOOLS)).toEqual({ ask: true, forced: false });
    expect(confirmationDecision([call("always")], OFF, TOOLS).ask).toBe(true);
    expect(confirmationDecision([call("one"), call("one")], OFF, TOOLS).ask).toBe(true);
  });

  it("a list of one is a single change", () => {
    expect(isBatchChange([call("many", { tasks: [{ title: "a" }] })], TOOLS)).toBe(false);
    expect(isBatchChange([call("many", { tasks: "nope" })], TOOLS)).toBe(false);
  });

  it("never asks for a read, and asks about a tool it does not know", () => {
    expect(confirmationDecision([call("reader")], ON, TOOLS).ask).toBe(false);
    expect(confirmationDecision([call("mystery")], OFF, TOOLS).ask).toBe(true);
  });
});

describe("buildConfirmItems", () => {
  const names = new Map([
    ["bed:b1", "Tomato bed"],
    ["plant:p1", "Apple Antonovka"],
  ]);

  it("shows the structured arguments, naming known ids and marking unknown ones", () => {
    const [item] = buildConfirmItems(
      [call("website_one", { bedId: "b1", plantId: "zzz", dueDate: "2026-05-02", quantity: 3 })],
      names,
      TOOLS,
    );
    expect(item.tool).toBe("one");
    expect(item.fields).toEqual([
      { key: "bedId", values: [{ kind: "entity", text: "Tomato bed" }] },
      { key: "plantId", values: [{ kind: "unknown", text: "zzz" }] },
      { key: "dueDate", values: [{ kind: "date", text: "2026-05-02" }] },
      { key: "quantity", values: [{ kind: "text", text: "3" }] },
    ]);
  });

  it("keeps text as text (markup is not interpreted here) and flattens control characters", () => {
    const [item] = buildConfirmItems(
      [call("one", { title: "<img src=x onerror=alert(1)>\n\u202eevil\u0000" })],
      names,
      TOOLS,
    );
    expect(item.fields[0].values[0].text).toBe("<img src=x onerror=alert(1)> evil");
  });

  it("cuts long text and long lists", () => {
    const [item] = buildConfirmItems(
      [call("many", { tasks: Array.from({ length: 100 }, (_, i) => ({ title: `t${i}` })) })],
      names,
      TOOLS,
    );
    expect(item.count).toBe(100);
    expect(item.fields[0].values).toHaveLength(30);
    const [long] = buildConfirmItems([call("one", { notes: "x".repeat(500) })], names, TOOLS);
    expect(long.fields[0].values[0].text.length).toBe(200);
  });

  it("drops empty values and an unknown tool keeps an empty name", () => {
    const [item] = buildConfirmItems([call("mystery", { a: null, b: "" })], names, TOOLS);
    expect(item.tool).toBe("");
    expect(item.fields).toEqual([]);
  });
});

describe("namesFromGardenState", () => {
  it("indexes beds, plants, objects and tasks by kind and id", () => {
    const state = {
      objects: [{ id: "o1", name: null, plant: "Apple tree" }],
      beds: [{ id: "b1", name: "Bed 1" }],
      plants: [{ id: "p1", name: "Obelis", nameEn: "Apple", variety: "Antonovka" }],
      tasks: [{ id: "t1", title: "Prune" }],
    } as unknown as AssistantGardenState;
    const names = namesFromGardenState(state);
    expect(names.get("object:o1")).toBe("Apple tree");
    expect(names.get("bed:b1")).toBe("Bed 1");
    expect(names.get("plant:p1")).toBe("Obelis Antonovka");
    expect(names.get("task:t1")).toBe("Prune");
    expect(names.get("bed:o1")).toBeUndefined();
  });
});
