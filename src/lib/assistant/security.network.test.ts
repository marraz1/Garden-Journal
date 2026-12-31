// @vitest-environment jsdom
// @vitest-environment-options {"url": "http://app.test/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CarePlanSuggestion } from "@/lib/care/app-plan";

const h = vi.hoisted(() => ({
  garden: vi.fn(),
  create: vi.fn(),
  complete: vi.fn(),
  undo: vi.fn(),
  reschedule: vi.fn(),
  addPlant: vi.fn(),
  openPage: vi.fn(),
  suggest: vi.fn(),
  accept: vi.fn(),
  rules: vi.fn(),
}));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.garden }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: h.rules }));
vi.mock("@/actions/tasks", () => ({ rescheduleTask: h.reschedule }));
vi.mock("@/actions/assistant-tasks", () => ({
  createTaskForAssistant: h.create,
  completeTaskForAssistant: h.complete,
  undoCompleteTaskForAssistant: h.undo,
}));
vi.mock("@/actions/assistant-plants", () => ({ addPlantFromAssistant: h.addPlant }));
vi.mock("@/actions/assistant-links", () => ({ openPageForAssistant: h.openPage }));
vi.mock("@/actions/care-plan", () => ({
  suggestCarePlan: h.suggest,
  acceptCarePlanReport: h.accept,
}));

import { ASSISTANT_HANDLERS } from "./handlers";
import { ConversationController, type RuntimeModules } from "./conversation";
import {
  APP_STORAGE_KEYS,
  OPENROUTER_PENDING_KEY,
  OTARI_PENDING_KEY,
  SETUP_STORAGE_KEY,
  loadSetup,
  saveSetup,
  savePrefs,
  type AiSetup,
} from "./ai-storage";
import { testConnection } from "./ai-test-request";
import { OTARI_ENDPOINTS, finishConnect, hasPendingConnect, startConnect } from "./ai-connect";
import { namesFromGardenState } from "./confirmation";
import { trimGardenState } from "./garden-state";
import { ASSISTANT_TOOLS } from "./tools";
import {
  APP_ORIGIN,
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type RecordedRequest,
  type ScriptedReply,
} from "./testing/fake-provider";

/**
 * AI-25 (#351), AC "The network log of a full session shows the key only in requests to the provider".
 *
 * A scripted conversation runs through the REAL controller, engine and handlers, with `fetch`
 * replaced by the fake provider (which records every request) and every server action replaced by a
 * recorder (which sees exactly what the browser would POST to the app). The key is the literal
 * `test-not-a-key`. The session covers: saving the setup, the connection test, reading the garden,
 * creating and completing a task (with the confirmation card), a care plan review, a link, and a
 * provider that rejects the key.
 *
 * What is asserted is the "network log" of that session. A real browser's DevTools network panel is
 * the QA step (docs/assistant/security-verification.md); this test is what keeps it true on every build.
 * No network, no real key, no cost.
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

const GARDEN = trimGardenState({
  today: "2027-01-15",
  garden: { id: "garden-1", name: "Home" },
  objects: [],
  beds: [{ id: "b1", name: "Tomato bed", objectId: null, sunExposure: null, notes: null }],
  plants: [],
  tasks: [
    {
      id: "t1",
      title: "Water",
      notes: null,
      type: "watering",
      dueDate: "2027-01-20",
      recurring: false,
      bedId: "b1",
      plantId: null,
      objectId: null,
    },
  ],
  totals: { objects: 0, beds: 1, plants: 0, tasks: 1 },
});

const PLAN = {
  planVersion: "v1",
  today: "2027-01-15",
  matchedPlants: 1,
  tasks: [
    {
      proposalId: "rule1@p1@2027-03-01",
      plantId: "p1",
      plantLabel: "Apple tree",
      type: "pruning",
      title: "Prune",
      dueDate: "2027-03-01",
      windowEnd: "2027-03-31",
      recurrence: null,
      recurrenceEndsAt: null,
      notice: null,
      source: { title: "LAMMC", url: "https://example.org/lammc" },
    },
  ],
} as unknown as CarePlanSuggestion;

const realFetch = globalThis.fetch;
let provider: FakeProvider;
let chat: ConversationController;
const consoleOut: string[] = [];

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 600; i++) {
    if (condition()) return;
    await wait(5);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
const script = (...replies: ScriptedReply[]) => (provider.script = replies);
const pending = () => chat.getSnapshot().pending;

/** Everything the browser would have sent to the app's server actions, as the wire would carry it. */
const serverActionPayloads = () =>
  Object.entries(h).flatMap(([name, fn]) =>
    fn.mock.calls.map((args) => `${name}: ${JSON.stringify(args)}`),
  );

