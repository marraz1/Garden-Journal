import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole } from "@/db/schema";
import type { ActionResult } from "@/lib/action-result";
import {
  ConversationController,
  type ChatMessage,
  type ChatSnapshot,
  type RuntimeModules,
} from "./conversation";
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

/** The real vendored runtime, loaded from disk instead of `/agent/runtime/` (no ui.js). */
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

/** A writing tool that does not exist in the registry yet; stands in for AI-15 and later. */
const WRITE_TOOL: AssistantToolSpec = {
  name: "create_task",
  description: "Creates one task.",
  action: "editContent",
  effect: "write",
  story: "AI-15",
  implemented: true,
};
const TOOLS = [...ASSISTANT_TOOLS.filter((t) => t.implemented), WRITE_TOOL];

const EMPTY_SCHEMA = { type: "object", properties: {}, additionalProperties: false };

function handler(
  execute: (args: Record<string, unknown>) => Promise<ActionResult<unknown>>,
): AssistantToolHandler & { execute: ReturnType<typeof vi.fn> } {
  return { inputSchema: EMPTY_SCHEMA, execute: vi.fn(execute) };
}

const realFetch = globalThis.fetch;
let provider: FakeProvider;
let handlers: Record<string, ReturnType<typeof handler>>;
let gardenId: string | null;
let setup: AiSetup | null;
let role: MemberRole | null;
/** Off by default here: the older tests cover a single change that runs without a card (AI-14 tests ask). */
let prefs: AiPrefs;
let names: NameIndex;
let chat: ConversationController;
let snapshots: ChatSnapshot[];

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (condition()) return;
    await wait(5);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function script(...replies: ScriptedReply[]) {
  provider.script = replies;
}

beforeEach(() => {
  // The runtime reads `location` (in the browser it is the app origin); node has none.
  vi.stubGlobal("location", new URL(APP_ORIGIN));
  provider = new FakeProvider(TOOLS);
  globalThis.fetch = provider.fetch as typeof fetch;
  gardenId = "garden-1";
  setup = SETUP;
  role = "editor";
  prefs = { askBeforeChange: false };
  names = new Map();
  handlers = {
    get_garden_state: handler(async () => ({ ok: true, data: { garden: { name: "Orchard" } } })),
    list_care_rules: {
      inputSchema: {
        type: "object",
        properties: { species: { type: "string" } },
        additionalProperties: false,
      },
      execute: vi.fn(async () => ({ ok: true as const, data: { found: false } })),
    },
    create_task: handler(async () => ({ ok: true, data: { id: "t1" } })),
  };
  chat = new ConversationController({
    loadRuntime: loadRuntimeFromDisk,
    getSetup: () => setup,
    getGardenId: () => gardenId,
    getRole: () => role,
    getPrefs: () => prefs,
    loadNames: async () => names,
    originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
    loadHandlers: async () => handlers,
    tools: TOOLS,
  });
  snapshots = [];
  chat.subscribe(() => snapshots.push(chat.getSnapshot()));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.unstubAllGlobals();
});

const messages = (): readonly ChatMessage[] => chat.getSnapshot().messages;
const last = () => messages().at(-1)!;
const toolMessages = () =>
  provider.modelCalls.flatMap((r) =>
    (JSON.parse(r.body).messages as { role: string; content: string }[]).filter(
      (m) => m.role === "tool",
    ),
  );

