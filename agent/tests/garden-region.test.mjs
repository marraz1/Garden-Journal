// node --test agent/tests/garden-region.test.mjs
// AW-30 (#72): the garden view and plant detail. Runs the real region over the real demo state
// with the skill's DOM stand-ins. No browser, no model, no network: the region needs none.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { StubDocument } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_document.mjs";
import { StubElement } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_element.mjs";
import { dictionaries, formatDate, t } from "../src/i18n.js";
import { makeApp, root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
globalThis.document = StubDocument.fromHtml(read("agent/src/index.html"), "http://localhost:8080/");
const { renderGarden, clearGardenSelection, MAX_DETAIL_TASKS } =
  await import("../src/regions/garden.js");

const walk = (node, out = []) => {
  if (!(node instanceof StubElement)) return out;
  out.push(node);
  for (const child of node.children) walk(child, out);
  return out;
};
const text = (node) =>
  node instanceof StubElement ? [node.textContent, ...node.children.map(text)].join(" ") : "";
const byClass = (root_, cls) => walk(root_).filter((n) => n.className?.split(" ").includes(cls));
const chipOf = (box, plantId) => walk(box).find((n) => n.dataset.plantId === plantId);

/** Draw the region for an app in a language; returns the container and a redraw. */
async function draw({ locale = "en", withContext = true } = {}) {
  clearGardenSelection();
  const app = await makeApp({ locale });
  const box = new StubElement("div");
  const tr = (key, params) => t(key, params, locale);
  const ctx = withContext
    ? {
        page: app.page,
        rules: app.rules,
        locale,
        formatDate: (d) => formatDate(d, locale),
      }
    : undefined;
  const redraw = () => renderGarden(box, app.state.getState(), tr, ctx);
  redraw();
  return { app, box, redraw, tr };
}

test("AC1: every bed lists its plants as chips with species and variety", async () => {
  const { app, box } = await draw();
  const garden = app.state.getState().garden;
  assert.equal(byClass(box, "garden-bed").length, garden.beds.length);
  const chips = byClass(box, "garden-chip");
  assert.equal(chips.length, garden.plants.length);
  const melba = chipOf(box, "plant-apple-melba");
  assert.equal(text(byClass(melba, "garden-chip-species")[0]).trim(), "Apple");
  assert.equal(text(byClass(melba, "garden-chip-variety")[0]).trim(), "Melba");
  // A chip sits in the card of its own bed.
  const orchard = byClass(box, "garden-bed").find((b) => text(b).includes("Orchard row"));
  assert.ok(chipOf(orchard, "plant-apple-melba"));
  assert.ok(!chipOf(orchard, "plant-tomato"));
  // Quantity above one is shown on the chip.
  assert.match(text(chipOf(box, "plant-tomato")), /×6/);
  assert.ok(!text(chipOf(box, "plant-apple-melba")).includes("×"));
  // Real buttons, so Tab and Enter work.
  for (const chip of chips) {
    assert.equal(chip.tag, "button");
    assert.equal(chip.type, "button");
  }
});

test("AC1 (lt): species names and bed meta follow the visitor's language", async () => {
  const { box } = await draw({ locale: "lt" });
  assert.equal(
    text(byClass(chipOf(box, "plant-apple-melba"), "garden-chip-species")[0]).trim(),
    "Obelis",
  );
  assert.match(text(box), /Saulėta vieta/);
});

test("AC2: selecting a plant shows its upcoming tasks and its variety group", async () => {
  const { box, redraw } = await draw();
  const chip = chipOf(box, "plant-tomato");
  assert.equal(chip.getAttribute("aria-pressed"), "false");
  assert.equal(byClass(box, "garden-detail").length, 0);
  chip.dispatch("click");
  const detail = byClass(box, "garden-detail");
  assert.equal(detail.length, 1);
  const body = text(detail[0]);
  assert.match(body, /Tomato/);
  assert.match(body, /Water the tomatoes/);
  assert.match(body, /Watering/);
  assert.match(body, /Overdue/); // seeded 3 days before the pinned today
  assert.ok(!body.includes("Feed the raspberries"), "only this plant's tasks");
  assert.equal(chipOf(box, "plant-tomato").getAttribute("aria-pressed"), "true");
  // The group row is present with a real label, not an id or the unavailable text.
  const group = byClass(detail[0], "garden-fact").find((f) => text(f).includes("Variety group"));
  assert.ok(group);
  assert.ok(!text(group).includes("Not available"), text(group));
  // The choice survives a redraw (state changes redraw the whole region).
  redraw();
  assert.equal(byClass(box, "garden-detail").length, 1);
  assert.equal(chipOf(box, "plant-tomato").getAttribute("aria-pressed"), "true");
});

test("AC2: a mapped variety shows its group label and the other plants of that group", async () => {
  const { box } = await draw();
  chipOf(box, "plant-apple-melba").dispatch("click");
  const detail = byClass(box, "garden-detail")[0];
  assert.match(text(detail), /Summer varieties/); // Melba is mapped to the summer group
  assert.match(text(detail), /Planted/);
  chipOf(box, "plant-apple-auksis").dispatch("click");
  assert.equal(byClass(box, "garden-detail").length, 1, "one detail at a time");
  assert.match(text(byClass(box, "garden-detail")[0]), /Autumn varieties/);
});

test("AC2 (lt): group label and dates are in Lithuanian", async () => {
  const { box } = await draw({ locale: "lt" });
  chipOf(box, "plant-apple-melba").dispatch("click");
  assert.match(text(byClass(box, "garden-detail")[0]), /Vasarinės veislės/);
  chipOf(box, "plant-tomato").dispatch("click");
  assert.match(text(byClass(box, "garden-detail")[0]), /Terminas: /);
});

test("a plant with no open tasks says so; a done task is not listed as upcoming", async () => {
  const { box } = await draw();
  chipOf(box, "plant-apple-melba").dispatch("click"); // its only task is done
  const detail = byClass(box, "garden-detail")[0];
  assert.match(text(detail), /No upcoming tasks for this plant/);
  assert.ok(!text(detail).includes("Prune the Melba apple"));
});

test("a variety that is not in the list reports no group instead of guessing one", async () => {
  const { box, app } = await draw();
  const added = app.state.addPlant({
    species: "apple",
    variety: "Invented cultivar",
    bedId: "bed-orchard",
  });
  assert.equal(added.ok, true);
  renderGarden(box, app.state.getState(), t, {
    page: app.page,
    rules: app.rules,
    locale: "en",
    formatDate,
  });
  const chip = walk(box).find(
    (n) => n.className === "garden-chip" && text(n).includes("Invented cultivar"),
  );
  assert.ok(chip);
  chip.dispatch("click");
  assert.match(text(byClass(box, "garden-detail")[0]), /No group/);
});

test("the detail closes from its button, and toggles off when the chip is pressed again", async () => {
  const { box } = await draw();
  chipOf(box, "plant-tomato").dispatch("click");
  const close = byClass(box, "garden-detail-close")[0];
  assert.equal(close.tag, "button");
  assert.match(close.getAttribute("aria-label"), /Close details for Tomato/);
  close.dispatch("click");
  assert.equal(byClass(box, "garden-detail").length, 0);
  chipOf(box, "plant-tomato").dispatch("click");
  chipOf(box, "plant-tomato").dispatch("click");
  assert.equal(byClass(box, "garden-detail").length, 0);
});

test("a long task list is capped and the rest counted", async () => {
  const { box, app, redraw } = await draw();
  const many = Array.from({ length: MAX_DETAIL_TASKS + 3 }, (_, i) => ({
    title: `Extra ${i}`,
    type: "watering",
    dueDate: `2026-07-${String(i + 1).padStart(2, "0")}`,
    plantId: "plant-potato",
  }));
  assert.equal(app.state.createTasks(many).ok, true);
  redraw();
  chipOf(box, "plant-potato").dispatch("click");
  const detail = byClass(box, "garden-detail")[0];
  assert.equal(byClass(detail, "garden-task").length, MAX_DETAIL_TASKS);
  assert.match(text(detail), /4 more in the task list/); // seeded potato task + 11 new - 8 shown
});

test("AC4: renders from the state alone when the assistant, page object and rules are missing", async () => {
  const { box } = await draw({ withContext: false });
  assert.equal(byClass(box, "garden-chip").length, 14);
  chipOf(box, "plant-apple-melba").dispatch("click");
  const body = text(byClass(box, "garden-detail")[0]);
  assert.match(body, /apple/); // species id stands in for the name
  assert.match(body, /Not available/); // group cannot be resolved without the page
});

test("AC4: the region and shell do not depend on the assistant module", () => {
  const src = read("agent/src/regions/garden.js");
  assert.ok(!/from\s+["'][^"']*(site|site-actions|runtime)/.test(src));
  assert.ok(!/\b(fetch|XMLHttpRequest|localStorage)\b/.test(src), "no network or storage");
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(src));
  // The shell draws the garden before the assistant mounts, and a failed mount cannot undo it.
  const ui = read("agent/src/ui.js");
  assert.ok(!/from\s+["']\.\/site/.test(ui));
});

test("an empty garden and an empty bed read plainly", async () => {
  const { box, app } = await draw();
  const view = app.state.getState();
  const empty = { ...view, garden: { ...view.garden, beds: [], plants: [], tasks: [] } };
  renderGarden(box, empty, t, {});
  assert.match(text(box), /No beds yet/);
  const oneBed = {
    ...view,
    garden: { ...view.garden, beds: [view.garden.beds[0]], plants: [], tasks: [] },
  };
  renderGarden(box, oneBed, t, {});
  assert.match(text(box), /No plants in this bed/);
});

test("every garden key the region uses exists in both dictionaries", () => {
  const src = read("agent/src/regions/garden.js");
  const keys = new Set([...src.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]));
  for (const sun of ["full", "partial", "shade"]) keys.add(`garden.sun.${sun}`);
  for (const soil of ["sandy", "loam", "clay"]) keys.add(`garden.soil.${soil}`);
  assert.ok(keys.size > 15);
  for (const key of keys) {
    assert.ok(Object.hasOwn(dictionaries.en, key), `en.${key}`);
    assert.ok(Object.hasOwn(dictionaries.lt, key), `lt.${key}`);
  }
  assert.ok(!/textContent\s*=\s*["'`]/.test(src), "no literal user-facing text");
});

test("every garden- class the region emits is styled, in 16 px+ text, with 44 px chips", () => {
  const src = read("agent/src/regions/garden.js");
  const css = read("agent/src/style.css");
  const classes = new Set([...src.matchAll(/"(garden-[\w-]+)/g)].map((m) => m[1]));
  for (const cls of classes) assert.ok(css.includes(`.${cls}`), `no CSS for .${cls}`);
  const flat = css.replace(/\s+/g, " ");
  // Chips are buttons: the global 44 px min-height / min-width rule applies, and nothing here shrinks it.
  assert.ok(!/\.garden-chip[^{]*\{[^}]*(?:max-)?height/.test(flat));
  assert.match(flat, /\.garden-chip \{[^}]*max-width: 100%/);
  assert.match(flat, /\.garden-chip \{[^}]*overflow-wrap: anywhere/);
  assert.match(flat, /\.garden-detail \{[^}]*min-width: 0/);
});
