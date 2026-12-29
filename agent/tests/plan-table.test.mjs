// node --test agent/tests/plan-table.test.mjs
// AW-33 (#75): the plan preview table. Real page logic and the real region module over the DOM
// stand-ins the skill ships; no model, no network, no browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { StubDocument } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_document.mjs";
import { StubElement } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_element.mjs";
import { makeApp, root } from "./helpers.mjs";

const BASE = "http://localhost:8080";
globalThis.document = StubDocument.fromHtml(
  readFileSync(path.join(root, "agent/src/index.html"), "utf8"),
  `${BASE}/`,
);
const { renderPlan, groupByPlant, safeHref } = await import("../src/regions/plan.js");
const { AssistantMount } = await import("../src/site.js");
const { dictionaries, formatDate, plural, setLocale, t } = await import("../src/i18n.js");

const deps = () => ({ t, plural, formatDate });
const textOf = (node) =>
  node instanceof StubElement
    ? [node.textContent, ...node.children.map(textOf)].join(" ")
    : String(node);
const squash = (s) => s.replace(/\s+/g, " ");

function draw(review) {
  const container = new StubElement("div");
  const shown = renderPlan(container, review, deps());
  return { container, shown };
}

test.beforeEach(() => setLocale("en"));

test("nothing is shown before a preview", async () => {
  const { page } = await makeApp();
  assert.equal(page.latestPlanReview(), null);
  assert.equal(draw(null).shown, false);
});

test("a preview shows date, plant and variety, task, reason and a source link, grouped by plant", async () => {
  const { page } = await makeApp();
  page.previewCarePlan({});
  const review = page.latestPlanReview();
  assert.ok(review.ok && review.count > 0);
  const { container, shown } = draw(review);
  assert.equal(shown, true);

  const groups = container.children.filter((c) => c.tag === "section");
  assert.deepEqual(
    groups.map((g) => g.querySelector("h3").textContent),
    groupByPlant(review.tasks).map((g) => g.label),
  );
  const rows = groups.flatMap((g) => g.querySelector("tbody").querySelectorAll("tr"));
  assert.equal(rows.length, review.count, "one row per task");
  for (const task of review.tasks) {
    const group = groups.find((g) => textOf(g.querySelector("h3")).includes(task.plantLabel));
    assert.ok(group, `group of ${task.plantLabel}`);
    const text = squash(textOf(group));
    assert.ok(text.includes(formatDate(task.dueDate)), "date");
    assert.ok(text.includes(task.title), "task");
    assert.ok(text.includes(squash(task.reason)), "reason");
    const link = group.querySelectorAll("a").find((a) => a.href === safeHref(task.sourceUrl));
    assert.ok(link, `source link of ${task.proposalId}`);
    assert.equal(link.rel, "noopener noreferrer");
    assert.ok(link.textContent.includes(task.source));
  }
});

test("each plant appears once and rows are in date order", async () => {
  const { page } = await makeApp();
  page.previewCarePlan({});
  const review = page.latestPlanReview();
  const groups = groupByPlant(review.tasks);
  assert.equal(new Set(groups.map((g) => g.plantId)).size, groups.length);
  for (const g of groups) {
    const dates = g.tasks.map((x) => x.dueDate);
    assert.deepEqual(dates, [...dates].sort());
  }
  assert.ok(groups.length > 1, "the demo garden has several plants");
});

test("the table lists exactly what the confirmation dialog lists", async () => {
  const { page } = await makeApp();
  AssistantMount.page = page;
  const { planVersion } = page.previewCarePlan({});
  const { container } = draw(page.latestPlanReview());
  const dialog = AssistantMount.dialogContent({
    action: "apply_care_plan",
    origin: BASE,
    effect: "irreversible",
    arguments: { planVersion },
  });
  const dialogTasks = dialog.details.tasks;
  const tableText = squash(textOf(container));
  assert.equal(
    container.children
      .filter((c) => c.tag === "section")
      .reduce((n, g) => n + g.querySelector("tbody").querySelectorAll("tr").length, 0),
    dialogTasks.length,
  );
  for (const task of dialogTasks) {
    for (const part of [
      formatDate(task.dueDate),
      task.plantLabel,
      task.title,
      task.reason,
      task.source,
    ])
      assert.ok(tableText.includes(squash(part)), `"${part}" is in the table`);
  }
});

