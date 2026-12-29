// node --test agent/tests/lazy-runtime.test.mjs
// AW-37 (#79) AC2: the vendored runtime is requested only after the garden, tasks and plan have
// rendered. Pins the load order in source, in the shipped files and in behaviour. No model, no
// key, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { StubDocument } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_document.mjs";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const html = read("agent/src/index.html");

globalThis.document = StubDocument.fromHtml(html, "http://localhost:8080/");
const { AssistantMount } = await import("../src/site.js");

test("the page HTML loads no runtime file: no script, modulepreload or prefetch", () => {
  assert.doesNotMatch(html, /runtime\//);
  assert.doesNotMatch(html, /rel="(?:modulepreload|preload|prefetch)"/);
});

test("site.js waits for the first paint before it imports the runtime", () => {
  const src = read("agent/src/site.js");
  const wait = src.indexOf("await AssistantMount.afterFirstPaint()");
  const boot = src.indexOf('import("./runtime/index.js")');
  assert.ok(wait > 0 && boot > wait, "afterFirstPaint must run before the runtime import");
  // The runtime is only ever reached by dynamic import, never a static import (which would
  // make the browser fetch it with site.js).
  assert.doesNotMatch(src, /^import[^;]*runtime\//m);
  assert.doesNotMatch(read("agent/src/llm-settings.js"), /^import[^;]*runtime\//m);
});

test("ui.js raises the render signal after its first render, with the flag for late listeners", () => {
  const src = read("agent/src/ui.js");
  const start = src.indexOf('if (typeof window !== "undefined")');
  const block = src.slice(start);
  assert.ok(
    block.indexOf("render();") < block.indexOf("dispatchEvent(new Event(GARDEN_RENDERED))"),
  );
  assert.match(block, /dataset\.gardenRendered = "1"/);
  assert.match(src, /export const GARDEN_RENDERED = "garden-rendered"/);
});

test("the shipped bundles reach the runtime only through dynamic import", () => {
  for (const file of ["page.js", "i18n.js", "site-actions.js", "site.js", "ui.js"]) {
    const out = read("public/agent", file);
    assert.doesNotMatch(out, /(?:^|[;}])import[^;("']*from\s*["']\.\/runtime\//, file);
    assert.doesNotMatch(out, /(?:^|[;}])import\s*["']\.\/runtime\//, file);
  }
  const site = read("public/agent/site.js");
  assert.match(site, /import\(\s*["']\.\/runtime\/index\.js["']\s*\)/);
  assert.match(site, /garden-rendered/);
});

test("the stylesheet keeps the page still while it loads (no layout shift)", () => {
  const css = read("agent/src/style.css");
  assert.match(css, /\.load-status:not\(\[hidden\]\):not\(\[data-failed\]\) ~ \.panel/);
  assert.match(css, /\.site-footer/);
});

/** Run fn with a controllable document, rAF and clock; returns the settle order. */
async function withBrowserStubs(rendered, fn) {
  const listeners = [];
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
  };
  globalThis.document = {
    documentElement: { dataset: rendered ? { gardenRendered: "1" } : {} },
    addEventListener: (name, cb) => listeners.push([name, cb]),
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  try {
    return await fn(listeners);
  } finally {
    globalThis.document = saved.document;
    globalThis.requestAnimationFrame = saved.raf;
  }
}

test("afterFirstPaint stays pending until the garden-rendered event, then resolves", async () => {
  await withBrowserStubs(false, async (listeners) => {
    let done = false;
    const wait = AssistantMount.afterFirstPaint().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(done, false, "must not resolve before the garden has rendered");
    const [name, cb] = listeners[0];
    assert.equal(name, "garden-rendered");
    cb();
    await wait;
    assert.equal(done, true);
  });
});

test("afterFirstPaint resolves when the garden already rendered", async () => {
  await withBrowserStubs(true, async (listeners) => {
    await AssistantMount.afterFirstPaint();
    assert.equal(listeners.length, 0);
  });
});

test("afterFirstPaint gives up after renderWaitMs so a broken ui.js cannot block the assistant", async () => {
  const before = AssistantMount.renderWaitMs;
  AssistantMount.renderWaitMs = 20;
  try {
    await withBrowserStubs(false, async () => {
      await AssistantMount.afterFirstPaint();
    });
  } finally {
    AssistantMount.renderWaitMs = before;
  }
});

test("afterFirstPaint resolves at once outside a browser", async () => {
  const saved = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = undefined;
  try {
    await AssistantMount.afterFirstPaint();
  } finally {
    globalThis.requestAnimationFrame = saved;
  }
});

test("D1: without JavaScript the page says so and shows its content", () => {
  assert.match(html, /<noscript>[\s\S]*#load-status\s*\{\s*display: none !important/);
  assert.match(html, /\.panel:not\(\[hidden\]\)\s*\{\s*display: block !important/);
  assert.match(html, /<p class="notice" data-i18n="app\.noscript">/);
  // The page carries no inline script or handler: the guard is its own file.
  assert.match(
    html,
    /<script src="\.\/load-guard\.js"><\/script>\s*<script type="module" src="\.\/ui\.js">/,
  );
});

/** Run the built guard against stubs; returns the loading line and the registered hooks. */
function runGuard({ rendered = false, hidden = false, lang = null } = {}) {
  const code = read("public/agent/load-guard.js");
  const line = {
    hidden,
    dataset: { failedText: "FAILED en", failedTextLt: "FAILED lt" },
    textContent: "Loading",
  };
  const hooks = { listeners: [], timers: [] };
  const win = {
    addEventListener: (type, fn, capture) => hooks.listeners.push({ type, fn, capture }),
  };
  new Function("window", "document", "localStorage", "setTimeout", code)(
    win,
    {
      documentElement: { dataset: rendered ? { gardenRendered: "1" } : {} },
      getElementById: () => line,
    },
    { getItem: () => lang },
    (fn, ms) => hooks.timers.push({ fn, ms }),
  );
  return { line, hooks };
}

test("D1: load-guard.js fails the loading line on a ui.js load error (capture) or after 8 s", () => {
  const a = runGuard();
  assert.equal(a.hooks.timers[0].ms, 8000);
  assert.equal(a.hooks.listeners[0].type, "error");
  assert.equal(a.hooks.listeners[0].capture, true);
  // another script's error is ignored; ui.js's marks the line failed
  a.hooks.listeners[0].fn({ target: { tagName: "SCRIPT", src: "http://x/agent/site.js" } });
  assert.equal(a.line.dataset.failed, undefined);
  a.hooks.listeners[0].fn({ target: { tagName: "SCRIPT", src: "http://x/agent/ui.js" } });
  assert.equal(a.line.dataset.failed, "1");
  assert.equal(a.line.textContent, "FAILED en");
  const b = runGuard();
  b.hooks.timers[0].fn();
  assert.equal(b.line.dataset.failed, "1");
});

test("D1: load-guard.js uses the saved language and never touches a rendered or hidden line", () => {
  const lt = runGuard({ lang: "lt" });
  lt.hooks.timers[0].fn();
  assert.equal(lt.line.textContent, "FAILED lt");
  for (const opts of [{ rendered: true }, { hidden: true }]) {
    const g = runGuard(opts);
    g.hooks.timers[0].fn();
    assert.equal(g.line.dataset.failed, undefined);
    assert.equal(g.line.textContent, "Loading");
  }
});

test("a slow runtime module import gets the same deadline as boot()", () => {
  assert.match(
    read("agent/src/site.js"),
    /withTimeout\(\s*import\("\.\/runtime\/index\.js"\),\s*AssistantMount\.bootTimeoutMs/,
  );
});

test("D2: the top bar's date and the main area reserve their space", () => {
  const css = read("agent/src/style.css");
  assert.match(css, /#today-date\s*\{[^}]*min-width: 11ch/);
  assert.match(css, /main\s*\{[^}]*min-height: 100svh/);
});
