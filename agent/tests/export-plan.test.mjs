// node --test agent/tests/export-plan.test.mjs
// AW-55 (#97): "Export my plan (JSON)". The real page logic, the real export region and the same
// validator the main app's import runs, so a file made here is checked by the code that reads it.
// No browser, no model, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { dictionaries, plural, t } from "../src/i18n.js";
import { makeApp, root } from "./helpers.mjs";

const dom = new JSDOM(
  "<!doctype html><body><button id='export-plan'></button><p id='export-status' role='status'></p></body>",
);
globalThis.document = dom.window.document;

const bundled = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export * from "./agent/src/regions/export-plan.js";
      export { parsePlanExport, planChecksum } from "./src/lib/care/plan-export";`,
    resolveDir: root,
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "warning",
});
const lib = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`
);
const NOW = new Date("2026-06-10T08:30:00Z");

test("the export holds the open demo tasks with dates, recurrence, notes, sources, type and plant names", async () => {
  const app = await makeApp();
  const preview = app.page.previewCarePlan({});
  assert.ok(app.page.applyCarePlan({ planVersion: preview.planVersion }).ok);
  const view = app.state.getState();
  const doc = await lib.createExport(view, app.rules, "en", NOW);
  const open = view.garden.tasks.filter((x) => x.status === "open");
  assert.equal(doc.format, "garden-journal-care-plan");
  assert.equal(doc.schemaVersion, 1);
  assert.equal(doc.generatedAt, NOW.toISOString());
  assert.equal(doc.tasks.length, open.length);
  assert.ok(doc.tasks.length > 0);
  const recurring = doc.tasks.find((x) => x.recurrence);
  assert.ok(recurring, "the seed has a recurring task");
  assert.ok(doc.tasks.every((x) => x.dueDate && x.type && x.title));
  assert.ok(doc.tasks.some((x) => x.plant?.name && x.sources.length > 0));
  assert.match(doc.checksum, /^sha256:[0-9a-f]{64}$/);
  // The file is valid for the importer, checksum included.
  const parsed = await lib.parsePlanExport(JSON.stringify(doc));
  assert.deepEqual(parsed.ok, true, JSON.stringify(parsed));
});

test("tampering after export is detected by the importer's check", async () => {
  const app = await makeApp();
  const doc = await lib.createExport(app.state.getState(), app.rules, "en", NOW);
  const edited = JSON.parse(JSON.stringify(doc));
  edited.tasks[0].dueDate = "2031-01-01";
  assert.deepEqual(await lib.parsePlanExport(JSON.stringify(edited)), {
    ok: false,
    error: "importChecksum",
  });
});

test("the file holds no key and no personal data", async () => {
  const app = await makeApp();
  const text = JSON.stringify(await lib.createExport(app.state.getState(), app.rules, "lt", NOW));
  assert.doesNotMatch(text, /sk-[A-Za-z0-9]|api[_-]?key|authorization|bearer|@[a-z0-9-]+\.[a-z]/i);
  const keys = new Set();
  const walk = (v) =>
    Array.isArray(v)
      ? v.forEach(walk)
      : v && typeof v === "object" && Object.keys(v).forEach((k) => (keys.add(k), walk(v[k])));
  walk(JSON.parse(text));
  const allowed = new Set([
    ...["checksum", "dueDate", "format", "freq", "generatedAt", "interval", "locale", "name"],
    ...["notes", "plant", "recurrence", "recurrenceEndsAt", "ruleId", "schemaVersion", "sources"],
    ...["tasks", "title", "type", "url", "variety", "weekdays"],
  ]);
  assert.deepEqual(
    [...keys].filter((k) => !allowed.has(k)),
    [],
    "only the documented fields",
  );
});

test("done tasks are left out", async () => {
  const app = await makeApp();
  app.page.completeTask({ taskId: "seed-water-tomato" });
  const view = app.state.getState();
  const doc = await lib.createExport(view, app.rules, "en", NOW);
  assert.equal(doc.tasks.length, view.garden.tasks.filter((x) => x.status === "open").length);
});

test("the button downloads one JSON file and says how many tasks it holds", async () => {
  const app = await makeApp();
  const button = document.querySelector("#export-plan");
  const status = document.querySelector("#export-status");
  const saved = [];
  lib.wireExport(button, status, {
    t,
    plural,
    getView: () => app.state.getState(),
    getRules: () => app.rules,
    getLocale: () => "en",
    now: () => NOW,
    download: (doc, name) => saved.push({ doc, name }),
  });
  button.click();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "garden-care-plan-2026-06-10.json");
  assert.match(status.textContent, /^Saved \d+ tasks? to a file\.$/);
});

test("with no open tasks it downloads nothing and says why", async () => {
  const button = document.createElement("button");
  const status = document.createElement("p");
  const saved = [];
  lib.wireExport(button, status, {
    t,
    plural,
    getView: () => ({ garden: { tasks: [], plants: [] } }),
    getRules: () => [],
    getLocale: () => "en",
    download: (...a) => saved.push(a),
  });
  button.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(saved, []);
  assert.equal(status.textContent, dictionaries.en["export.empty"]);
});

test("a failure is reported, not thrown", async () => {
  const button = document.createElement("button");
  const status = document.createElement("p");
  lib.wireExport(button, status, {
    t,
    plural,
    getView: () => {
      throw new Error("boom");
    },
    getRules: () => [],
    getLocale: () => "en",
  });
  button.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(status.textContent, dictionaries.en["export.failed"]);
});

test("the region follows the house rules: no innerHTML, no page.js or i18n.js import, copy from the dictionaries", () => {
  const src = readFileSync(path.join(root, "agent/src/regions/export-plan.js"), "utf8");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.doesNotMatch(src, /from\s+["'][^"']*(page|i18n)(\.js)?["']/);
  for (const key of [
    "export.button",
    "export.hint",
    "export.done",
    "export.empty",
    "export.failed",
  ]) {
    assert.ok(dictionaries.en[key] && dictionaries.lt[key], key);
  }
  const html = readFileSync(path.join(root, "agent/src/index.html"), "utf8");
  assert.match(html, /<button type="button" id="export-plan" data-i18n="export\.button">/);
});
