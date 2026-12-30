// node --test agent/tests/llm-settings.test.mjs
// AW-56 (#98): the visitor-facing side of the runtime's AI model settings and chat form:
// error kinds, the Lithuanian chat form, Cancel, "Delete setup" forgetting the tab's key,
// the network line. DOM stand-ins and the runtime's real byok.js over in-memory storage; no
// model is called, no real key is used (only the fake string below) and nothing touches the
// network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { root as repoRoot } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(repoRoot, ...p), "utf8");
const FAKE_KEY = "test-not-a-key";

/** The smallest element the module touches. */
class El {
  constructor(id = "") {
    this.id = id;
    this.attrs = {};
    this.dataset = {};
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.className = "";
    this.title = "";
    this.listeners = [];
    this.append = () => {};
  }
  getAttribute(name) {
    return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  addEventListener(type, fn, capture = false) {
    this.listeners.push({ type, fn, capture: capture === true });
  }
  querySelector(selector) {
    return this.map?.[selector] ?? null;
  }
  /** Fire click handlers the way a browser orders them: capture first, then bubble. */
  click(target) {
    const event = { target };
    for (const l of this.listeners.filter((x) => x.type === "click" && x.capture)) l.fn(event);
    target.click?.();
    for (const l of this.listeners.filter((x) => x.type === "click" && !x.capture)) l.fn(event);
  }
}

function makeChat() {
  const rootEl = new El("agent-app");
  const bar = new El();
  const input = new El("ns-input");
  const send = new El("ns-send");
  send.textContent = "Send";
  send.after = (el) => {
    rootEl.map["#assistant-cancel"] = el;
  };
  const newChat = new El("ns-newchat");
  newChat.textContent = "New chat";
  const hint = new El("ns-profile-hint");
  const msgs = new El("ns-msgs");
  const select = new El("ns-profile");
  const del = new El("ns-delete-profile");
  del.closest = (selector) => (selector === "#ns-delete-profile" ? del : null);
  const badge = new El();
  badge.className = "ns-llmbadge pending";
  badge.textContent = "LLM configured — awaiting verification";
  bar.dataset.turnActive = "false";
  bar.map = { "#ns-send": send };
  rootEl.map = {
    ".ns-inputbar": bar,
    "#ns-input": input,
    "#ns-send": send,
    "#ns-newchat": newChat,
    "#ns-profile-hint": hint,
    "#ns-msgs": msgs,
    "#ns-profile": select,
    "#ns-delete-profile": del,
    ".ns-llmbadge": badge,
  };
  return { rootEl, bar, input, send, newChat, hint, msgs, select, del, badge };
}

const statuses = [];
globalThis.document = {
  createElement: () => new El(),
  querySelector: () => null,
};
const { LlmSettings, ERROR_KINDS, CHECK_MARKS, page } = await import("../src/llm-settings.js");
const { dictionaries, setLocale, t } = await import("../src/i18n.js");

function attach(options = {}) {
  const chat = makeChat();
  statuses.length = 0;
  const calls = { cleared: 0, reloaded: 0, selected: [] };
  const store = { profiles: [{ id: "p1", key: FAKE_KEY }] };
  let tabKey = FAKE_KEY;
  const byok = {
    loadByokStore: () => ({ profiles: [...store.profiles] }),
    loadTabByokSetup: () => ({ key: tabKey, router: "", model: "" }),
    saveTabByokSetup: (setup) => {
      assert.equal(setup, null, "only ever clears");
      calls.cleared += 1;
      tabKey = "";
    },
    selectByokProfile: (id) => calls.selected.push(id),
    ...options.byok,
  };
  const llm = options.llm ?? { chat: async () => ({ content: "ok" }) };
  const engine = { byokKey: FAKE_KEY, top: { llm }, ...options.engine };
  page.reload = () => {
    calls.reloaded += 1;
  };
  LlmSettings.reset();
  LlmSettings.attach(engine, {
    root: chat.rootEl,
    needsKey: options.needsKey ?? false,
    setStatus: (key) => statuses.push(key),
    byok,
  });
  chat.select.value = "p1";
  return { ...chat, engine, byok, calls, store, llm, setTab: (k) => (tabKey = k) };
}

test.beforeEach(() => setLocale("en"));

test("errors are sorted by the properties the runtime sets, not by its wording", () => {
  const cases = [
    [{ status: 401 }, "auth"],
    [{ status: 403 }, "auth"],
    [{ status: 429 }, "rate"],
    [{ status: 500 }, "other"],
    [{ code: "LLM_NETWORK_ERROR" }, "network"],
    [{ name: "TimeoutError" }, "timeout"],
    [{ name: "StoppedError" }, "cancelled"],
    [new TypeError("network error"), "dropped"],
    [Object.assign(new TypeError("Failed to fetch"), { code: "LLM_NETWORK_ERROR" }), "network"],
    [new Error("the word 401 and 429 and timeout in the text"), "other"],
    [null, "other"],
  ];
  for (const [error, kind] of cases) assert.equal(LlmSettings.classify(error), kind);
});

test("every error kind has a status text in both languages, and the lt text is its own", () => {
  for (const kind of ERROR_KINDS) {
    const key = `assistant.status.error.${kind}`;
    assert.ok(dictionaries.en[key]?.trim(), `en.${key}`);
    assert.ok(dictionaries.lt[key]?.trim(), `lt.${key}`);
    assert.notEqual(dictionaries.lt[key], dictionaries.en[key]);
  }
  assert.match(t("assistant.status.error.auth"), /401/);
  assert.match(t("assistant.status.error.rate"), /429/);
  assert.match(t("assistant.status.error.timeout"), /90/);
  assert.match(t("assistant.status.error.network"), /CORS/);
});

test("chat form: with no key the input says a key is needed; named for assistive technology", () => {
  const c = attach({ needsKey: true });
  assert.equal(c.input.getAttribute("placeholder"), t("assistant.input.needsKey"));
  assert.equal(c.input.getAttribute("aria-label"), t("assistant.input.label"));
  assert.match(t("assistant.input.needsKey"), /API key/);
});

test("chat form: Lithuanian replaces the runtime's English placeholder and button text", () => {
  const c = attach();
  setLocale("lt");
  c.input.setAttribute("placeholder", "Type a request…"); // the runtime resets it after a turn
  c.bar.dataset.turnActive = "false";
  LlmSettings.refresh();
  assert.equal(c.input.getAttribute("placeholder"), "Įveskite užklausą…");
  assert.equal(c.send.textContent, "Siųsti");
  assert.equal(c.newChat.textContent, "Naujas pokalbis");
  // The runtime sets "Update" and its guidance placeholder while a turn runs.
  c.bar.dataset.turnActive = "true";
  c.send.textContent = "Update";
  LlmSettings.refresh();
  assert.equal(c.send.textContent, "Atnaujinti");
  assert.equal(c.input.getAttribute("placeholder"), t("assistant.input.steer", {}, "lt"));
  // Back to English on a language switch.
  setLocale("en");
  c.bar.dataset.turnActive = "false";
  c.send.textContent = "Atnaujinti"; // the runtime would write "Send" itself
  LlmSettings.refresh();
  assert.equal(c.send.textContent, "Update");
  c.send.textContent = "Send";
  LlmSettings.refresh();
  assert.equal(c.send.textContent, "Send");
  assert.equal(c.newChat.textContent, "New chat");
});

test("announcements: the settings hint is a polite status and the chat list is not a live region", () => {
  const c = attach();
  assert.equal(c.hint.getAttribute("role"), "status");
  assert.equal(c.hint.getAttribute("aria-live"), "polite");
  assert.equal(
    c.msgs.getAttribute("role"),
    null,
    "a log here would read receipts and private notes",
  );
  assert.equal(c.msgs.getAttribute("aria-live"), null);
});

test("model calls: success reports ready; the call and its key are passed on untouched", async () => {
  const seen = [];
  const c = attach({
    llm: {
      chat: async (args) => {
        seen.push(args);
        return { content: "ok" };
      },
    },
  });
  const args = { model: "m", messages: [{ role: "user", content: "hi" }], tools: [] };
  assert.deepEqual(await c.engine.top.llm.chat(args), { content: "ok" });
  assert.deepEqual(statuses, ["assistant.status.ready"]);
  assert.deepEqual({ ...seen[0], signal: undefined }, { ...args, signal: undefined });
  assert.ok(!JSON.stringify(seen).includes(FAKE_KEY));
});

test("model calls: 401, 429, network and timeout each set their own status and are rethrown", async () => {
  const failures = [
    [Object.assign(new Error("x"), { status: 401 }), "auth"],
    [Object.assign(new Error("x"), { status: 403 }), "auth"],
    [Object.assign(new Error("x"), { status: 429 }), "rate"],
    [Object.assign(new Error("x"), { code: "LLM_NETWORK_ERROR" }), "network"],
    [new DOMException("out of time", "TimeoutError"), "timeout"],
    [new Error("boom"), "other"],
  ];
  for (const [error, kind] of failures) {
    const c = attach({
      llm: {
        chat: async () => {
          throw error;
        },
      },
    });
    await assert.rejects(c.engine.top.llm.chat({ model: "m" }), (e) => e === error);
    assert.deepEqual(statuses, [`assistant.status.error.${kind}`]);
  }
});

test("model calls: a 200 reply with no text and no tool call is reported, not 'ready' (QA D3)", async () => {
  for (const [result, kind] of [
    [{ content: "", toolCalls: [] }, "empty"],
    [{ content: "   ", toolCalls: [] }, "empty"],
    [{ content: "", toolCalls: [{ id: "1" }] }, null],
    [{ content: "Hello", toolCalls: [] }, null],
  ]) {
    const c = attach({ llm: { chat: async () => result } });
    await c.engine.top.llm.chat({ model: "m" });
    assert.deepEqual(statuses, [
      kind ? `assistant.status.error.${kind}` : "assistant.status.ready",
    ]);
  }
});

test("model calls: a stream that drops mid-reply says so (QA D7)", async () => {
  const c = attach({
    llm: {
      chat: async () => {
        throw new TypeError("network error");
      },
    },
  });
  await assert.rejects(c.engine.top.llm.chat({ model: "m" }), TypeError);
  assert.deepEqual(statuses, ["assistant.status.error.dropped"]);
});

test("status line: a new turn clears the last error, and the turn's end leaves no stale 'working' (QA D4)", async () => {
  let fail = true;
  const c = attach({
    llm: {
      chat: async () => {
        if (fail) throw Object.assign(new Error("x"), { status: 401 });
        return { content: "ok" };
      },
    },
  });
  LlmSettings.turn(true);
  await assert.rejects(c.engine.top.llm.chat({ model: "m" }));
  LlmSettings.turn(false);
  assert.equal(statuses.at(-1), "assistant.status.error.auth", "an error stays after the turn");
  fail = false;
  LlmSettings.turn(true);
  assert.equal(statuses.at(-1), "assistant.status.working", "the error is gone while it runs");
  await c.engine.top.llm.chat({ model: "m" });
  assert.equal(statuses.at(-1), "assistant.status.working", "still running after one call");
  LlmSettings.turn(false);
  assert.equal(statuses.at(-1), "assistant.status.ready");
  // A turn that ends without any model call must not stay on "working".
  LlmSettings.turn(true);
  LlmSettings.turn(false);
  assert.equal(statuses.at(-1), "assistant.status.ready");
  assert.ok(
    dictionaries.en["assistant.status.working"] && dictionaries.lt["assistant.status.working"],
  );
});

test("model calls: a call replaced by steering is not reported as an error", async () => {
  const steering = new AbortController();
  steering.abort(new DOMException("superseded", "AbortError"));
  const c = attach({
    llm: {
      chat: async ({ signal }) => {
        signal.throwIfAborted();
      },
    },
  });
  await assert.rejects(c.engine.top.llm.chat({ model: "m", signal: steering.signal }));
  assert.deepEqual(statuses, []);
});

test("Cancel: only while a turn runs; stops the call, says so, restores the badge, blocks later calls", async () => {
  let started;
  const running = new Promise((resolve) => (started = resolve));
  const c = attach({
    llm: {
      chat: ({ signal }) =>
        new Promise((resolve, reject) => {
          started();
          signal.addEventListener("abort", () => {
            // the runtime's trace marks a stopped call as an error badge
            c.badge.className = "ns-llmbadge error";
            c.badge.textContent = "LLM ERROR — not verified";
            reject(signal.reason);
          });
        }),
    },
  });
  assert.equal(LlmSettings.cancel(), false, "no turn, nothing to cancel");
  LlmSettings.turn(true);
  const call = c.engine.top.llm.chat({ model: "m", signal: new AbortController().signal });
  await running;
  assert.equal(LlmSettings.cancel(), true);
  await assert.rejects(
    call,
    (e) => e.name === "StoppedError" && e.message === t("assistant.stopped"),
  );
  assert.deepEqual(statuses, ["assistant.status.working", "assistant.status.error.cancelled"]);
  assert.equal(c.badge.className, "ns-llmbadge pending");
  assert.equal(c.badge.textContent, "LLM configured — awaiting verification");
  // The same turn cannot start another call after the stop.
  await assert.rejects(c.engine.top.llm.chat({ model: "m" }), (e) => e.name === "StoppedError");
  // A new turn starts fresh.
  LlmSettings.turn(false);
  LlmSettings.turn(true);
  assert.equal(LlmSettings.cancel(), true);
});

test("Cancel button sits next to Send, hidden until a turn runs, named in both languages", () => {
  const c = attach();
  const cancel = c.rootEl.map["#assistant-cancel"];
  assert.ok(cancel, "added after Send");
  assert.equal(cancel.id, "assistant-cancel");
  assert.equal(cancel.type, "button");
  assert.equal(cancel.hidden, true);
  assert.equal(cancel.textContent, "Cancel");
  setLocale("lt");
  LlmSettings.refresh();
  assert.equal(cancel.textContent, "Atšaukti");
  // A click stops the running turn through the same path as LlmSettings.cancel().
  LlmSettings.turn(true);
  cancel.listeners.find((l) => l.type === "click").fn();
  assert.equal(LlmSettings.cancel(), false, "the turn was already stopped by the click");
});

test("Delete setup: the deleted key in use is forgotten by the tab and the page reloads", () => {
  const c = attach();
  // before the runtime's handler -> the runtime deletes -> after it
  LlmSettings.beforeDelete();
  c.store.profiles = [];
  assert.equal(LlmSettings.afterDelete(), true);
  assert.equal(c.calls.cleared, 1);
  assert.equal(c.calls.reloaded, 1);
  assert.deepEqual(c.calls.selected, [""], "the selection is cleared, not moved to another setup");
});

test("Delete setup: wired on the runtime's button, before and after its own handler", () => {
  const c = attach();
  const kinds = c.rootEl.listeners.map((l) => `${l.type}:${l.capture ? "capture" : "bubble"}`);
  assert.deepEqual(kinds, ["click:capture", "click:bubble"]);
  c.del.click = () => {
    c.store.profiles = []; // what the runtime's handler does
  };
  c.rootEl.click(c.del);
  assert.equal(c.calls.cleared, 1);
  assert.equal(c.calls.reloaded, 1);
});

test("Delete setup: nothing is cleared when the setup is still saved, the key is not in use, or none was chosen", () => {
  let c = attach();
  LlmSettings.beforeDelete();
  assert.equal(LlmSettings.afterDelete(), false, "setup still saved (nothing was deleted)");
  assert.equal(c.calls.cleared + c.calls.reloaded, 0);

  c = attach({ engine: { byokKey: "another-fake-key" } });
  LlmSettings.beforeDelete();
  c.store.profiles = [];
  assert.equal(LlmSettings.afterDelete(), false, "the chat is using a different key");
  assert.equal(c.calls.cleared + c.calls.reloaded, 0);

  c = attach();
  c.select.value = "";
  LlmSettings.beforeDelete();
  c.store.profiles = [];
  assert.equal(LlmSettings.afterDelete(), false, "no setup was selected");
  assert.equal(c.calls.cleared + c.calls.reloaded, 0);
});

test("Delete setup: a tab setup holding another key is left alone, but the page still reloads", () => {
  const c = attach();
  c.setTab("a-different-fake-key");
  LlmSettings.beforeDelete();
  c.store.profiles = [];
  assert.equal(LlmSettings.afterDelete(), true);
  assert.equal(c.calls.cleared, 0);
  assert.equal(c.calls.reloaded, 1);
});

test("Delete setup, against the runtime's real byok.js: the tab's key is gone after delete and reload", async () => {
  const memory = () => {
    const m = new Map();
    return {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, String(v)),
      removeItem: (k) => void m.delete(k),
      keys: () => [...m.keys()],
    };
  };
  const local = memory();
  const session = memory();
  Object.assign(globalThis, {
    localStorage: local,
    sessionStorage: session,
    location: { hostname: "example.test", protocol: "https:" },
  });
  const byok = await import("../../public/agent/runtime/byok.js");
  // What "Save and start" does: save the setup, then keep it in the tab.
  const { profile } = byok.upsertByokProfile({
    name: "Test",
    key: FAKE_KEY,
    router: "http://127.0.0.1:1/v1",
    model: "m",
  });
  byok.saveTabByokSetup(profile);
  assert.equal(byok.loadTabByokSetup().key, FAKE_KEY);

  // A second saved setup: the runtime's delete would select it, and the chat would use its key.
  byok.upsertByokProfile(
    { name: "Other", key: "other-fake-key", router: "", model: "" },
    { select: false },
  );
  byok.selectByokProfile(profile.id);
  const c = attach({ byok });
  c.select.value = profile.id;
  c.engine.byokKey = FAKE_KEY;
  LlmSettings.beforeDelete();
  byok.deleteByokProfile(profile.id); // the runtime's own Delete setup
  // The finding from AW-32 QA: the vendored delete leaves the tab's key behind.
  assert.equal(byok.loadTabByokSetup().key, FAKE_KEY, "the runtime alone leaves the tab key");
  assert.equal(LlmSettings.afterDelete(), true);
  assert.equal(c.calls.reloaded, 1);
  // After a reload the runtime boots from storage: no key, from any source.
  assert.equal(byok.loadTabByokSetup().key, "");
  assert.equal(byok.loadByokStore().profiles.length, 1, "the other setup stays saved");
  assert.equal(byok.loadByokStore().selectedId, "", "but is not selected, so the chat has no key");
  assert.equal(byok.getSelectedByokProfile(), null);
  assert.equal(local.getItem("nsweb-byok-profiles-v1").includes(FAKE_KEY), false);
  assert.deepEqual(session.keys(), [], "no tab key item is left in sessionStorage");
  delete globalThis.localStorage;
  delete globalThis.sessionStorage;
  delete globalThis.location;
});