test("a new preview replaces the table and notifies listeners; stopping the listener works", async () => {
  const { page } = await makeApp();
  let calls = 0;
  const stop = page.onPreview(() => calls++);
  page.previewCarePlan({});
  const all = page.latestPlanReview();
  page.previewCarePlan({ species: ["apple"] });
  assert.equal(calls, 2);
  const apple = page.latestPlanReview();
  assert.ok(apple.count > 0 && apple.count < all.count, "the table follows the newest preview");
  stop();
  page.previewCarePlan({});
  assert.equal(calls, 2);
  // A refused preview changes nothing.
  page.previewCarePlan({ from: "not-a-date" });
  assert.equal(calls, 2);
});

test("after the plan is applied the table says there is nothing left to add", async () => {
  const { page } = await makeApp();
  const { planVersion } = page.previewCarePlan({});
  assert.equal(page.applyCarePlan({ planVersion }).ok, true);
  const { container, shown } = draw(page.latestPlanReview());
  assert.equal(shown, true);
  assert.equal(textOf(container).trim(), t("plan.empty"));
});

test("a stale plan says so instead of showing old rows", async () => {
  const { page } = await makeApp();
  page.previewCarePlan({});
  page.addPlant({ bedId: "bed-orchard", species: "apple", variety: "Melba", plantedYear: 2020 });
  const { container } = draw(page.latestPlanReview());
  assert.equal(textOf(container).trim(), t("plan.stale"));
});

test("only http(s) links become links; text is set with textContent", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("not a url"), null);
  assert.equal(safeHref("https://example.org/a"), "https://example.org/a");
  const task = {
    proposalId: "p1",
    plantId: "x",
    plantLabel: "<b>Apple</b>",
    type: "pruning",
    title: "<img src=x>",
    dueDate: "2026-07-01",
    reason: "r",
    source: "S",
    sourceUrl: "javascript:alert(1)",
    safetyNotice: null,
  };
  const { container } = draw({ ok: true, count: 1, alreadyApplied: 0, tasks: [task] });
  assert.equal(container.querySelectorAll("a").length, 0);
  assert.ok(textOf(container).includes("<b>Apple</b>"), "markup stays text");
});

test("Lithuanian copy and plurals", async () => {
  setLocale("lt");
  const { page } = await makeApp({ locale: "lt" });
  page.previewCarePlan({});
  const { container } = draw(page.latestPlanReview());
  const text = textOf(container);
  assert.ok(
    text.includes(t("plan.col.date")) || text.includes("užduoč") || text.includes("užduot"),
  );
  assert.equal(plural("plan.countTasks", 1, {}, "lt"), "1 užduotis");
  assert.equal(plural("plan.countTasks", 3, {}, "lt"), "3 užduotys");
  assert.equal(plural("plan.countTasks", 12, {}, "lt"), "12 užduočių");
  assert.ok(Object.keys(dictionaries.en).filter((k) => k.startsWith("plan.")).length >= 15);
});

test("the shell has a hidden plan panel, the region module keeps to its rules, and styles are scoped", () => {
  const html = readFileSync(path.join(root, "agent/src/index.html"), "utf8");
  assert.match(html, /<section id="plan"[^>]*\shidden/);
  assert.match(html, /id="plan-region"/);
  const src = readFileSync(path.join(root, "agent/src/regions/plan.js"), "utf8");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML/);
  assert.doesNotMatch(src, /from\s+["']\.\.\/(page|i18n)\.js["']/);
  assert.deepEqual([...src.matchAll(/textContent\s*=\s*"([^"]+)"/g)], []);
  const css = readFileSync(path.join(root, "agent/src/style.css"), "utf8");
  assert.match(css, /\.plan-link|\.plan-source a[^{]*\{[^}]*min-height:\s*var\(--target\)/);
});
