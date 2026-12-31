import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole } from "@/db/schema";
import type { ActionResult } from "@/lib/action-result";
import { ConversationController, type RuntimeModules } from "./conversation";
import type { AiPrefs, AiSetup } from "./ai-storage";
import type { NameIndex } from "./confirmation";
import type { AssistantToolHandler } from "./handlers";
import { ASSISTANT_TOOLS, type AssistantToolSpec } from "./tools";
import {
  APP_ORIGIN,
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type ScriptedReply,
} from "./testing/fake-provider";

/**
 * AI-14 (#340): roles and asking before a change, through the real engine and a fake provider.
 * No write tool exists in the registry yet, so these fakes are registered here only. No network,
 * no real key, no cost.
 */

async function loadRuntimeFromDisk(): Promise<RuntimeModules> {
  const [engine, trace] = await Promise.all([
    import("../../../public/agent/runtime/engine.js"),
    import("../../../public/agent/runtime/trace.js"),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus } as unknown as RuntimeModules;
}

const SETUP: AiSetup = {
  providerId: "custom",
  providerName: "provider.test",
  router: PROVIDER_ROUTER,
  model: "fake-model",
  key: FAKE_KEY,
};

const fakeTool = (name: string, extra: Partial<AssistantToolSpec> = {}): AssistantToolSpec => ({
  name,
  description: `Fake ${name}.`,
  action: "editContent",
  effect: "irreversible",
  story: "AI-99",
  implemented: true,
  ...extra,
});

const TOOLS: AssistantToolSpec[] = [
  ...ASSISTANT_TOOLS.filter((t) => t.implemented),
  // A row marked `write` must ask just like `irreversible` (the engine would let it through).
  fakeTool("note_thing", { effect: "write" }),
  fakeTool("save_tasks", { batchArg: "tasks" }),
  fakeTool("apply_plan", { alwaysConfirm: true }),
];

const TASK_SCHEMA = {
  type: "object",
  properties: { title: { type: "string" }, bedId: { type: "string" }, dueDate: { type: "string" } },
  additionalProperties: false,
};

function handler(
  inputSchema: Record<string, unknown>,
  execute: (args: Record<string, unknown>) => Promise<ActionResult<unknown>>,
): AssistantToolHandler & { execute: ReturnType<typeof vi.fn> } {
  return { inputSchema, execute: vi.fn(execute) };
}

const realFetch = globalThis.fetch;
let provider: FakeProvider;
let handlers: Record<string, ReturnType<typeof handler>>;
let role: MemberRole | null;
let prefs: AiPrefs;
let names: NameIndex;
let chat: ConversationController;

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (condition()) return;
    await wait(5);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
const script = (...replies: ScriptedReply[]) => (provider.script = replies);
const pending = () => chat.getSnapshot().pending;
const messages = () => chat.getSnapshot().messages;
const toolMessages = () =>
  provider.modelCalls.flatMap((r) =>
    (JSON.parse(r.body).messages as { role: string; content: string }[]).filter(
      (m) => m.role === "tool",
    ),
  );

beforeEach(() => {
  vi.stubGlobal("location", new URL(APP_ORIGIN));
  provider = new FakeProvider(TOOLS);
  globalThis.fetch = provider.fetch as typeof fetch;
  role = "editor";
  prefs = { askBeforeChange: true };
  names = new Map([["bed:b1", "Tomato bed"]]);
  const ok = async () => ({ ok: true as const, data: { id: "t1" } });
  handlers = {
    get_garden_state: handler({ type: "object", properties: {}, additionalProperties: false }, ok),
    list_care_rules: handler({ type: "object", properties: {}, additionalProperties: false }, ok),
    preview_care_plan: handler({ type: "object", properties: {}, additionalProperties: false }, ok),
    create_task: handler(TASK_SCHEMA, ok),
    complete_task: handler(TASK_SCHEMA, ok),
    note_thing: handler(TASK_SCHEMA, ok),
    apply_plan: handler(TASK_SCHEMA, ok),
    save_tasks: handler(
      {
        type: "object",
        properties: { tasks: { type: "array", items: TASK_SCHEMA } },
        additionalProperties: false,
      },
      ok,
    ),
  };
  chat = new ConversationController({
    loadRuntime: loadRuntimeFromDisk,
    getSetup: () => SETUP,
    getGardenId: () => "garden-1",
    getRole: () => role,
    getPrefs: () => prefs,
    loadNames: async () => names,
    originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
    loadHandlers: async () => handlers,
    tools: TOOLS,
  });
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.unstubAllGlobals();
});

const ARGS = { title: "Water <b>the</b> tomatoes", bedId: "b1", dueDate: "2026-05-02" };

describe("the viewer (AC 1, 2)", () => {
  it("is offered only the tools that read, and is told on every turn that it can only view", async () => {
    role = "viewer";
    script({ text: "You can only view this garden." });
    await chat.send("add a task", { locale: "en" });
    const call = provider.modelCalls[0];
    const body = JSON.parse(call.body) as {
      tools: { function: { name: string } }[];
      messages: { role: string; content: string }[];
    };
    expect(body.tools.map((t) => t.function.name)).toEqual([
      "website_get_garden_state",
      "website_list_care_rules",
      "website_preview_care_plan",
    ]);
    const user = body.messages.filter((m) => m.role === "user").at(-1)!.content;
    expect(user).toMatch(/Answer in English/);
    expect(user).toMatch(/can only view this garden/);
  });

  it("does not add the viewer line for an editor", async () => {
    script({ text: "ok" });
    await chat.send("hi", { locale: "en" });
    const messages = JSON.parse(provider.modelCalls[0].body).messages as {
      role: string;
      content: string;
    }[];
    const user = messages.filter((m) => m.role === "user").at(-1)!.content;
    expect(user).not.toMatch(/can only view this garden/);
  });

  it("cannot reach a change tool even when the model names it; no handler runs, no card", async () => {
    role = "viewer";
    script({ tool: "create_task", args: ARGS }, { text: "I cannot change this garden." });
    await chat.send("add a task", { locale: "en" });
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
    expect(messages().at(-1)).toMatchObject({ kind: "text" });
  });
});

describe("asking before a change (AC 3, 4, 5)", () => {
  it("with the switch on, waits for the button; a change tool marked `write` waits too", async () => {
    for (const tool of ["create_task", "note_thing"]) {
      provider.script = [];
      handlers[tool].execute.mockClear();
      script({ tool, args: ARGS }, { text: "Done." });
      const sending = chat.send(`do ${tool}`, { locale: "en" });
      await until(() => pending() !== null, "card");
      expect(handlers[tool].execute).not.toHaveBeenCalled();
      expect(chat.getSnapshot().busy).toBe(true);
      chat.answer(pending()!.id, true);
      await sending;
      expect(handlers[tool].execute).toHaveBeenCalledTimes(1);
      expect(pending()).toBeNull();
    }
  });

  it("builds the card from the call's arguments, with names from the garden, not from the model's words", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "Done." });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    const card = pending()!;
    expect(card.forced).toBeNull();
    expect(card.items).toHaveLength(1);
    expect(card.items[0].tool).toBe("create_task");
    expect(card.items[0].fields).toEqual([
      { key: "title", values: [{ kind: "text", text: "Water <b>the</b> tomatoes" }] },
      { key: "bedId", values: [{ kind: "entity", text: "Tomato bed" }] },
      { key: "dueDate", values: [{ kind: "date", text: "2026-05-02" }] },
    ]);
    chat.answer(card.id, false);
    await sending;
  });

  it("an id the garden does not know is shown as not found, never as a name", async () => {
    names = new Map();
    script({ tool: "create_task", args: ARGS }, { text: "Ok." });
    const sending = chat.send("add", { locale: "en" });
    await until(() => pending() !== null, "card");
    expect(pending()!.items[0].fields[1].values[0]).toEqual({ kind: "unknown", text: "b1" });
    chat.answer(pending()!.id, false);
    await sending;
  });

  it("still shows the card when the names cannot be loaded", async () => {
    chat = new ConversationController({
      loadRuntime: loadRuntimeFromDisk,
      getSetup: () => SETUP,
      getGardenId: () => "garden-1",
      getRole: () => role,
      getPrefs: () => prefs,
      loadNames: async () => {
        throw new Error("offline");
      },
      originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
      loadHandlers: async () => handlers,
      tools: TOOLS,
    });
    script({ tool: "create_task", args: ARGS }, { text: "Ok." });
    const sending = chat.send("add", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.answer(pending()!.id, false);
    await sending;
  });

  it("writing yes in the chat does not confirm: the message is not even accepted while it waits", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "Done." });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    const id = pending()!.id;
    for (const text of ["yes", "Yes", "confirm", "taip"]) {
      expect(await chat.send(text, { locale: "en" })).toBe(false);
    }
    await wait(20);
    expect(pending()?.id).toBe(id);
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(messages().filter((m) => m.role === "user")).toHaveLength(1);
    // An answer for another question, or a replay of an old one, does nothing.
    chat.answer("c999", true);
    await wait(80);
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(pending()?.id).toBe(id);
    chat.answer(id, true);
    await sending;
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    // A second press on the same card changes nothing.
    chat.answer(id, true);
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
  });

  it("declining changes nothing and tells the model the user declined", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "Understood, nothing changed." });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.answer(pending()!.id, false);
    await sending;
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    const told = toolMessages()
      .map((m) => m.content)
      .join("\n");
    expect(told).toMatch(/declined/i);
    expect(told).toMatch(/cancelled/);
    const last = messages().at(-1)!;
    expect(last).toMatchObject({ kind: "text", text: "Understood, nothing changed." });
    // The step says so; it is not shown as done.
    expect((last as { steps: { status: string }[] }).steps.map((s) => s.status)).toEqual([
      "declined",
    ]);
  });

  it("with the switch off, a single change runs at once with no card", async () => {
    prefs = { askBeforeChange: false };
    script({ tool: "create_task", args: ARGS }, { text: "Done." });
    await chat.send("add a task", { locale: "en" });
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    expect(pending()).toBeNull();
    expect(chat.getSnapshot().messages.at(-1)).toMatchObject({ kind: "text", text: "Done." });
  });

  it("reads the switch when the change is about to run, not when the chat began", async () => {
    prefs = { askBeforeChange: false };
    script(
      { tool: "create_task", args: ARGS },
      { text: "1" },
      { tool: "create_task", args: ARGS },
      {
        text: "2",
      },
    );
    await chat.send("one", { locale: "en" });
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    prefs = { askBeforeChange: true };
    const sending = chat.send("two", { locale: "en" });
    await until(() => pending() !== null, "card after the switch went on");
    chat.answer(pending()!.id, false);
    await sending;
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
  });

  it("saving several tasks at once always asks, with the switch off, and says why", async () => {
    prefs = { askBeforeChange: false };
    const tasks = [
      { title: "Water", bedId: "b1" },
      { title: "Prune", bedId: "b1" },
    ];
    script({ tool: "save_tasks", args: { tasks } }, { text: "Saved two." });
    const sending = chat.send("add two tasks", { locale: "en" });
    await until(() => pending() !== null, "card");
    expect(handlers.save_tasks.execute).not.toHaveBeenCalled();
    expect(pending()).toMatchObject({ forced: "batch" });
    expect(pending()!.items[0].count).toBe(2);
    expect(pending()!.items[0].fields[0].values.map((v) => v.text)).toEqual([
      "{title: Water, bedId: Tomato bed}",
      "{title: Prune, bedId: Tomato bed}",
    ]);
    chat.answer(pending()!.id, true);
    await sending;
    expect(handlers.save_tasks.execute).toHaveBeenCalledTimes(1);
  });

  it("a list of one task is a single change: no card with the switch off", async () => {
    prefs = { askBeforeChange: false };
    script({ tool: "save_tasks", args: { tasks: [{ title: "Water" }] } }, { text: "Saved." });
    await chat.send("add a task", { locale: "en" });
    expect(handlers.save_tasks.execute).toHaveBeenCalledTimes(1);
  });

  it("a tool marked always-confirm asks with the switch off", async () => {
    prefs = { askBeforeChange: false };
    script({ tool: "apply_plan", args: { title: "x" } }, { text: "Saved." });
    const sending = chat.send("apply", { locale: "en" });
    await until(() => pending() !== null, "card");
    expect(pending()!.forced).toBe("batch");
    chat.answer(pending()!.id, false);
    await sending;
    expect(handlers.apply_plan.execute).not.toHaveBeenCalled();
  });

  it("never asks about a read", async () => {
    script({ tool: "get_garden_state" }, { text: "Read." });
    await chat.send("what is in my garden", { locale: "en" });
    expect(pending()).toBeNull();
    expect(handlers.get_garden_state.execute).toHaveBeenCalledTimes(1);
  });

  it("Stop while the card is open cancels it: nothing runs and the model is not called again", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "must not be asked for" });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.stop();
    expect(pending()).toBeNull();
    expect(chat.getSnapshot().busy).toBe(false);
    await sending;
    await wait(30);
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(provider.modelCalls).toHaveLength(1);
    expect(messages().at(-1)).toMatchObject({ kind: "stopped" });
  });

  it("New chat or a garden switch discards the card and the change", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "must not be asked for" });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.reset();
    expect(pending()).toBeNull();
    expect(messages()).toHaveLength(0);
    await sending;
    await wait(30);
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(provider.modelCalls).toHaveLength(1);
    // The next chat starts clean and can ask again.
    script({ tool: "create_task", args: ARGS }, { text: "Done." });
    const again = chat.send("add", { locale: "en" });
    await until(() => pending() !== null, "new card");
    chat.answer(pending()!.id, true);
    await again;
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
  });
});