test("network line: two agents counted from the published network JSON, in both languages", async () => {
  const network = JSON.parse(read("public/agent/garden_care.network.json"));
  assert.equal(LlmSettings.countAgents(network), 2);
  assert.equal(LlmSettings.countAgents({}), 0);
  const manifest = JSON.parse(read("public/agent/agent-manifest.json"));
  const line = new El("assistant-network");
  line.hidden = true;
  document.querySelector = (s) => (s === "#assistant-network" ? line : null);
  const fetcher = async (url) => ({
    json: async () => (String(url).endsWith("agent-manifest.json") ? manifest : network),
  });
  assert.equal(await LlmSettings.showNetwork("http://localhost/agent/", fetcher), true);
  assert.equal(line.hidden, false);
  assert.match(line.textContent, /Garden Care Assistant/);
  assert.match(line.textContent, /2 agents/);
  assert.match(line.textContent, /garden_care\.network\.json/);
  setLocale("lt");
  LlmSettings.renderNetwork(line);
  assert.match(line.textContent, /2 agentai/);
  assert.match(line.textContent, /Agentų tinklas/);
  // A failing fetch hides the line and leaves the chat alone.
  setLocale("en");
  const quiet = console.error;
  console.error = () => {};
  const failed = await LlmSettings.showNetwork("http://localhost/agent/", async () => {
    throw new Error("offline");
  });
  console.error = quiet;
  assert.equal(failed, false);
  assert.equal(line.hidden, true);
  document.querySelector = () => null;
});