describe("sending", () => {
  it("shows the message at once, clears nothing it should keep, and answers", async () => {
    script({ text: "Hello there" });
    const sending = chat.send("  Hi!  ", { locale: "en" });
    // Synchronously after the call: the user's message is in, trimmed, and the turn is running.
    expect(messages()).toMatchObject([{ role: "user", text: "Hi!" }]);
    expect(chat.getSnapshot().busy).toBe(true);
    await sending;
    expect(chat.getSnapshot().busy).toBe(false);
    expect(messages()).toHaveLength(2);
    expect(last()).toMatchObject({ role: "assistant", kind: "text", text: "Hello there" });
  });

  it("sends the language line with the user's words, and the saved model and key, to the provider", async () => {
    script({ text: "Labas" });
    await chat.send("Kas sode?", { locale: "lt" });
    const [call] = provider.modelCalls;
    expect(call.url).toBe(`${PROVIDER_ROUTER}/chat/completions`);
    expect(call.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    const body = JSON.parse(call.body);
    expect(body.model).toBe("fake-model");
    const user = body.messages.filter((m: { role: string }) => m.role === "user").at(-1);
    expect(user.content).toContain("Answer in Lithuanian");
    expect(user.content).toContain("Kas sode?");
  });

  it("refuses an empty or blank message without calling anything", async () => {
    expect(await chat.send("", { locale: "en" })).toBe(false);
    expect(await chat.send("  \n\t ", { locale: "en" })).toBe(false);
    expect(messages()).toHaveLength(0);
    expect(chat.getSnapshot().busy).toBe(false);
    expect(provider.requests).toHaveLength(0);
  });

  it("ignores a second message while a turn is running", async () => {
    script({ hang: true });
    const first = chat.send("one", { locale: "en" });
    await until(() => provider.modelCalls.length === 1, "first model call");
    expect(await chat.send("two", { locale: "en" })).toBe(false);
    expect(messages()).toHaveLength(1);
    chat.stop();
    await first;
  });

  it("keeps earlier turns for the model (the second request carries the first answer)", async () => {
    script({ text: "First answer" }, { text: "Second answer" });
    await chat.send("one", { locale: "en" });
    await chat.send("two", { locale: "en" });
    const second = JSON.parse(provider.modelCalls[1].body).messages as { content: string }[];
    expect(second.some((m) => m.content === "First answer")).toBe(true);
  });

  it("says so when no provider is saved or no garden is active, and calls nothing", async () => {
    setup = null;
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "notConnected" });
    setup = SETUP;
    gardenId = null;
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "noGarden" });
    expect(chat.getSnapshot().busy).toBe(false);
    expect(provider.requests).toHaveLength(0);
  });

  it("says the network is the problem when the provider cannot be reached (offline)", async () => {
    script({ offline: true });
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "network" });
    expect(chat.getSnapshot().busy).toBe(false);
  });

  it("maps a provider refusal to a kind, never to the provider's text", async () => {
    script({ status: 401, body: `bad key ${FAKE_KEY}` });
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "keyRejected" });
    expect(JSON.stringify(messages())).not.toContain(FAKE_KEY);
    script({ status: 429 });
    await chat.send("again", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "rateLimited" });
    script({ status: 500 });
    await chat.send("again", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "generic" });
    expect(chat.getSnapshot().busy).toBe(false);
  });
});

describe("tools by role", () => {
  const offered = () =>
    (JSON.parse(provider.modelCalls[0].body).tools as { function: { name: string } }[]).map(
      (t) => t.function.name,
    );

  it("gives a viewer only the tools that do not change data", async () => {
    role = "viewer";
    script({ text: "ok" });
    await chat.send("hi", { locale: "en" });
    expect(offered()).toEqual(["website_get_garden_state", "website_list_care_rules"]);
  });

  it("treats an unknown role as a viewer", async () => {
    role = null;
    script({ text: "ok" });
    await chat.send("hi", { locale: "en" });
    expect(offered()).not.toContain("website_create_task");
  });

  it("gives an editor the saving tools too", async () => {
    script({ text: "ok" });
    await chat.send("hi", { locale: "en" });
    expect(offered()).toContain("website_create_task");
  });
});