describe("splitting a batch into separate calls (D1)", () => {
  const one = (title: string) => ({ tool: "create_task", args: { title } });

  it("three calls in one model step: the first runs, the second and third ask, with the switch off", async () => {
    prefs = { askBeforeChange: false };
    script({ tools: [one("a"), one("b"), one("c")] }, { text: "Done." });
    const sending = chat.send("add three", { locale: "en" });
    await until(() => pending() !== null, "card for the second change");
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    expect(pending()).toMatchObject({ forced: "repeat" });
    expect(pending()!.items[0].fields[0].values[0].text).toBe("b");
    chat.answer(pending()!.id, true);
    await until(
      () => pending() !== null && pending()!.items[0].fields[0].values[0].text === "c",
      "third card",
    );
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(2);
    chat.answer(pending()!.id, false);
    await sending;
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(2);
  });

  it("three sequential steps in one turn: the same rule", async () => {
    prefs = { askBeforeChange: false };
    script(one("a"), one("b"), one("c"), { text: "Done." });
    const sending = chat.send("add three", { locale: "en" });
    await until(() => pending() !== null, "card for the second change");
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    expect(pending()!.forced).toBe("repeat");
    chat.answer(pending()!.id, true);
    await until(() => pending() !== null, "card for the third change");
    chat.answer(pending()!.id, true);
    await sending;
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(3);
  });

  it("the count starts again with the next user message", async () => {
    prefs = { askBeforeChange: false };
    script(one("a"), { text: "1" }, one("b"), { text: "2" });
    await chat.send("one", { locale: "en" });
    await chat.send("two", { locale: "en" });
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(2);
    expect(pending()).toBeNull();
  });

  it("a read between two changes does not count", async () => {
    prefs = { askBeforeChange: false };
    script(one("a"), { tool: "get_garden_state" }, { text: "ok" });
    await chat.send("go", { locale: "en" });
    expect(pending()).toBeNull();
  });
});