test("the page has the network line and a key notice that matches what Delete setup does", () => {
  const html = read("agent/src/index.html");
  assert.ok(html.includes('id="assistant-network"'));
  assert.match(dictionaries.en["assistant.keyNote"], /never to this site/);
  assert.match(dictionaries.lt["assistant.keyNote"], /niekada šiai svetainei/);
  assert.doesNotMatch(dictionaries.en["assistant.keyNote"], /close this tab/);
});

test("both dictionaries carry the same keys for this story", () => {
  const a = Object.keys(dictionaries.en).sort();
  const b = Object.keys(dictionaries.lt).sort();
  assert.deepEqual(a, b);
  for (const k of ["assistant.input.idle", "assistant.input.needsKey", "assistant.cancel"]) {
    assert.ok(dictionaries.en[k] && dictionaries.lt[k], k);
  }
});

test("hygiene: the module never stores, logs, sends or draws a key, and builds no HTML strings", () => {
  const src = read("agent/src/llm-settings.js");
  assert.ok(
    !/localStorage|sessionStorage|document\.cookie|XMLHttpRequest|sendBeacon|innerHTML|insertAdjacentHTML|console\.log|JSON\.stringify/.test(
      src.replace(/\/\/.*$/gm, ""),
    ),
  );
  // The only reads of a key are the two comparisons in the delete handling.
  assert.equal((src.match(/\.key\b/g) ?? []).length <= 8, true);
});

