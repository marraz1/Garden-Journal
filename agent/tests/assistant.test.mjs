// node --test agent/tests/assistant.test.mjs
// AW-32 (#74): the assistant area of the page: sample-question chips, the offline explanation
// when the runtime cannot boot, the model guidance and the key rules. DOM stand-ins only; no
// model is called, no key is used and nothing touches the network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { StubDocument } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_document.mjs";
import { StubElement } from "../vendor/agentic-web/skills/agentify-website/templates/tests/stub_element.mjs";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const html = read("agent/src/index.html");
const css = read("agent/src/style.css");

globalThis.document = StubDocument.fromHtml(html, "http://localhost:8080/");
const chatInput = new StubElement("#ns-input");
document.provide("#ns-input", [chatInput]);
const { AssistantMount } = await import("../src/site.js");
const { dictionaries, setLocale, t } = await import("../src/i18n.js");
const { ABOUT_MODELS } = await import("../src/about-models.js");

test.beforeEach(() => setLocale("en"));

const chips = () => document.querySelector("#assistant-chip-list").children;

test("sample-question chips are buttons; a click fills the chat box and focuses it, sending nothing", () => {
  AssistantMount.renderChips();
  assert.equal(document.querySelector("#assistant-chips").hidden, false);
  const buttons = chips().map((li) => li.children[0]);
  assert.ok(buttons.length >= 4);
  for (const b of buttons) {
    assert.equal(b.tag, "button");
    assert.equal(b.type, "button");
    assert.ok(b.textContent.trim().length > 0);
    assert.ok(b.dataset.i18n, "the shell can translate it on a language switch");
  }
  buttons[1].dispatch("click");
  assert.equal(chatInput.value, t("assistant.chip.apple"));
  assert.equal(chatInput.focused, true);
});

test("rendering the chips twice does not duplicate them", () => {
  AssistantMount.renderChips();
  const n = chips().length;
  AssistantMount.renderChips();
  assert.equal(chips().length, n);
});

test("every chip, note and offline message exists in both languages", () => {
  const keys = Object.keys(dictionaries.en).filter((k) =>
    /^assistant\.(chip|status\.failed|keyNote)/.test(k),
  );
  assert.ok(keys.length >= 7);
  for (const k of keys) assert.ok(dictionaries.lt[k]?.trim(), `lt.${k}`);
});

test("offline: runtime failure says why, keeps the page usable and hides the dead panel", () => {
  AssistantMount.renderChips();
  AssistantMount.renderModelGuide();
  AssistantMount.showOffline("runtime");
  const status = document.querySelector("#assistant-status");
  assert.equal(status.dataset.i18n, "assistant.status.failed.runtime");
  assert.match(status.textContent, /offline/);
  assert.match(status.textContent, /garden and the calendar still work/);
  for (const id of ["#agent-app", "#assistant-chips", "#assistant-models"])
    assert.equal(document.querySelector(id).hidden, true, id);
});

test("offline: missing garden data gets its own reason, in Lithuanian too", () => {
  AssistantMount.showOffline("page");
  assert.equal(
    document.querySelector("#assistant-status").dataset.i18n,
    "assistant.status.failed.page",
  );
  setLocale("lt");
  AssistantMount.setStatus("assistant.status.failed.runtime");
  assert.match(document.querySelector("#assistant-status").textContent, /neprisijungęs/);
});

test("model guidance shows the recommended model and the honest status, per language", () => {
  AssistantMount.renderModelGuide();
  const body = () =>
    document.querySelector("#assistant-models-body").children.map((p) => p.textContent);
  assert.equal(document.querySelector("#assistant-models").hidden, false);
  assert.equal(
    document.querySelector("#assistant-models-summary").textContent,
    ABOUT_MODELS.text.en.heading,
  );
  assert.deepEqual(body(), [
    ABOUT_MODELS.text.en.recommended,
    ABOUT_MODELS.text.en.fallback,
    ABOUT_MODELS.text.en.status,
  ]);
  setLocale("lt");
  AssistantMount.renderModelGuide();
  assert.equal(body()[0], ABOUT_MODELS.text.lt.recommended);
});

test("the page states where the key lives, and the assistant code never reads or writes it", () => {
  assert.match(
    dictionaries.en["assistant.keyNote"],
    /sent only to the AI provider you choose, never to this site/,
  );
  assert.ok(html.includes('data-i18n="assistant.keyNote"'));
  assert.ok(!/server never receives/i.test(dictionaries.en["assistant.keyNote"]));
  assert.match(dictionaries.en["assistant.keyNote"], /delete the setup/);
  const src = read("agent/src/site.js");
  assert.ok(
    !/localStorage|sessionStorage|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon/.test(src),
  );
  assert.ok(
    !/byokKey/.test(src.replace(/engine\.byokKey/g, "")),
    "only the runtime's needsKey test reads it",
  );
  assert.ok(!/console\.\w+\([^)]*(key|byok)/i.test(src.replace(/Assistant startup failed/g, "")));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(src));
});

test("chips and the model guide are laid out for 44 px targets and wrap on 360 px", () => {
  assert.match(css, /\.assistant-chip-list\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.assistant-chip\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.assistant-models summary\s*\{[^}]*min-height:\s*var\(--target\)/);
});

test("offline hides both notes, since there is no settings panel to enter a key", () => {
  AssistantMount.showOffline("runtime");
  for (const id of ["#assistant-note", "#assistant-key-note"])
    assert.equal(document.querySelector(id).hidden, true, id);
});

test("a chip never overwrites what the visitor typed, but replaces an empty box or another chip", () => {
  AssistantMount.renderChips();
  const [first, second] = chips().map((li) => li.children[0]);
  chatInput.value = "";
  chatInput.focused = false;
  first.dispatch("click");
  assert.equal(chatInput.value, t("assistant.chip.plan"));
  second.dispatch("click");
  assert.equal(chatInput.value, t("assistant.chip.apple"));
  chatInput.value = "my own question";
  chatInput.focused = false;
  first.dispatch("click");
  assert.equal(chatInput.value, "my own question");
  assert.equal(chatInput.focused, true);
});

test("offline: a runtime that did not start in time names the saved provider and offers to clear the setup", () => {
  AssistantMount.showOffline("timeout");
  const status = document.querySelector("#assistant-status");
  assert.equal(status.dataset.i18n, "assistant.status.failed.timeout");
  assert.match(status.textContent, /did not answer within 10 seconds/);
  assert.equal(document.querySelector("#assistant-recovery").hidden, false);
  assert.equal(document.querySelector("#agent-app").hidden, true);
  setLocale("lt");
  AssistantMount.setStatus("assistant.status.failed.timeout");
  assert.match(status.textContent, /neatsakė per 10 sekundžių/);
});
