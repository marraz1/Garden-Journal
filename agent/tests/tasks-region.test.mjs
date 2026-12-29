// node --test agent/tests/tasks-region.test.mjs
// AW-31 (#73): the task list. Real page logic and the real demo garden, a DOM from jsdom, no
// browser, no model. Parity means: pressing a button leaves the garden exactly as calling the
// App.page method (the one the site action wraps) would.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { dictionaries, formatDate, plural, t } from "../src/i18n.js";
import { makeApp, root, TODAY } from "./helpers.mjs";

const dom = new JSDOM(
  "<!doctype html><body><p id='tasks-status' role='status' tabindex='-1'></p><div id='region'></div></body>",
);
globalThis.document = dom.window.document;

// tasks.js plus the main app's date and care constants, bundled for Node.
const bundled = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export * from "./agent/src/regions/tasks.js";
      export { bucketForDueDate } from "./src/lib/dates";
      export { SPRAYING_LABEL_NOTICE } from "./src/lib/care/schema";`,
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

const region = () => document.querySelector("#region");
const text = (node) => node.textContent.replace(/\s+/g, " ").trim();

async function setup(locale = "en") {
  lib.resetTasksUi();
  const app = await makeApp({ locale });
  const tr = (key, params) => t(key, params, locale);
  const deps = {
    page: app.page,
    state: app.state,
    formatDate: (d) => formatDate(d, locale),
    plural: (base, n, p) => plural(base, n, p, locale),
  };
  const draw = () => lib.renderTasks(region(), app.state.getState(), tr, deps);
  app.state.subscribe(draw); // the shell does the same
  draw();
  /** Redraw as the shell does after a language switch. */
  const drawIn = (to) =>
    lib.renderTasks(region(), app.state.getState(), (k, p) => t(k, p, to), {
      ...deps,
      formatDate: (d) => formatDate(d, to),
      plural: (b, n, p) => plural(b, n, p, to),
    });
  return { app, draw, tr, drawIn };
}

const bucketEl = (key) => region().querySelector(`[aria-labelledby="tasks-bucket-${key}"]`);
const rowTitles = (key) =>
  [...bucketEl(key).querySelectorAll(".tasks-item .tasks-title")].map((n) => n.textContent);
const addTask = (app, over) => {
  const out = app.state.createTasks([{ title: "Extra", type: "other", ...over }]);
  assert.ok(out.ok, JSON.stringify(out));
  return out.created[0];
};

test("buckets use bucketForDueDate: week edge, overdue and later", async () => {
  // TODAY (2026-06-10) is a Wednesday, so the Monday-based week ends Sunday 2026-06-14.
  const cases = {
    "2026-06-09": "overdue",
    "2026-06-10": "today",
    "2026-06-14": "thisWeek",
    "2026-06-15": "later",
  };
  const tasks = Object.keys(cases).map((dueDate, i) => ({
    id: `x${i}`,
    title: `T${i}`,
    type: "other",
    dueDate,
    status: "open",
    completedOn: null,
    recurrence: null,
  }));
  const groups = lib.groupTasks(tasks, TODAY);
  for (const [dueDate, expected] of Object.entries(cases)) {
    assert.equal(lib.bucketForDueDate(dueDate, TODAY), expected);
    assert.ok(
      groups[expected].some((x) => x.dueDate === dueDate),
      `${dueDate} in ${expected}`,
    );
  }
  // Open tasks only in buckets; done ones are kept apart.
  const seeded = (await makeApp()).state.getState().garden.tasks;
  const grouped = lib.groupTasks(seeded, TODAY);
  assert.equal(
    lib.BUCKETS.reduce((n, k) => n + grouped[k].length, 0),
    seeded.filter((x) => x.status === "open").length,
  );
  assert.equal(grouped.done.length, seeded.filter((x) => x.status === "done").length);
});

test("the demo garden shows its tasks in the right buckets, each with a heading", async () => {
  await setup();
  assert.deepEqual(
    [...region().querySelectorAll("h3")].map((h) => h.firstChild.textContent.trim()),
    ["Overdue", "Today", "This week", "Later"],
  );
  // Oldest first: raspberries were due 6 days ago, tomatoes 3.
  assert.deepEqual(rowTitles("overdue"), ["Feed the raspberries", "Water the tomatoes"]);
  assert.ok(rowTitles("overdue").includes("Water the tomatoes"));
  assert.ok(rowTitles("thisWeek").includes("Water the cucumbers"));
  assert.ok(rowTitles("later").includes("Dig the potatoes"));
  assert.match(text(region().querySelector(".region-summary")), /open tasks/);
});

test("an empty bucket explains itself in both languages", async () => {
  for (const locale of ["en", "lt"]) {
    await setup(locale);
    assert.equal(
      text(bucketEl("today").querySelector(".tasks-empty")),
      dictionaries[locale]["tasks.empty.today"],
    );
    assert.equal(bucketEl("today").querySelector("ul"), null);
    assert.ok(bucketEl("overdue").querySelector("ul"));
  }
});

test("recurring tasks carry a badge, one-off tasks do not", async () => {
  await setup();
  const cucumber = region().querySelector('[data-task-id="seed-water-cucumber"]');
  assert.equal(text(cucumber.querySelector(".tasks-badge")), "Every week");
  const orchard = region().querySelector('[data-task-id="seed-check-orchard"]');
  assert.equal(text(orchard.querySelector(".tasks-badge")), "Every 12 months");
  assert.equal(region().querySelector('[data-task-id="seed-harvest-potato"] .tasks-badge'), null);
  assert.equal(lib.recurrenceText(null, t, plural), null);
  // Lithuanian plural forms: 21 is "one", 2 is "few", 10 is "other".
  const lt = (r) =>
    lib.recurrenceText(
      r,
      (k, p) => t(k, p, "lt"),
      (b, n, p) => plural(b, n, p, "lt"),
    );
  assert.equal(lt({ freq: "daily", interval: 21 }), "Kas 21 dieną");
  assert.equal(lt({ freq: "weekly", interval: 2 }), "Kas 2 savaites");
  assert.equal(lt({ freq: "monthly", interval: 10 }), "Kas 10 mėnesių");
  assert.equal(lt({ freq: "weekly", interval: 1 }), "Kas savaitę");
});

test("spraying tasks show the label notice, other tasks do not; the copy matches the care library", async () => {
  for (const locale of ["en", "lt"]) {
    const { app } = await setup(locale);
    const id = addTask(app, {
      title: "Spray the apple tree",
      type: "spraying",
      dueDate: "2026-06-11",
    });
    const row = region().querySelector(`[data-task-id="${id}"]`);
    assert.equal(text(row.querySelector(".tasks-notice")), lib.SPRAYING_LABEL_NOTICE[locale]);
    assert.equal(text(row.querySelector(".tasks-type")), dictionaries[locale]["taskType.spraying"]);
    assert.equal(region().querySelectorAll(".tasks-notice").length, 1);
  }
});

test("Done through the button equals App.page.completeTask, and a recurring task spawns the next one", async () => {
  const ui = await setup();
  const api = await makeApp();
  const button = region().querySelector('[data-task-complete="seed-water-cucumber"]');
  assert.equal(button.getAttribute("aria-label"), "Mark done: Water the cucumbers");
  button.click();
  const result = api.page.completeTask({ taskId: "seed-water-cucumber" });
  assert.ok(result.ok && result.next);
  assert.equal(ui.app.garden(), api.garden());
  // The list shows the next occurrence and tells the visitor about it.
  assert.equal(region().querySelector('[data-task-id="seed-water-cucumber"]'), null);
  assert.ok(region().querySelector(`[data-task-id="${result.next.id}"]`));
  assert.match(
    text(document.querySelector("#tasks-status")),
    /^Done: Water the cucumbers\. The next one is due /,
  );
  // AW-36: focus goes to the task summary, not to the live region. Focusing the live region read
  // the outcome a second time (once as the live update, once as the focused element).
  assert.equal(document.activeElement, region().querySelector("[data-tasks-summary]"));
  assert.notEqual(document.activeElement, document.querySelector("#tasks-status"));
  assert.equal(text(region().querySelector(".tasks-done-summary")).startsWith("Done ("), true);
});

test("Reschedule through the form equals App.page.rescheduleTask and moves the task between buckets", async () => {
  const ui = await setup();
  const api = await makeApp();
  const open = region().querySelector('[data-task-reschedule="seed-water-tomato"]');
  assert.equal(open.getAttribute("aria-expanded"), "false");
  open.click();
  const input = region().querySelector('[data-task-date="seed-water-tomato"]');
  assert.equal(document.activeElement, input);
  assert.equal(input.type, "date");
  assert.ok(region().querySelector(`label[for="${input.id}"]`));
  input.value = "2026-06-12";
  input.form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
  assert.ok(api.page.rescheduleTask({ taskId: "seed-water-tomato", date: "2026-06-12" }).ok);
  assert.equal(ui.app.garden(), api.garden());
  assert.ok(rowTitles("thisWeek").includes("Water the tomatoes"));
  assert.ok(!rowTitles("overdue").includes("Water the tomatoes"));
  assert.match(text(document.querySelector("#tasks-status")), /^Moved "Water the tomatoes" to /);
  assert.equal(region().querySelector(".tasks-form"), null);
});

test("a refused reschedule keeps the form open and explains why, without changing the garden", async () => {
  const ui = await setup();
  const before = ui.app.garden();
  region().querySelector('[data-task-reschedule="seed-water-tomato"]').click();
  const input = region().querySelector('[data-task-date="seed-water-tomato"]');
  input.value = "2026-02-30";
  input.form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
  assert.equal(ui.app.garden(), before);
  assert.equal(text(region().querySelector('[role="alert"]')), "Choose a real date.");
  assert.ok(region().querySelector('[data-task-date="seed-water-tomato"]'));
  // Cancel closes it and returns focus to the button that opened it.
  [...region().querySelectorAll(".tasks-form button")].find((b) => b.type === "button").click();
  assert.equal(region().querySelector(".tasks-form"), null);
  assert.equal(
    document.activeElement,
    region().querySelector('[data-task-reschedule="seed-water-tomato"]'),
  );
});

test("changes made by the agent show up in the list (same state)", async () => {
  const { app } = await setup();
  const tomato = region().querySelector('[data-task-id="seed-water-tomato"]');
  assert.ok(tomato);
  app.page.completeTask({ taskId: "seed-water-tomato" });
  assert.equal(region().querySelector('[data-task-id="seed-water-tomato"]'), null);
});

test("Lithuanian copy renders, and the file builds DOM without innerHTML or literals", async () => {
  await setup("lt");
  assert.deepEqual(
    [...region().querySelectorAll("h3")].map((h) => h.firstChild.textContent.trim()),
    ["Pavėluota", "Šiandien", "Šią savaitę", "Vėliau"],
  );
  const src = readFileSync(path.join(root, "agent/src/regions/tasks.js"), "utf8");
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(src.replace(/\/\/.*$/gm, "")));
});

test("D1: the status line and form error are translated again after a language switch", async () => {
  const ui = await setup("en");
  region().querySelector('[data-task-complete="seed-harvest-potato"]').click();
  assert.equal(text(document.querySelector("#tasks-status")), "Done: Dig the potatoes.");
  ui.drawIn("lt");
  assert.equal(text(document.querySelector("#tasks-status")), "Atlikta: Dig the potatoes.");
  // A date inside the message is formatted in the new language too.
  region().querySelector('[data-task-reschedule="seed-water-tomato"]').click();
  const input = region().querySelector('[data-task-date="seed-water-tomato"]');
  input.value = "2026-06-12";
  input.form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
  assert.match(
    text(document.querySelector("#tasks-status")),
    /^Moved "Water the tomatoes" to June 12, 2026/,
  );
  ui.drawIn("lt");
  assert.equal(
    text(document.querySelector("#tasks-status")),
    t(
      "tasks.rescheduled",
      { title: "Water the tomatoes", date: formatDate("2026-06-12", "lt") },
      "lt",
    ),
  );
  // A refused date shows its reason in the new language as well.
  region().querySelector('[data-task-reschedule="seed-feed-raspberry"]').click();
  const bad = region().querySelector('[data-task-date="seed-feed-raspberry"]');
  bad.value = "2026-02-30";
  bad.form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
  ui.drawIn("lt");
  assert.equal(text(region().querySelector('[role="alert"]')), "Pasirinkite tikrą datą.");
});

test("D3: one persistent live region, updated in place and never recreated", async () => {
  const ui = await setup("en");
  const first = document.querySelector("#tasks-status");
  assert.equal(document.querySelectorAll("#tasks-status").length, 1);
  assert.equal(first.getAttribute("role"), "status");
  region().querySelector('[data-task-complete="seed-harvest-potato"]').click();
  ui.draw();
  ui.drawIn("lt");
  assert.equal(document.querySelector("#tasks-status"), first);
  assert.equal(document.querySelectorAll("#tasks-status").length, 1);
  assert.equal(first.parentElement.tagName, "BODY"); // outside the region that is rebuilt
  assert.ok(!region().contains(first));
  // Focus is on the task summary (AW-36), never on the live region itself.
  assert.notEqual(document.activeElement, first);
  assert.equal(document.activeElement, region().querySelector("[data-tasks-summary]"));
});

test("AW-36: a refused date is tied to its field; a redraw from elsewhere keeps what was typed", async () => {
  const ui = await setup();
  region().querySelector('[data-task-reschedule="seed-water-tomato"]').click();
  const input = () => region().querySelector('[data-task-date="seed-water-tomato"]');
  // Typing, then the agent changes the garden: the form stays open with the typed date.
  input().value = "2026-06-30";
  input().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  addTask(ui.app, { title: "Added by the agent", dueDate: "2026-07-01" });
  assert.equal(input().value, "2026-06-30");
  assert.equal(input().hasAttribute("aria-invalid"), false);
  // A refused date: the message is announced (role=alert) and described by the field.
  input().value = "2026-02-30";
  input().form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
  const error = region().querySelector('[role="alert"]');
  assert.ok(error.id);
  assert.equal(input().getAttribute("aria-invalid"), "true");
  assert.equal(input().getAttribute("aria-describedby"), error.id);
  assert.equal(document.activeElement, input(), "focus returns to the field the message is about");
  // The label is a real <label for>.
  assert.equal(region().querySelector(`label[for="${input().id}"]`).textContent, "New date");
});

test("AW-36: the Done list stays open across redraws", async () => {
  const ui = await setup();
  region().querySelector('[data-task-complete="seed-harvest-potato"]').click();
  const details = () => region().querySelector(".tasks-done");
  details().open = true;
  ui.app.page.completeTask({ taskId: "seed-water-tomato" });
  assert.equal(details().open, true);
});