test("the runtime still has what this module relies on (hooks, ids, error properties, byok functions)", () => {
  const ui = read("public/agent/runtime/ui.js");
  for (const needle of [
    'id="ns-input"',
    'id="ns-send"',
    'id="ns-newchat"',
    'id="ns-delete-profile"',
    'id="ns-profile-hint"',
    'id="ns-msgs"',
    'class="ns-inputbar"',
    "dataset.turnActive",
    "ns-llmbadge",
  ])
    assert.ok(ui.includes(needle), needle);
  const http = read("public/agent/runtime/provider-http-error.js");
  assert.match(http, /this\.status = status/);
  assert.match(read("public/agent/runtime/provider-error.js"), /LLM_NETWORK_ERROR/);
  assert.match(read("public/agent/runtime/runner.js"), /"TimeoutError"/);
  const byok = read("public/agent/runtime/byok.js");
  for (const fn of ["loadByokStore", "loadTabByokSetup", "saveTabByokSetup", "deleteByokProfile"])
    assert.match(byok, new RegExp(`export function ${fn}\\b`));
  assert.match(ui, /autocomplete="off"/);
});

test("style: Cancel is a quiet button inside the assistant container only", () => {
  const css = read("agent/src/style.css");
  assert.match(css, /#agent-app \.assistant-cancel\s*\{/);
  assert.doesNotMatch(css, /(^|\n)\.assistant-cancel/);
});

test("recovery: 'Clear the saved setup' forgets every setup and the tab copy, with the runtime's own functions (QA D2)", async () => {
  const memory = () => {
    const m = new Map();
    return {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, String(v)),
      removeItem: (k) => void m.delete(k),
      keys: () => [...m.keys()],
    };
  };
  const local = memory();
  const session = memory();
  Object.assign(globalThis, {
    localStorage: local,
    sessionStorage: session,
    location: { hostname: "example.test", protocol: "https:" },
  });
  const byok = await import("../../public/agent/runtime/byok.js");
  const { profile } = byok.upsertByokProfile({
    name: "Hung",
    key: FAKE_KEY,
    router: "http://127.0.0.1:1/v1",
  });
  byok.upsertByokProfile({ name: "Second", key: "other-fake-key" });
  byok.saveTabByokSetup(profile);
  let reloads = 0;
  page.reload = () => (reloads += 1);
  // The button the page shows when boot times out.
  const box = new El("assistant-recovery");
  box.hidden = true;
  const button = new El("assistant-clear-setup");
  document.querySelector = (selector) =>
    ({ "#assistant-recovery": box, "#assistant-clear-setup": button })[selector] ?? null;
  assert.equal(
    LlmSettings.offerRecovery(async () => byok),
    true,
  );
  assert.equal(
    LlmSettings.offerRecovery(async () => byok),
    true,
  );
  assert.equal(box.hidden, false);
  assert.equal(button.listeners.length, 1, "wired once");
  button.listeners[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reloads, 1);
  assert.equal(byok.loadByokStore().profiles.length, 0);
  assert.equal(byok.loadTabByokSetup().key, "");
  assert.deepEqual(session.keys(), []);
  assert.equal(
    JSON.stringify([...local.keys()].map((k) => local.getItem(k))).includes(FAKE_KEY),
    false,
  );
  document.querySelector = () => null;
  delete globalThis.localStorage;
  delete globalThis.sessionStorage;
  delete globalThis.location;
});