describe("progress steps", () => {
  it("shows a tool call as a step by registry name, running then done, then keeps it on the answer", async () => {
    script({ tool: "get_garden_state" }, { text: "You have an orchard." });
    await chat.send("What do I have?", { locale: "en" });

    const running = snapshots.find((s) => s.steps.some((st) => st.status === "running"));
    expect(running?.steps).toMatchObject([{ tool: "get_garden_state", status: "running" }]);
    expect(last()).toMatchObject({
      kind: "text",
      text: "You have an orchard.",
      steps: [{ tool: "get_garden_state", status: "done" }],
    });
    expect(chat.getSnapshot().steps).toEqual([]);
    // No arguments or JSON leak into the step data the UI renders.
    expect(JSON.stringify((last() as { steps: unknown }).steps)).not.toMatch(
      /website_|args|[{][^}]*:[^}]*[{]/,
    );
  });

  it("gives the handler the active garden and the model's arguments only", async () => {
    script({ tool: "list_care_rules", args: { species: "apple" } }, { text: "ok" });
    await chat.send("pruning?", { locale: "en" });
    expect(handlers.list_care_rules.execute).toHaveBeenCalledWith(
      { species: "apple" },
      // The context also carries the role and the card hooks (AI-20); the garden is the app's.
      expect.objectContaining({ gardenId: "garden-1", locale: "en", approval: null }),
    );
  });

  it("feeds the tool's ok:true result to the model unchanged", async () => {
    script({ tool: "get_garden_state" }, { text: "done reading" });
    await chat.send("hi", { locale: "en" });
    const [result] = toolMessages();
    expect(JSON.parse(result.content)).toMatchObject({
      status: "succeeded",
      result: { ok: true, data: { garden: { name: "Orchard" } } },
    });
  });
});

describe("done only after ok: true (R3.4)", () => {
  it("marks a failed server action as not saved before the model sees it", async () => {
    handlers.create_task.execute.mockResolvedValue({ ok: false, error: "forbidden" });
    script({ tool: "create_task" }, { text: "I could not save it." });
    await chat.send("add a task", { locale: "en" });

    const { result, status } = JSON.parse(toolMessages().at(-1)!.content);
    // The engine's receipt says "succeeded" for any return; our result must contradict it loudly.
    expect(status).toBe("succeeded");
    expect(result).toMatchObject({ ok: false, error: "forbidden", saved: false });
    expect(result.note).toMatch(/Nothing was saved\. Do not tell the user it is done/);
    expect(last()).toMatchObject({ steps: [{ tool: "create_task", status: "failed" }] });
  });

  it("marks a call that threw as unknown, never as saved", async () => {
    handlers.create_task.execute.mockRejectedValue(new Error("connection reset"));
    script({ tool: "create_task" }, { text: "Please check." });
    await chat.send("add a task", { locale: "en" });
    const { result } = JSON.parse(toolMessages().at(-1)!.content);
    expect(result).toMatchObject({ ok: false, saved: "unknown" });
    expect(result.note).toMatch(/Do not tell the user it is done/);
    expect(JSON.stringify(result)).not.toContain("connection reset");
    expect(last()).toMatchObject({ steps: [{ status: "failed" }] });
  });

  it("passes ok:true through as ok:true", async () => {
    script({ tool: "create_task" }, { text: "Saved." });
    await chat.send("add a task", { locale: "en" });
    const { result } = JSON.parse(toolMessages().at(-1)!.content);
    expect(result).toEqual({ ok: true, data: { id: "t1" } });
  });
});

