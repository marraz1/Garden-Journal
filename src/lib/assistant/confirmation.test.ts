import { describe, expect, it } from "vitest";
import {
  buildConfirmItems,
  cutText,
  previewField,
  previewHidesDetail,
  REVIEW_LIMITS,
  tidy,
  confirmationDecision,
  changesIn,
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
    expect(confirmationDecision([call("one")], ON, TOOLS)).toEqual({ ask: true, forced: null });
  });

  it("runs a single change without asking when the switch is off", () => {
    expect(confirmationDecision([call("one")], OFF, TOOLS)).toEqual({ ask: false, forced: null });
    expect(confirmationDecision([call("website_loose")], OFF, TOOLS).ask).toBe(false);
  });

  it("asks for several at once whatever the switch says", () => {
    const two = call("many", { tasks: [{ title: "a" }, { title: "b" }] });
    expect(confirmationDecision([two], OFF, TOOLS)).toEqual({ ask: true, forced: "batch" });
    expect(confirmationDecision([two], ON, TOOLS)).toEqual({ ask: true, forced: null });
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
      tasks: [{ id: "t1", title: "Prune", dueDate: "2026-12-31" }],
    } as unknown as AssistantGardenState;
    const names = namesFromGardenState(state);
    expect(names.get("object:o1")).toBe("Apple tree");
    expect(names.get("bed:b1")).toBe("Bed 1");
    expect(names.get("plant:p1")).toBe("Obelis Antonovka");
    expect(names.get("task:t1")).toBe("Prune");
    expect(names.get("taskDue:t1")).toBe("2026-12-31");
    expect(names.get("bed:o1")).toBeUndefined();
  });
});

describe("later changes in one turn (D1)", () => {
  it("forces a card from the second change on, with the switch off", () => {
    expect(confirmationDecision([call("one")], OFF, TOOLS, 0)).toEqual({
      ask: false,
      forced: null,
    });
    expect(confirmationDecision([call("one")], OFF, TOOLS, 1)).toEqual({
      ask: true,
      forced: "repeat",
    });
    expect(confirmationDecision([call("one")], ON, TOOLS, 1)).toEqual({ ask: true, forced: null });
    expect(confirmationDecision([call("reader")], OFF, TOOLS, 5).ask).toBe(false);
  });

  it("counts changes, not reads", () => {
    expect(changesIn([call("one"), call("reader"), call("loose")], TOOLS)).toBe(2);
  });
});

describe("nested values are shown in full (D2)", () => {
  const names = new Map([["bed:b1", "Tomato bed"]]);
  const fieldsOf = (args: Record<string, unknown>) =>
    buildConfirmItems([call("one", args)], names, TOOLS)[0].fields;

  it("renders objects, arrays, arrays of arrays and objects in an id field", () => {
    const fields = fieldsOf({
      recurrence: { every: "1d", until: { date: "2026-06-01" } },
      tags: ["a", "b"],
      grid: [[1, 2], [3]],
      bedId: { evil: 1 },
      bedIds: ["b1", "zz"],
    });
    const text = Object.fromEntries(fields.map((f) => [f.key, f.values.map((v) => v.text)]));
    expect(text.recurrence).toEqual(["{every: 1d, until: {date: 2026-06-01}}"]);
    expect(text.tags).toEqual(["a", "b"]);
    expect(text.grid).toEqual(["[1, 2]", "[3]"]);
    expect(text.bedId).toEqual(["{evil: 1}"]);
    expect(fields.find((f) => f.key === "bedId")!.values[0].kind).toBe("text");
    expect(text.bedIds).toEqual(["Tomato bed", "zz"]);
  });

  it("an id inside a nested object is named too", () => {
    expect(fieldsOf({ target: { bedId: "b1" } })[0].values[0].text).toBe("{bedId: Tomato bed}");
  });

  it("a call too deep, too wide or too big cannot be reviewed", () => {
    let deep: unknown = "x";
    for (let i = 0; i < REVIEW_LIMITS.depth + 2; i++) deep = { n: deep };
    expect(buildConfirmItems([call("one", { deep })], names, TOOLS)[0].reviewable).toBe(false);
    const wide = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, "v"]));
    expect(buildConfirmItems([call("one", wide)], names, TOOLS)[0].reviewable).toBe(false);
    const big = { notes: "x".repeat(REVIEW_LIMITS.chars + 10) };
    expect(buildConfirmItems([call("one", big)], names, TOOLS)[0].reviewable).toBe(false);
    expect(buildConfirmItems([call("one", { notes: "fine" })], names, TOOLS)[0].reviewable).toBe(
      true,
    );
  });
});

