// node --test agent/tests/dialog.test.mjs
// AW-24 (#66): the confirmation dialog for apply_care_plan. Runs the real site actions in the
// vendored runtime over the real page logic, with the DOM stand-ins and ScriptedModel the skill
// ships. No model is called and no network is used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ActionRegistry } from "../../public/agent/runtime/actions.js";
import { AgentNetwork } from "../../public/agent/runtime/kernel.js";
import { buildToolTable, runAgent } from "../../public/agent/runtime/runner.js";
import { TraceBus } from "../../public/agent/runtime/trace.js";
import { registerActions } from "../src/site-actions.js";
import { StubDocument } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_document.mjs";
import { StubElement } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_element.mjs";
import { ScriptedModel } from "../vendor/agentic-web/skills/agentify-website/templates/tests/scripted_model.mjs";
import { makeApp, root } from "./helpers.mjs";

const BASE = "http://localhost:8080";
const SCOPE = { base: BASE, network: "garden_care" };

// The page stand-in knows the ids in the real index.html, so a mistyped id fails loudly.
globalThis.document = StubDocument.fromHtml(
  readFileSync(path.join(root, "agent/src/index.html"), "utf8"),
  `${BASE}/`,
);
const chatInput = new StubElement("#ns-input");
document.provide("#ns-input", [chatInput]);
const { AssistantMount } = await import("../src/site.js");
const { setLocale, formatDate, t } = await import("../src/i18n.js");

/** Everything the dialog shows, as one string. */
function textOf(node) {
  if (!(node instanceof StubElement)) return String(node);
  return [node.textContent, ...node.children.map(textOf)].join(" ");
}
const openDialogs = () => document.body.children.filter((c) => c.tag === "dialog" && !c.removed);

async function setup(options) {
  const app = await makeApp(options);
  AssistantMount.page = app.page;
  const registry = new ActionRegistry();
  await registerActions({ register: registry.register.bind(registry, SCOPE) }, app.page);
  const ref = registry.catalog(SCOPE).find((a) => a.name === "apply_care_plan").ref;
  const apply = (args, confirm) =>
    registry.execute(
      registry.prepare({ kind: "action", action: ref, arguments: args }),
      confirm,
      "t",
    );
  const item = (args) => ({
    action: "apply_care_plan",
    origin: BASE,
    effect: "irreversible",
    arguments: args,
  });
  return { ...app, registry, apply, item };
}

/** Start review() and hand back the dialog it opened synchronously. */
function openReview(items) {
  const answer = AssistantMount.review(items);
  const dialog = openDialogs().at(-1);
  assert.ok(dialog?.open, "review() did not open a dialog");
  return { answer, dialog };
}
const press = (dialog, label) => {
  const button = dialog.querySelectorAll("button").find((b) => b.textContent === label);
  assert.ok(button, `no "${label}" button in the dialog`);
  button.dispatch("click");
};

test.beforeEach(() => setLocale("en"));

test("opens before the apply runs and lists every task with date, plant, type, reason and the count", async () => {
  const { page, garden, item } = await setup();
  const { planVersion, proposedCount } = page.previewCarePlan({});
  const args = { planVersion };
  const before = garden();
  const review = page.reviewApplyCarePlan(args);
  assert.equal(review.count, proposedCount);

  const { answer, dialog } = openReview([item(args)]);
  assert.equal(garden(), before, "nothing is written while the dialog is open");

  const shown = dialog.querySelectorAll("li");
  assert.equal(shown.length, review.count, "one row per task, none left out");
  for (const [i, task] of review.tasks.entries()) {
    const row = textOf(shown[i]);
    assert.ok(row.includes(formatDate(task.dueDate)), `date of ${task.proposalId}`);
    assert.ok(row.includes(task.plantLabel), `plant/variety of ${task.proposalId}`);
    assert.ok(row.includes(t(`taskType.${task.type}`)), `type of ${task.proposalId}`);
    assert.ok(task.reason.length > 0 && row.includes(task.reason), `reason of ${task.proposalId}`);
  }
  assert.ok(textOf(dialog).includes(`${review.count} tasks`), "the total count is stated");
  press(dialog, "Don't add");
  assert.equal(await answer, false);
});