describe("stop", () => {
  it("aborts the model call at once, runs no tool, and says saved changes remain", async () => {
    script({ hang: true });
    const sending = chat.send("plan my spring", { locale: "en" });
    await until(() => provider.modelCalls.length === 1, "model call");
    chat.stop();
    // Immediately, without waiting for the engine to unwind:
    expect(chat.getSnapshot().busy).toBe(false);
    expect(last()).toMatchObject({ role: "assistant", kind: "stopped" });
    await sending;
    expect(messages()).toHaveLength(2);
    expect(provider.modelCalls).toHaveLength(1);
    for (const h of Object.values(handlers)) expect(h.execute).not.toHaveBeenCalled();
  });

  it("starts no further tool when stopped while a tool runs, and makes no further model call", async () => {
    const gate = deferred<ActionResult<unknown>>();
    handlers.get_garden_state = handler(() => gate.promise);
    // Rebuild so the controller sees the replaced handler.
    chat = new ConversationController({
      loadRuntime: loadRuntimeFromDisk,
      getSetup: () => setup,
      getGardenId: () => gardenId,
      getRole: () => role,
      originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
      loadHandlers: async () => handlers,
      tools: TOOLS,
    });
    script({ tool: "get_garden_state" }, { tool: "list_care_rules" }, { text: "never shown" });
    const sending = chat.send("go", { locale: "en" });
    await until(() => handlers.get_garden_state.execute.mock.calls.length === 1, "tool started");
    chat.stop();
    expect(last()).toMatchObject({
      kind: "stopped",
      steps: [{ tool: "get_garden_state", status: "stopped" }],
    });
    gate.resolve({ ok: true, data: {} });
    await sending;
    await wait(30);
    expect(provider.modelCalls).toHaveLength(1);
    expect(handlers.list_care_rules.execute).not.toHaveBeenCalled();
    expect(messages().map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(last()).toMatchObject({ kind: "stopped" });
  });

  it("lets the next message run on a fresh engine that remembers the finished turns", async () => {
    script({ text: "Earlier answer" }, { hang: true }, { text: "Back again" });
    await chat.send("first", { locale: "en" });
    const stopped = chat.send("second", { locale: "en" });
    await until(() => provider.modelCalls.length === 2, "second call");
    chat.stop();
    await stopped;
    await chat.send("third", { locale: "en" });
    expect(last()).toMatchObject({ kind: "text", text: "Back again" });
    const third = JSON.parse(provider.modelCalls[2].body).messages as { content: string }[];
    expect(third.some((m) => m.content === "Earlier answer")).toBe(true);
    // The stopped turn is not in the model's history: the next turn starts clean.
    expect(third.some((m) => typeof m.content === "string" && m.content.includes("second"))).toBe(
      false,
    );
  });

  it("does nothing when idle", () => {
    chat.stop();
    expect(messages()).toHaveLength(0);
  });
});

describe("new chat and garden switch", () => {
  it("clears the messages and stops running work", async () => {
    script({ hang: true });
    const sending = chat.send("work", { locale: "en" });
    await until(() => provider.modelCalls.length === 1, "model call");
    chat.reset();
    expect(messages()).toHaveLength(0);
    expect(chat.getSnapshot()).toMatchObject({ busy: false, steps: [] });
    await sending;
    expect(messages()).toHaveLength(0);
  });

  it("ignores a tool result that arrives after the reset, and starts no further tool", async () => {
    const gate = deferred<ActionResult<unknown>>();
    handlers.get_garden_state = handler(() => gate.promise);
    chat = new ConversationController({
      loadRuntime: loadRuntimeFromDisk,
      getSetup: () => setup,
      getGardenId: () => gardenId,
      getRole: () => role,
      originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
      loadHandlers: async () => handlers,
      tools: TOOLS,
    });
    script({ tool: "get_garden_state" }, { text: "stale answer" });
    const sending = chat.send("go", { locale: "en" });
    await until(() => handlers.get_garden_state.execute.mock.calls.length === 1, "tool started");
    chat.reset();
    gate.resolve({ ok: true, data: {} });
    await sending;
    await wait(30);
    expect(messages()).toHaveLength(0);
    expect(provider.modelCalls).toHaveLength(1);
  });

  it("forgets the conversation: the next chat does not carry the old turns", async () => {
    script({ text: "old answer" }, { text: "new answer" });
    await chat.send("old", { locale: "en" });
    chat.reset();
    await chat.send("new", { locale: "en" });
    const second = JSON.parse(provider.modelCalls[1].body).messages as { content: string }[];
    expect(second.some((m) => m.content === "old answer")).toBe(false);
  });

  it("uses the garden active when the message is sent, never one the model names", async () => {
    gardenId = "garden-2";
    handlers.get_garden_state.inputSchema = {
      type: "object",
      properties: { gardenId: { type: "string" } },
      additionalProperties: false,
    };
    script({ tool: "get_garden_state", args: { gardenId: "other" } }, { text: "ok" });
    await chat.send("hi", { locale: "en" });
    expect(handlers.get_garden_state.execute.mock.calls[0][1]).toMatchObject({
      gardenId: "garden-2",
    });
  });
});

describe("the conversation stays out of our server (R7)", () => {
  it("sends only public GETs to our origin, no key, no text; messages go to the provider only", async () => {
    script({ tool: "get_garden_state" }, { text: "The answer is 42." });
    await chat.send("A very private question", { locale: "en" });

    const ours = provider.requests.filter((r) => r.url.startsWith(APP_ORIGIN));
    expect(ours.length).toBeGreaterThan(0);
    for (const r of ours) {
      expect(r.method).toBe("GET");
      expect(r.url).toMatch(/^http:\/\/app\.test\/api\/assistant\/agent\/[\w.-]+$/);
      expect(r.body).toBe("");
      expect(JSON.stringify(r.headers).toLowerCase()).not.toMatch(/authorization|cookie|key/);
      expect(r.url).not.toContain(FAKE_KEY);
      expect(r.url).not.toContain("private");
    }
    // Everything else went to the provider's host: the model calls carry text and key.
    const others = provider.requests.filter((r) => !r.url.startsWith(APP_ORIGIN));
    for (const r of others) expect(new URL(r.url).host).toBe("provider.test");
    const withKey = provider.requests.filter((r) => JSON.stringify(r.headers).includes(FAKE_KEY));
    expect(withKey.length).toBeGreaterThan(0);
    expect(withKey.every((r) => r.url === `${PROVIDER_ROUTER}/chat/completions`)).toBe(true);
    // The unauthenticated probe of the provider origin carries nothing.
    for (const r of others.filter((o) => o.method === "GET")) {
      expect(JSON.stringify(r.headers)).not.toContain(FAKE_KEY);
      expect(r.body).toBe("");
    }
  });

  it("hands tool handlers nothing but the model's arguments and the garden id", async () => {
    script({ tool: "list_care_rules", args: { species: "pear" } }, { text: "ok" });
    await chat.send("A very private question", { locale: "en" });
    const calls = handlers.list_care_rules.execute.mock.calls;
    expect(JSON.stringify(calls)).not.toMatch(/private|test-not-a-key|Answer in/);
  });

  it("never logs the key or the messages", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    script({ status: 401, body: FAKE_KEY }, { text: "fine" });
    await chat.send("A very private question", { locale: "en" });
    await chat.send("again", { locale: "en" });
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    spies.forEach((s) => s.mockRestore());
    expect(logged).not.toContain(FAKE_KEY);
    expect(logged).not.toContain("private");
  });
});