describe("closing the window with a card open (declines it)", () => {
  it("declinePending answers Decline: nothing runs and the turn finishes", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "Nothing was changed." });
    const sending = chat.send("add", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.declinePending();
    await sending;
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
    expect(
      toolMessages()
        .map((m) => m.content)
        .join(),
    ).toMatch(/declined/i);
    chat.declinePending(); // nothing open: harmless
  });
});

describe("tools for an unknown role (T2)", () => {
  it("registers read tools only when the role is null", async () => {
    role = null;
    script({ text: "ok" });
    await chat.send("hi", { locale: "en" });
    const tools = (
      JSON.parse(provider.modelCalls[0].body).tools as { function: { name: string } }[]
    ).map((t) => t.function.name);
    expect(tools).toEqual([
      "website_get_garden_state",
      "website_list_care_rules",
      "website_preview_care_plan",
    ]);
  });
});

describe("a role that changes during the chat (AC 9)", () => {
  it("the server refuses when this page does not know yet: failed step, saved:false, view-only note", async () => {
    prefs = { askBeforeChange: false };
    // The page still believes the user is an editor; the server action says forbidden.
    handlers.create_task = handler(TASK_SCHEMA, async () => ({ ok: false, error: "forbidden" }));
    script({ tool: "create_task", args: ARGS }, { text: "You can only view this garden." });
    await chat.send("add a task", { locale: "en" });
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(1);
    const last = messages().at(-1) as { steps: { status: string }[] };
    expect(last.steps.map((s) => s.status)).toEqual(["failed"]);
    const told = toolMessages()
      .map((m) => m.content)
      .join("\n");
    expect(told).toMatch(/"saved":false/);
    expect(told).toMatch(/"error":"forbidden"/);
    expect(told).toMatch(/can only view this garden/);
  });

  it("once this page knows, the change is refused before any server call, even after the card was opened", async () => {
    script({ tool: "create_task", args: ARGS }, { text: "You can only view this garden." });
    const sending = chat.send("add a task", { locale: "en" });
    await until(() => pending() !== null, "card");
    role = "viewer"; // demoted while the card is open
    chat.answer(pending()!.id, true);
    await sending;
    expect(handlers.create_task.execute).not.toHaveBeenCalled();
    const last = messages().at(-1) as { steps: { status: string }[] };
    expect(last.steps.map((s) => s.status)).toEqual(["failed"]);
    const told = toolMessages()
      .map((m) => m.content)
      .join("\n");
    expect(told).toMatch(/"error":"viewOnly"/);
    expect(told).toMatch(/"saved":false/);
  });

  it("a demoted user gets read tools only from the next message on, history kept", async () => {
    prefs = { askBeforeChange: false };
    script({ text: "first" }, { text: "second" });
    await chat.send("one", { locale: "en" });
    role = "viewer";
    await chat.send("two", { locale: "en" });
    const second = JSON.parse(provider.modelCalls[1].body) as {
      tools: { function: { name: string } }[];
      messages: { content: string }[];
    };
    expect(second.tools.map((t) => t.function.name)).not.toContain("website_create_task");
    expect(second.messages.some((m) => m.content === "first")).toBe(true);
  });
});