const PROVIDER_ORIGIN = new URL(PROVIDER_ROUTER).origin;
const toProvider = (r: RecordedRequest) => new URL(r.url).origin === PROVIDER_ORIGIN;
/** The calls that carry the key: the router's own API (chat/completions), not the host's other paths. */
const toRouterApi = (r: RecordedRequest) => r.url.startsWith(`${PROVIDER_ROUTER}/`);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  consoleOut.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
      consoleOut.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    });
  provider = new FakeProvider(ASSISTANT_TOOLS);
  globalThis.fetch = provider.fetch as typeof fetch;
  for (const m of Object.values(h)) m.mockReset();
  h.garden.mockResolvedValue({ ok: true, data: GARDEN });
  h.create.mockResolvedValue({
    ok: true,
    data: { id: "new1", title: "Water", dueDate: "2027-01-22", type: "watering" },
  });
  h.complete.mockResolvedValue({
    ok: true,
    data: { taskId: "t1", alreadyDone: false, next: null },
  });
  h.suggest.mockResolvedValue({ ok: true, data: PLAN });
  h.accept.mockResolvedValue({
    ok: true,
    data: {
      created: 1,
      alreadyAdded: 0,
      createdTasks: [{ taskId: "x1", proposalId: PLAN.tasks[0].proposalId }],
    },
  });
  h.openPage.mockResolvedValue({
    ok: true,
    data: { target: "bed", path: "/beds/b1", title: "Tomato bed" },
  });
  h.rules.mockResolvedValue({ ok: true, data: { found: false } });

  // The real storage module, as the setup screen uses it. The key is only ever written here.
  expect(saveSetup(SETUP)).toBe(true);
  expect(savePrefs({ askBeforeChange: true })).toBe(true);
  chat = new ConversationController({
    loadRuntime: loadRuntimeFromDisk,
    getSetup: () => loadSetup(),
    getGardenId: () => "garden-1",
    getRole: () => "editor",
    getPrefs: () => ({ askBeforeChange: true }),
    loadNames: async () => namesFromGardenState(GARDEN),
    originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
    loadHandlers: async () => ASSISTANT_HANDLERS,
    tools: ASSISTANT_TOOLS,
  });
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

/** Runs the whole journey; returns once the last turn is finished. */
async function fullSession() {
  // 1. "Save and start": the connection test, before anything else.
  script({ text: "pong" });
  await testConnection(
    { router: SETUP.router, model: SETUP.model, key: SETUP.key },
    { fetch: provider.fetch as typeof fetch, ownOrigin: APP_ORIGIN },
  );

  // 2. Read the garden and answer.
  script({ tool: "get_garden_state" }, { text: "You have one open task." });
  await chat.send("what is open?", { locale: "en" });

  // 3. Add a task: the card, then Confirm.
  script(
    { tool: "create_task", args: { title: "Water", dueDate: "2027-01-22", type: "watering" } },
    { text: "Added." },
  );
  const adding = chat.send("add a watering task", { locale: "en" });
  await until(() => pending() !== null, "task card");
  chat.answer(pending()!.id, true);
  await adding;

  // 4. Complete a task: the card, then Confirm.
  script({ tool: "complete_task", args: { taskId: "t1" } }, { text: "Done." });
  const completing = chat.send("done with watering", { locale: "en" });
  await until(() => pending() !== null, "complete card");
  chat.answer(pending()!.id, true);
  await completing;

  // 5. The spring plan: preview, review card, Add.
  script(
    { tool: "preview_care_plan" },
    { tool: "apply_care_plan", args: {} },
    { text: "Saved one task." },
  );
  const planning = chat.send("plan my spring", { locale: "en" });
  await until(() => pending()?.review !== undefined, "review card");
  await chat.answerReview(pending()!.id, [PLAN.tasks[0].proposalId]);
  await planning;

  // 6. A link, and a care question with no rule.
  script(
    { tool: "open_page", args: { target: "bed", id: "b1" } },
    { tool: "list_care_rules", args: { species: "apple" } },
    { text: "Here is the bed." },
  );
  await chat.send("show the tomato bed", { locale: "en" });

  // 7. The provider rejects the key (it may echo what it was sent: the app must not show it).
  script({ status: 401, body: `{"error":"invalid key ${FAKE_KEY}"}` });
  await chat.send("one more", { locale: "en" });
}