test("boot deadline: a runtime that never starts is given up on with a named error (QA D2)", async () => {
  const { AssistantMount } = await import("../src/site.js");
  assert.equal(AssistantMount.bootTimeoutMs, 10_000);
  await assert.rejects(
    AssistantMount.withTimeout(new Promise(() => {}), 20),
    (e) => e.name === "BootTimeout",
  );
  assert.equal(await AssistantMount.withTimeout(Promise.resolve("booted"), 20), "booted");
  await assert.rejects(AssistantMount.withTimeout(Promise.reject(new Error("boom")), 20), /boom/);
  for (const key of ["assistant.status.failed.timeout", "assistant.clearSetup"])
    assert.ok(dictionaries.en[key] && dictionaries.lt[key], key);
  assert.match(dictionaries.en["assistant.status.failed.timeout"], /10 seconds/);
  assert.match(read("agent/src/index.html"), /id="assistant-clear-setup"/);
  assert.match(read("agent/src/site.js"), /withTimeout\(\s*boot\(/);
});

test("key note: says the loopback cookie reaches the local server, and only there (QA D8)", () => {
  for (const [lang, words] of [
    ["en", [/localhost and 127\.0\.0\.1/, /cookie/, /does not happen on the published https site/]],
    ["lt", [/localhost ir 127\.0\.0\.1/, /slapukas/, /paskelbtoje https svetainėje taip nėra/]],
  ])
    for (const word of words) assert.match(dictionaries[lang]["assistant.keyNote"], word);
});

// AW-40 (#82): the page check finds the chat through data-agent-check marks, so they are pinned.
test("the chat controls carry the page check's data-agent-check marks", () => {
  const c = attach();
  const key = new El("ns-key");
  const save = new El("ns-apply");
  c.rootEl.map["#ns-key"] = key;
  c.rootEl.map["#ns-apply"] = save;
  LlmSettings.refresh();
  assert.equal(c.input.getAttribute("data-agent-check"), "input");
  assert.equal(c.send.getAttribute("data-agent-check"), "send");
  assert.equal(key.getAttribute("data-agent-check"), "key");
  assert.equal(save.getAttribute("data-agent-check"), "key-save");
});

test("the mark names are the ones the vendored check reads", () => {
  const marks = read("agent", "vendor", "agentic-web", "conformance", "driver_scripts.mjs");
  const ids = read("public", "agent", "runtime", "ui.js");
  for (const [selector, role] of Object.entries(CHECK_MARKS)) {
    assert.match(marks, new RegExp(`"${role}"`), `check knows ${role}`);
    assert.ok(ids.includes(`id="${selector.slice(1)}"`), `runtime still has ${selector}`);
  }
});