describe("nothing is cut without saying so (D3)", () => {
  const names = new Map();
  it("a 100-task list previews 5 lines and reports 95 more; the full list is kept", () => {
    const tasks = Array.from({ length: 100 }, (_, i) => ({ title: `t${i}` }));
    const [item] = buildConfirmItems([call("many", { tasks })], names, TOOLS);
    const field = item.fields[0];
    expect(field.values).toHaveLength(100);
    const p = previewField(field);
    expect(p.values).toHaveLength(5);
    expect(p.more).toBe(95);
    expect(previewHidesDetail([item])).toBe(true);
  });

  it("a long title that hides a trailing field in an object line is cut with an ellipsis and flagged", () => {
    const task = { title: "x".repeat(300), dueDate: "2030-01-01" };
    const [item] = buildConfirmItems([call("many", { tasks: [task] })], names, TOOLS);
    expect(item.fields[0].values[0].text).toContain("dueDate: 2030-01-01"); // kept in full
    const p = previewField(item.fields[0]);
    expect(p.cut).toBe(true);
    expect(p.values[0].text.endsWith("…")).toBe(true);
    expect(p.values[0].text).not.toContain("dueDate");
    expect(previewHidesDetail([item])).toBe(true);
  });

  it("short, few values hide nothing", () => {
    const [item] = buildConfirmItems(
      [call("one", { title: "Water", tags: ["a", "b"] })],
      names,
      TOOLS,
    );
    expect(previewHidesDetail([item])).toBe(false);
  });

  it("cutText counts code points and never leaves half a character", () => {
    const text = "😀".repeat(10);
    const c = cutText(text, 4);
    expect(c.cut).toBe(true);
    expect(c.text).toBe("😀😀😀…");
    expect(cutText("abc", 3)).toEqual({ text: "abc", cut: false });
  });
});

describe("tidy (D4)", () => {
  it("removes invisible format characters and separators, and lone surrogates", () => {
    const hostile =
      "a\u061Cb\u2028c\u2029d\uFEFFe\u00ADf\u200Bg\u202Eh\u2066i\u{E0041}j\uD800k\u0000l\n m";
    expect(tidy(hostile)).toBe("ab c defghijk l m");
    expect(tidy("  spaced   out  ")).toBe("spaced out");
  });

  it("is safe on text that is only invisible", () => {
    expect(tidy("\u200B\u202E\uFEFF")).toBe("");
  });
});

describe("id keys (D5)", () => {
  const names = new Map([
    ["bed:b1", "Tomato bed"],
    ["task:t1", "Prune"],
    ["plant:p1", "Apple"],
    ["object:o1", "Shed"],
  ]);
  it("names ids under any key that ends in the record's name and Id or Ids, in any case", () => {
    const [item] = buildConfirmItems(
      [
        call("one", {
          targetBedId: "b1",
          parentTaskId: "t1",
          plantIds: ["p1"],
          OBJECTID: "o1",
          bedids: ["b1", "nope"],
          bed: "b1",
        }),
      ],
      names,
      TOOLS,
    );
    const by = Object.fromEntries(item.fields.map((f) => [f.key, f.values.map((v) => v.text)]));
    expect(by.targetBedId).toEqual(["Tomato bed"]);
    expect(by.parentTaskId).toEqual(["Prune"]);
    expect(by.plantIds).toEqual(["Apple"]);
    expect(by.OBJECTID).toEqual(["Shed"]);
    expect(by.bedids).toEqual(["Tomato bed", "nope"]);
    expect(by.bed).toEqual(["b1"]); // not an id key: shown as typed
  });
});