describe("the network log of a full session", () => {
  it("shows the key only in the Authorization header of requests to the provider", async () => {
    await fullSession();

    const log = provider.requests;
    const toProviders = log.filter(toProvider);
    const toApp = log.filter((r) => !toProvider(r));
    // The session really went over both kinds of request (the test is not vacuous).
    expect(toProviders.length).toBeGreaterThanOrEqual(10);
    expect(toApp.length).toBeGreaterThanOrEqual(1);
    expect(log.some((r) => r.url === `${PROVIDER_ROUTER}/chat/completions`)).toBe(true);
    expect(toProviders.filter(toRouterApi).length).toBeGreaterThanOrEqual(10);

    // Nothing went anywhere but the app and the provider.
    expect(toProviders.length + toApp.length).toBe(log.length);
    for (const r of toProviders) {
      // To the provider: the key is never in the URL, a body or another header.
      expect(r.url).not.toContain(FAKE_KEY);
      expect(r.body).not.toContain(FAKE_KEY);
      const others = { ...r.headers };
      delete others.authorization;
      expect(JSON.stringify(others), r.url).not.toContain(FAKE_KEY);
      if (toRouterApi(r)) {
        // The router's API: the key is in the Authorization header, as a bearer token.
        expect(r.headers.authorization, r.url).toBe(`Bearer ${FAKE_KEY}`);
      } else {
        // The runtime also asks the provider's host for /agent-manifest.json to learn whether the
        // router is a published mock. That request carries no credentials at all.
        expect(r.url).toBe(`${PROVIDER_ORIGIN}/agent-manifest.json`);
        expect(r.headers.authorization).toBeUndefined();
      }
    }
    for (const r of toApp) {
      // To our own origin: not in the URL, the body, any header, and no Authorization header at all.
      expect(JSON.stringify(r), r.url).not.toContain(FAKE_KEY);
      expect(r.headers.authorization, r.url).toBeUndefined();
      expect(r.headers.cookie ?? "", r.url).not.toContain(FAKE_KEY);
      expect(r.url.startsWith(APP_ORIGIN), r.url).toBe(true);
    }
  });

  it("sends the key to no server action, in no argument, however the call came about", async () => {
    await fullSession();
    const payloads = serverActionPayloads();
    // The session did call the actions (create, complete, plan, save, link...).
    expect(h.garden).toHaveBeenCalled();
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.complete).toHaveBeenCalledTimes(1);
    expect(h.accept).toHaveBeenCalledTimes(1);
    expect(h.openPage).toHaveBeenCalled();
    expect(payloads.length).toBeGreaterThanOrEqual(6);
    for (const p of payloads) {
      expect(p).not.toContain(FAKE_KEY);
      expect(p).not.toMatch(/authorization|bearer|api[-_]?key|gj-ai-setup/i);
    }
    // What the actions are given is the garden id, the locale and the model's arguments: nothing else.
    for (const call of h.create.mock.calls) expect(call).toHaveLength(2);
    expect(h.create.mock.calls[0][0]).toBe("garden-1");
  });

  it("keeps the key out of the page, the cookies, the console and the chat state", async () => {
    await fullSession();
    expect(document.cookie).not.toContain(FAKE_KEY);
    expect(document.documentElement.outerHTML).not.toContain(FAKE_KEY);
    expect(JSON.stringify(chat.getSnapshot())).not.toContain(FAKE_KEY);
    expect(consoleOut.join("\n")).not.toContain(FAKE_KEY);
    // The rejected key's turn ended with a message the user can read, without the provider's echo.
    const texts = JSON.stringify(chat.getSnapshot().messages);
    expect(texts).not.toContain("invalid key");
  });

  it("keeps the key in one storage entry, gj-ai-setup-v1, and in no other", async () => {
    await fullSession();
    const holders: string[] = [];
    for (const [name, store] of [
      ["localStorage", localStorage],
      ["sessionStorage", sessionStorage],
    ] as const) {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i)!;
        if ((store.getItem(k) ?? "").includes(FAKE_KEY) || k.includes(FAKE_KEY))
          holders.push(`${name}:${k}`);
      }
    }
    expect(holders).toEqual([`localStorage:${SETUP_STORAGE_KEY}`]);
    // The demo's names are never written by the app.
    for (const k of Object.keys(localStorage)) expect(k).not.toMatch(/^nsweb/);
    expect(APP_STORAGE_KEYS).toContain(SETUP_STORAGE_KEY);
  });

  it("the check can fail: a request that leaked the key would be caught", () => {
    const leaky: RecordedRequest = {
      url: `${APP_ORIGIN}/api/x?key=${FAKE_KEY}`,
      method: "POST",
      headers: { authorization: `Bearer ${FAKE_KEY}` },
      body: "",
    };
    expect(JSON.stringify(leaky)).toContain(FAKE_KEY);
    expect(toProvider(leaky)).toBe(false);
  });
});