test("buttons are named by effect", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const { count } = page.reviewApplyCarePlan(args);
  const { answer, dialog } = openReview([item(args)]);
  const labels = dialog.querySelectorAll("button").map((b) => b.textContent);
  assert.deepEqual(labels, [`Add ${count} tasks`, "Don't add"]);
  press(dialog, "Don't add");
  await answer;
});

test("Add confirms: exactly the listed tasks are written", async () => {
  const { page, state, apply } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const review = page.reviewApplyCarePlan(args);
  const receipts = await apply(args, (items) => {
    const { answer, dialog } = openReview(items);
    press(dialog, `Add ${review.count} tasks`);
    return answer;
  });
  assert.equal(receipts[0].status, "succeeded");
  assert.equal(receipts[0].result.createdCount, review.count);
  const written = new Set(state.getState().garden.tasks.map((x) => x.proposalId));
  for (const task of review.tasks) assert.ok(written.has(task.proposalId), task.proposalId);
  assert.equal(openDialogs().length, 0, "the dialog is removed after the answer");
});

test("Don't add leaves the state byte-identical and the agent gets an honest declined result", async () => {
  const { page, garden, apply, registry } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const before = garden();
  const receipts = await apply(args, (items) => {
    const { answer, dialog } = openReview(items);
    press(dialog, "Don't add");
    return answer;
  });
  assert.equal(receipts, null, "a declined action runs nothing");
  assert.equal(garden(), before);

  // Through the runner, the model sees a "cancelled" result that says nothing was submitted.
  const config = JSON.parse(
    readFileSync(path.join(root, "public/agent/garden_care.network.json"), "utf8"),
  );
  const manifest = JSON.parse(
    readFileSync(path.join(root, "public/agent/agent-manifest.json"), "utf8"),
  );
  const network = new AgentNetwork(config, "garden_care");
  const model = new ScriptedModel([
    { tool: "website_apply_care_plan", arguments: args },
    { text: "Understood, nothing was added." },
  ]);
  const ctx = {
    network,
    manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: network.findFrontMan(),
    history: [],
    llm: model,
    confirmWebsiteActions: (items) => {
      const { answer, dialog } = openReview(items);
      press(dialog, "Don't add");
      return answer;
    },
  };
  // The tool table must offer the irreversible tool, or the front agent could never ask.
  const spec = network.getAgentSpec(network.findFrontMan());
  assert.ok((await buildToolTable(ctx, spec, [], null)).toolByName.has("website_apply_care_plan"));
  await runAgent(ctx, ctx.frontMan, "Add those tasks", null, []);
  const [result] = model.toolResults(1);
  assert.equal(result.status, "cancelled");
  assert.match(result.message, /declined; nothing was submitted/i);
  assert.equal(garden(), before);
});

test("Escape is a decline", async () => {
  const { page, garden, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const before = garden();
  const { answer, dialog } = openReview([item(args)]);
  dialog.pressEscape();
  assert.equal(await answer, false);
  assert.equal(garden(), before);
  assert.equal(openDialogs().length, 0);
});

test("the dialog is a labelled modal that starts on its heading and has a scrollable list", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const { answer, dialog } = openReview([item(args)]);
  // Native <dialog>.showModal(): inert page, role dialog, aria-modal; named and described below.
  const heading = dialog.children[0];
  assert.equal(heading.tag, "h2");
  assert.equal(dialog.getAttribute("aria-labelledby"), heading.id);
  assert.equal(dialog.getAttribute("aria-describedby"), dialog.children[1].id);
  assert.equal(heading.autofocus, true, "focus starts on the heading");
  assert.equal(heading.tabIndex, -1, "so a stray Enter confirms nothing");
  const list = dialog.querySelectorAll("ul")[0];
  assert.equal(list.tabIndex, 0, "keyboard users can scroll a long list");
  assert.ok(list.getAttribute("aria-label"));
  press(dialog, "Don't add");
  await answer;
});