describe("errors the user can act on (AI-12)", () => {
  function controllerWith(extra: Partial<ConstructorParameters<typeof ConversationController>[0]>) {
    return new ConversationController({
      getSetup: () => setup,
      getGardenId: () => gardenId,
      getRole: () => role,
      getPrefs: () => prefs,
      loadNames: async () => names,
      originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
      loadHandlers: async () => handlers,
      tools: TOOLS,
      loadRuntime: loadRuntimeFromDisk,
      ...extra,
    });
  }

  it("ends a model call that gets no answer in time with a timeout, and the box is free again", async () => {
    chat = controllerWith({ timeoutMs: 40 });
    script({ hang: true });
    await chat.send("slow one", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "timeout" });
    expect(chat.getSnapshot().busy).toBe(false);
  });

  it("is a stop, not a timeout, when the user stops before the limit", async () => {
    chat = controllerWith({ timeoutMs: 5_000 });
    script({ hang: true });
    const sending = chat.send("slow one", { locale: "en" });
    await until(() => provider.modelCalls.length === 1, "model call");
    chat.stop();
    await sending;
    expect(last()).toMatchObject({ kind: "stopped" });
  });

  it("uses 90 seconds by default", async () => {
    const { MODEL_TIMEOUT_MS } = await import("./chat-errors");
    expect(MODEL_TIMEOUT_MS).toBe(90_000);
  });

  it("tells the user when the model cannot use tools", async () => {
    script({ status: 404, body: "No endpoints found that support tool use" });
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "noTools" });
  });

  it("says the assistant could not be loaded when the runtime is missing", async () => {
    chat = controllerWith({
      loadRuntime: async () => {
        throw new TypeError("Failed to fetch dynamically imported module");
      },
    });
    await chat.send("hi", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "runtimeLoad" });
    expect(chat.getSnapshot().busy).toBe(false);
    // Nothing went to the provider, and the next try loads again.
    expect(provider.requests).toHaveLength(0);
  });

  it("never puts the key in an error message, for any kind", async () => {
    const replies: ScriptedReply[] = [
      { status: 401, body: `key ${FAKE_KEY} is wrong` },
      { status: 403, body: FAKE_KEY },
      { status: 429, body: FAKE_KEY },
      { status: 404, body: `tools not supported ${FAKE_KEY}` },
      { status: 500, body: FAKE_KEY },
      { offline: true },
    ];
    for (const reply of replies) {
      script(reply);
      await chat.send("hi", { locale: "en" });
    }
    expect(JSON.stringify(chat.getSnapshot())).not.toContain(FAKE_KEY);
    expect(
      messages()
        .filter((m) => m.role === "assistant")
        .map((m) => (m as { error: string }).error),
    ).toEqual(["keyRejected", "keyRejected", "rateLimited", "noTools", "generic", "network"]);
  });

  it("keeps the question after a rejected key and sends it again once the key is fixed", async () => {
    script({ status: 401 });
    await chat.send("Which tasks are overdue?", { locale: "en" });
    expect(last()).toMatchObject({ kind: "error", error: "keyRejected", kept: true });
    const calls = provider.modelCalls.length;

    // Nothing changed yet: no resend.
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);

    setup = { ...SETUP, key: "test-not-a-key-2" };
    script({ text: "Two tasks." });
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(true);
    await until(() => !chat.getSnapshot().busy, "resent turn");

    expect(provider.modelCalls).toHaveLength(calls + 1);
    expect(provider.modelCalls.at(-1)!.headers.authorization).toBe("Bearer test-not-a-key-2");
    // The question appears once; the error line is replaced by the answer.
    expect(messages().filter((m) => m.role === "user")).toHaveLength(1);
    expect(messages().some((m) => m.role === "assistant" && m.kind === "error")).toBe(false);
    expect(last()).toMatchObject({ kind: "text", text: "Two tasks." });
    // Only once.
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);
  });

  it("does not resend when the user asked something else or started a new chat", async () => {
    script({ status: 401 }, { text: "ok" });
    await chat.send("first", { locale: "en" });
    setup = { ...SETUP, key: "test-not-a-key-2" };
    await chat.send("second", { locale: "en" });
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);

    setup = SETUP;
    script({ status: 401 });
    await chat.send("third", { locale: "en" });
    chat.reset();
    setup = { ...SETUP, key: "test-not-a-key-3" };
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);
  });

  it("keeps the question only for a rejected key", async () => {
    script({ status: 429 });
    await chat.send("hi", { locale: "en" });
    expect(last()).not.toHaveProperty("kept");
  });

  it("shows the errors.* key of a failed server action on its step", async () => {
    handlers.create_task.execute.mockResolvedValue({ ok: false, error: "notFound" });
    script({ tool: "create_task" }, { text: "Could not." });
    await chat.send("add", { locale: "en" });
    expect(last()).toMatchObject({ steps: [{ status: "failed", error: "notFound" }] });
  });

  it("repeats the same failed action at most 2 times, then refuses without calling it", async () => {
    handlers.get_garden_state.execute.mockResolvedValue({ ok: false, error: "generic" });
    script(
      { tool: "get_garden_state" },
      { tool: "get_garden_state" },
      { tool: "get_garden_state" },
      { tool: "get_garden_state" },
      { text: "I could not save it." },
    );
    await chat.send("add", { locale: "en" });
    // First try plus two repeats; the fourth is not sent to the server action.
    expect(handlers.get_garden_state.execute).toHaveBeenCalledTimes(3);
    const { result } = JSON.parse(toolMessages().at(-1)!.content);
    expect(result).toMatchObject({ ok: false, error: "retryLimit", saved: false });
    expect(last()).toMatchObject({ kind: "text", text: "I could not save it." });
  });

  it("caps per tool: changing the arguments each time does not reset the count", async () => {
    handlers.list_care_rules.execute.mockResolvedValue({ ok: false, error: "generic" });
    script(
      { tool: "list_care_rules", args: { species: "a" } },
      { tool: "list_care_rules", args: { species: "b" } },
      { tool: "list_care_rules", args: { species: "c" } },
      { tool: "list_care_rules", args: { species: "d" } },
      { text: "Stopped." },
    );
    await chat.send("care", { locale: "en" });
    expect(handlers.list_care_rules.execute).toHaveBeenCalledTimes(3);
    expect(last()).toMatchObject({
      steps: [
        { error: "generic" },
        { error: "generic" },
        { error: "generic" },
        { error: "retryLimit" },
      ],
    });
  });

  it("has an errors.retryLimit text in both languages that does not say try again", async () => {
    const [lt, en] = await Promise.all([
      import("../../../messages/lt.json"),
      import("../../../messages/en.json"),
    ]);
    expect(en.errors.retryLimit).toMatch(/stopped repeating/);
    expect(en.errors.retryLimit).not.toMatch(/try again/i);
    expect(lt.errors.retryLimit).toBeTruthy();
  });

  it("clears the 'kept' promise on an older error once that question is abandoned", async () => {
    script({ status: 401 }, { text: "ok" });
    await chat.send("first", { locale: "en" });
    expect(messages().at(-1)).toMatchObject({ kept: true });
    await chat.send("second", { locale: "en" });
    expect(messages().some((m) => m.role === "assistant" && m.kind === "error" && m.kept)).toBe(
      false,
    );
    setup = { ...SETUP, key: "test-not-a-key-2" };
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);
  });

  it("keeps the question when the runtime does not load and sends it on retry", async () => {
    let fail = true;
    chat = controllerWith({
      loadRuntime: async () => {
        if (fail) throw new TypeError("Failed to fetch");
        return loadRuntimeFromDisk();
      },
    });
    await chat.send("Which tasks are overdue?", { locale: "en" });
    expect(last()).toMatchObject({ error: "runtimeLoad", kept: true });
    // A key change does not resend a runtime failure.
    setup = { ...SETUP, key: "test-not-a-key-2" };
    expect(chat.resumeAfterKeyFix({ locale: "en" })).toBe(false);
    fail = false;
    script({ text: "Two." });
    expect(chat.retryKept({ locale: "en" })).toBe(true);
    await until(() => !chat.getSnapshot().busy, "retry");
    expect(messages().filter((m) => m.role === "user")).toHaveLength(1);
    expect(last()).toMatchObject({ kind: "text", text: "Two." });
    expect(chat.retryKept({ locale: "en" })).toBe(false);
  });

  it("counts retries per turn: a new question may try the action again", async () => {
    handlers.create_task.execute.mockResolvedValue({ ok: false, error: "generic" });
    script({ tool: "create_task" }, { text: "no" });
    await chat.send("one", { locale: "en" });
    script({ tool: "create_task" }, { text: "no" });
    await chat.send("two", { locale: "en" });
    expect(handlers.create_task.execute).toHaveBeenCalledTimes(2);
  });
});