/**
 * The "Connect without a key" flow (PKCE), run for real against the fake provider. The provider
 * sends the browser back with a one-time `code` in our address; the key arrives only in the body of
 * the answer to a POST the browser makes straight to the provider.
 */
describe("the Connect (PKCE) flow inside the same network log", () => {
  const CODE = "one-time-code-123";

  it("keeps the code in our address only until it is replaced, and the key in the provider's answer and gj-ai-setup-v1", async () => {
    localStorage.clear();
    expect(loadSetup()).toBeNull();
    const log: RecordedRequest[] = [];
    /** EVERY request made while starting and finishing the connection, whatever its target. */
    const everything: RecordedRequest[] = [];
    const addresses: string[] = [];
    const realReplace = history.replaceState.bind(history);
    vi.spyOn(history, "replaceState").mockImplementation((state, unused, url) => {
      addresses.push(String(url));
      realReplace(state, unused, url);
    });
    const tokenUrl = OTARI_ENDPOINTS["otari-us"].token;
    const connectFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const seenHeaders: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => (seenHeaders[k] = v));
      everything.push({
        url: new URL(url).href,
        method: (init?.method ?? "GET").toUpperCase(),
        headers: seenHeaders,
        body: typeof init?.body === "string" ? init.body : String(init?.body ?? ""),
      });
      if (url === tokenUrl) {
        const headers = seenHeaders;
        log.push({ url, method: "POST", headers, body: String(init?.body ?? "") });
        // The provider's answer carries the key (a response body, not a request).
        return Response.json({ access_token: FAKE_KEY });
      }
      return provider.fetch(input, init);
    }) as typeof fetch;
    const page = () => ({
      origin: APP_ORIGIN,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    });
    let sentTo = "";
    const deps = {
      session: sessionStorage,
      get page() {
        return page();
      },
      assign: (u: string) => (sentTo = u),
      replaceAddress: (a: string) => history.replaceState(null, "", a),
      fetch: connectFetch,
      crypto: globalThis.crypto,
      now: () => Date.now(),
      available: true,
    };

    // 1. Start: the user is sent to the provider. Nothing secret exists yet.
    expect(await startConnect("otari-us", "fake-model", deps)).toEqual({ ok: true });
    const out = new URL(sentTo);
    expect(out.origin).toBe("https://api.otari.ai");
    expect(sentTo).not.toContain(FAKE_KEY);
    const state = out.searchParams.get("state")!;
    expect(sessionStorage.getItem(OTARI_PENDING_KEY)).toContain("verifier");
    // The verifier stays in this tab: it is not in the address that leaves for the provider.
    const pendingVerifier = JSON.parse(sessionStorage.getItem(OTARI_PENDING_KEY)!).verifier;
    expect(sentTo).not.toContain(pendingVerifier);

    // 2. The provider sends the user back: the code is briefly in our address.
    realReplace(
      null,
      "",
      `/?code=${CODE}&state=${state}&iss=${encodeURIComponent("https://api.otari.ai")}`,
    );
    expect(location.search).toContain(CODE);

    // 3. Finish: the address is cleaned first, then the code is exchanged at the provider.
    const result = await finishConnect(deps);
    expect(result).toMatchObject({ status: "connected" });
    expect(addresses.length).toBe(1);
    expect(addresses[0]).not.toMatch(/code=|state=|iss=/);
    expect(location.search).toBe("");
    expect(location.href).not.toContain(CODE);
    expect(history.state).toBeNull();

    // 3b. The whole connection made exactly one request: the token exchange at the provider. Nothing
    // went to our origin, and no request anywhere (URL, body, headers) carries the key.
    expect(everything.map((r) => r.url)).toEqual([tokenUrl]);
    expect(everything.filter((r) => r.url.startsWith(APP_ORIGIN))).toEqual([]);
    expect(JSON.stringify(everything)).not.toContain(FAKE_KEY);
    expect(provider.requests).toEqual([]);

    // 4. The exchange went to the provider only, carried the code and not the key, no credentials.
    expect(log).toHaveLength(1);
    expect(new URL(log[0].url).origin).toBe("https://api.otari.ai");
    expect(log[0].body).toContain(CODE);
    expect(log[0].body).not.toContain(FAKE_KEY);
    expect(log[0].headers.authorization).toBeUndefined();
    expect(log[0].headers.cookie).toBeUndefined();

    // 5. Storage: the pending sign-in is gone, the key is only in gj-ai-setup-v1.
    expect(sessionStorage.getItem(OTARI_PENDING_KEY)).toBeNull();
    expect(hasPendingConnect(sessionStorage)).toBe(false);
    expect(loadSetup()?.key).toBe(FAKE_KEY);
    const holders: string[] = [];
    for (const [name, store] of [
      ["localStorage", localStorage],
      ["sessionStorage", sessionStorage],
    ] as const)
      for (let i = 0; i < store.length; i++)
        if ((store.getItem(store.key(i)!) ?? "").includes(FAKE_KEY))
          holders.push(`${name}:${store.key(i)}`);
    expect(holders).toEqual([`localStorage:${SETUP_STORAGE_KEY}`]);
    expect(document.cookie + document.documentElement.outerHTML).not.toContain(FAKE_KEY);

    // 6. A chat turn with the connected setup: the key goes only to the router, the code nowhere.
    provider.requests.length = 0;
    script({ text: "Hello." });
    await chat.send("hi", { locale: "en" });
    const router = loadSetup()!.router;
    const chatCalls = provider.requests.filter((r) => r.url.startsWith(`${router}/`));
    expect(chatCalls.length).toBeGreaterThanOrEqual(1);
    for (const r of provider.requests) {
      expect(r.url).not.toContain(CODE);
      expect(r.body).not.toContain(CODE);
      if (r.url.startsWith(`${router}/`)) {
        expect(r.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
        expect(r.url + r.body).not.toContain(FAKE_KEY);
      } else {
        expect(JSON.stringify(r)).not.toContain(FAKE_KEY);
      }
    }
    expect(consoleOut.join("\n")).not.toContain(FAKE_KEY);
    expect(consoleOut.join("\n")).not.toContain(CODE);
  });

  it("a returning page whose state does not match saves nothing and cleans the address", async () => {
    localStorage.clear();
    const deps = {
      session: sessionStorage,
      page: { origin: APP_ORIGIN, pathname: "/", search: "", hash: "" },
      assign: () => {},
      replaceAddress: (a: string) => history.replaceState(null, "", a),
      fetch: provider.fetch as typeof fetch,
      crypto: globalThis.crypto,
      now: () => Date.now(),
      available: true,
    };
    await startConnect("openrouter", "m", deps);
    history.replaceState(null, "", `/?code=${CODE}&state=wrong`);
    const result = await finishConnect({
      ...deps,
      page: { origin: APP_ORIGIN, pathname: "/", search: location.search, hash: "" },
    });
    expect(result).toMatchObject({ status: "failed", reason: "stateMismatch" });
    expect(location.search).toBe("");
    expect(loadSetup()).toBeNull();
    expect(sessionStorage.getItem(OPENROUTER_PENDING_KEY)).toBeNull();
    // No request left the page at all (nothing to exchange).
    expect(provider.requests).toEqual([]);
  });
});