test("Tab wraps inside the dialog", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const { answer, dialog } = openReview([item(args)]);
  const stops = [
    dialog.querySelectorAll("ul")[0],
    dialog.querySelectorAll("summary")[0],
    ...dialog.querySelectorAll("button"),
  ];
  dialog.provide("button, summary, [tabindex='0']", stops);
  const last = stops.at(-1);
  const first = stops[0];
  let prevented = 0;
  const key = (shiftKey) => ({ key: "Tab", shiftKey, preventDefault: () => prevented++ });
  document.activeElement = last;
  last.focus = () => (document.activeElement = last);
  first.focus = () => (document.activeElement = first);
  dialog.dispatch("keydown", key(false));
  assert.equal(document.activeElement, first, "Tab from the last control goes to the first");
  dialog.dispatch("keydown", key(true));
  assert.equal(document.activeElement, last, "Shift+Tab from the first goes to the last");
  assert.equal(prevented, 2);
  document.activeElement = null;
  press(dialog, "Don't add");
  await answer;
});

test("a stale plan opens no dialog and the agent gets the refusal reason", async () => {
  const { page, state, garden, apply } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const open = state.getState().garden.tasks.find((x) => x.status === "open");
  assert.ok(state.completeTask(open.id).ok); // the visitor changed the garden after the preview
  const before = garden();
  await assert.rejects(
    apply(args, (items) => AssistantMount.review(items)),
    /stale-plan.*preview_care_plan again/s,
  );
  assert.equal(openDialogs().length, 0, "no dialog for a refused plan");
  assert.equal(garden(), before);
});

test("a plan that is already in the calendar opens no dialog", async () => {
  const { page, apply } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const first = await apply(args, async () => true);
  assert.equal(first[0].status, "succeeded");
  await assert.rejects(
    apply(args, (items) => AssistantMount.review(items)),
    /already in the calendar/,
  );
  assert.equal(openDialogs().length, 0);
});

test("an unknown plan or proposal opens no dialog", async () => {
  const { page, item } = await setup();
  const { planVersion } = page.previewCarePlan({});
  for (const args of [
    { planVersion: "pv1-00000000000000" },
    { planVersion, selectedProposalIds: ["nope@nope@2026-01-01"] },
  ]) {
    await assert.rejects(AssistantMount.review([item(args)]));
  }
  assert.equal(openDialogs().length, 0);
});

test("a chat form that bundles the irreversible action with others runs nothing", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const other = {
    action: "complete_task",
    origin: BASE,
    effect: "write",
    arguments: { taskId: "x" },
  };
  await assert.rejects(AssistantMount.review([other, item(args)]), /needs its own confirmation/);
  assert.equal(openDialogs().length, 0);
});

test("a partner's action with the same name gets the runtime's dialog, not ours", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const seen = [];
  AssistantMount.defaultReview = async (items) => (seen.push(items), false);
  const partner = { ...item(args), origin: "https://partner.example" };
  assert.equal(await AssistantMount.review([partner]), false);
  assert.equal(seen.length, 1);
  assert.equal(openDialogs().length, 0);
});

test("Lithuanian copy follows the count (one, few, other)", async () => {
  setLocale("lt");
  const confirm = AssistantMount.DIALOGS.apply_care_plan.confirm;
  const label = (count) => confirm({ count });
  assert.equal(label(1), "Pridėti 1 užduotį");
  assert.equal(label(2), "Pridėti 2 užduotis");
  assert.equal(label(9), "Pridėti 9 užduotis");
  assert.equal(label(10), "Pridėti 10 užduočių");
  assert.equal(label(11), "Pridėti 11 užduočių");
  assert.equal(label(21), "Pridėti 21 užduotį");
  assert.equal(AssistantMount.DIALOGS.apply_care_plan.decline({}), "Neįtraukti");
});

test("the dialog reads the visitor's language and the garden's reasons", async () => {
  const { page, item } = await setup({ locale: "lt" });
  setLocale("lt");
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  const { answer, dialog } = openReview([item(args)]);
  assert.equal(dialog.children[0].textContent, "Įtraukti šias užduotis į kalendorių?");
  const review = page.reviewApplyCarePlan(args);
  assert.ok(textOf(dialog.querySelectorAll("li")[0]).includes(review.tasks[0].reason));
  press(dialog, "Neįtraukti");
  await answer;
});

test("focus returns to the chat input when the dialog leaves it on the page", async () => {
  const { page, item } = await setup();
  const args = { planVersion: page.previewCarePlan({}).planVersion };
  document.activeElement = null;
  let focused = false;
  chatInput.focus = () => (focused = true);
  const { answer, dialog } = openReview([item(args)]);
  press(dialog, "Don't add");
  await answer;
  assert.equal(focused, true);
});