describe("reschedule_task card (AI-16)", () => {
  it("shows the task's name and the new date, and asks when the switch is on", () => {
    const names = new Map([["task:t1", "Apipurkšti obelis"]]);
    const c = call("website_reschedule_task", { taskId: "t1", dueDate: "2026-05-09" });
    const [item] = buildConfirmItems([c], names);
    expect(item.tool).toBe("reschedule_task");
    expect(item.reviewable).toBe(true);
    expect(item.fields.map((f) => [f.key, f.values[0].text])).toEqual([
      ["taskId", "Apipurkšti obelis"],
      ["dueDate", "2026-05-09"],
    ]);
    expect(confirmationDecision([c], ON, ASSISTANT_TOOLS).ask).toBe(true);
    expect(confirmationDecision([c], OFF, ASSISTANT_TOOLS).ask).toBe(false);
  });
});

describe("add_plant card (AI-17)", () => {
  it("shows the bed's name, the plant as typed and the other fields; asks by the switch like any single change", () => {
    const names = new Map([["bed:b1", "Šiltnamis 1"]]);
    const c = call("website_add_plant", {
      bedId: "b1",
      name: "Pomidoras",
      variety: "Žagrė",
      quantity: 6,
      plantedDate: "2026-05-10",
      status: "planned",
    });
    const [item] = buildConfirmItems([c], names, ASSISTANT_TOOLS);
    expect(item.tool).toBe("add_plant");
    expect(item.reviewable).toBe(true);
    expect(item.fields.map((f) => [f.key, f.values[0].text])).toEqual([
      ["bedId", "Šiltnamis 1"],
      ["name", "Pomidoras"],
      ["variety", "Žagrė"],
      ["quantity", "6"],
      ["plantedDate", "2026-05-10"],
      ["status", "planned"],
    ]);
    expect(confirmationDecision([c], ON, ASSISTANT_TOOLS).ask).toBe(true);
    expect(confirmationDecision([c], OFF, ASSISTANT_TOOLS).ask).toBe(false);
  });

  it("a bed id the garden does not know is shown as not found, so a made-up bed is visible", () => {
    const c = call("website_add_plant", { bedId: "nope", name: "Obelis" });
    const [item] = buildConfirmItems([c], new Map(), ASSISTANT_TOOLS);
    expect(item.fields[0].values[0].kind).toBe("unknown");
  });

  it("a second change in the same turn asks even with the switch off", () => {
    const c = call("website_add_plant", { bedId: "b1", name: "Obelis" });
    expect(confirmationDecision([c, c], OFF, ASSISTANT_TOOLS).ask).toBe(true);
  });
});

describe("complete_task card (AI-15)", () => {
  it("shows the task's name and its due date, so same-titled tasks look different", () => {
    const names = new Map([
      ["task:t1", "Water the apple tree"],
      ["taskDue:t1", "2026-12-31"],
    ]);
    const [item] = buildConfirmItems([call("website_complete_task", { taskId: "t1" })], names);
    expect(item.fields.map((f) => [f.key, f.values[0].text])).toEqual([
      ["taskId", "Water the apple tree"],
      ["taskDueDate", "2026-12-31"],
    ]);
  });

  it("shows no due date for a task the garden does not know", () => {
    const [item] = buildConfirmItems([call("website_complete_task", { taskId: "x" })], new Map());
    expect(item.fields.map((f) => f.key)).toEqual(["taskId"]);
  });
});
