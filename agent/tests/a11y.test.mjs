// node --test agent/tests/a11y.test.mjs
// AW-36 (#78): accessibility behaviour that can be checked without a browser: colour contrast of
// the design tokens (both themes), the shell's focus and live-region helpers, the assistant
// reply log and the rules in the stylesheet and the page. The browser audit (axe, keyboard walk,
// zoom, forced colours) is recorded in agent/A11Y.md; this file keeps its fixes from regressing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { JSDOM } from "jsdom";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const css = read("agent/src/style.css");
const html = read("agent/src/index.html");

const dom = new JSDOM("<!doctype html><html lang='en'><body></body></html>");
globalThis.document = dom.window.document;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.HTMLElement = dom.window.HTMLElement;
const { setText, focusKey, restoreFocus, drawRevealing } = await import("../src/a11y.js");
const { AssistantMount } = await import("../src/site.js");

const setBody = (markup) => {
  document.body.innerHTML = markup;
};
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- contrast of the tokens

/** oklch(L C h) to relative luminance (Ottosson's oklab matrices, then WCAG's weights). */
function luminance(oklch) {
  const [L, C, h] = oklch
    .match(/oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/)
    .slice(1)
    .map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  // oklab gives linear sRGB, which is what the luminance formula wants.
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}
const contrast = (x, y) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
const tokens = (block) =>
  Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(oklch\([^)]*\))/g)].map((m) => [m[1], m[2]]),
  );
const sliceBlock = (opener) => {
  const start = css.indexOf(opener);
  assert.ok(start >= 0, `${opener} not found`);
  return css.slice(
    start,
    css.indexOf("\n  }", start) > 0 && opener.startsWith("  ")
      ? css.indexOf("\n  }", start)
      : css.indexOf("\n}", start),
  );
};
const light = tokens(sliceBlock(":root {"));
const dark = tokens(sliceBlock("  :root {"));
// Agent panels paint white text on --ns-primary / --ns-accent in both themes.
assert.notEqual(light.background, dark.background, "both theme blocks were found");
const nsPrimary = /--ns-primary:\s*(oklch\([^)]*\))/.exec(css)[1];

test("text and control colours meet 4.5:1 in both themes (white on primary and harvest included)", () => {
  const pairs = [
    ["foreground", "background"],
    ["foreground", "card"],
    ["card-foreground", "card"],
    ["muted-foreground", "background"],
    ["muted-foreground", "card"],
    ["muted-foreground", "secondary"],
    ["primary-foreground", "primary"], // pressed buttons, skip link
    ["harvest-foreground", "harvest"],
    ["primary", "card"], // links and the status line
    ["primary", "background"],
    ["destructive", "card"], // form error text
    ["foreground", "harvest-muted"], // notices, badges
  ];
  for (const [name, theme] of [
    ["light", light],
    ["dark", dark],
  ]) {
    for (const [fg, bg] of pairs) {
      const ratio = contrast(theme[fg], theme[bg]);
      assert.ok(ratio >= 4.5, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
  // Both runtime accents hold white text, in light and dark mode alike.
  assert.ok(contrast("oklch(1 0 0)", nsPrimary) >= 4.5, "white on --ns-primary");
  assert.match(css, /--ns-accent:\s*oklch\(0\.49 0\.078 148\)/);
});

test("focus ring and text-field borders meet 3:1 against the surfaces they sit on", () => {
  const [lightField, darkField] = [...css.matchAll(/--control-border:\s*(oklch\([^)]*\))/g)].map(
    (m) => m[1],
  );
  const control = { light: lightField, dark: darkField };
  for (const [name, theme] of [
    ["light", light],
    ["dark", dark],
  ]) {
    for (const surface of ["background", "card", "secondary"]) {
      assert.ok(contrast(theme.ring, theme[surface]) >= 3, `${name}: ring on ${surface}`);
    }
    assert.ok(contrast(control[name], theme.card) >= 3, `${name}: field border on card`);
  }
});

// ---------------------------------------------------------------- shell helpers

test("setText leaves an unchanged live region alone (no mutation, so no second announcement)", async () => {
  setBody('<p id="s" role="status">Same</p>');
  const el = document.querySelector("#s");
  let mutations = 0;
  new MutationObserver((records) => (mutations += records.length)).observe(el, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  setText(el, "Same");
  await tick();
  assert.equal(mutations, 0);
  setText(el, "Changed");
  await tick();
  assert.equal(el.textContent, "Changed");
  assert.ok(mutations > 0);
});

test("focus inside a rebuilt region goes back to its replacement; elsewhere it is left alone", () => {
  const draw = (ids) => {
    document.querySelector("#tasks-region").innerHTML =
      '<p data-tasks-summary tabindex="-1">open</p>' +
      ids
        .map(
          (id) =>
            `<button data-task-complete="${id}">Done ${id}</button><button data-task-reschedule="${id}">Move ${id}</button>`,
        )
        .join("");
  };
  setBody(
    '<button id="outside">x</button><div id="tasks-region"></div><div id="garden-region"></div>',
  );
  draw(["a", "b"]);

  document.querySelector('[data-task-reschedule="b"]').focus();
  const key = focusKey(document);
  assert.equal(key, '[data-task-reschedule="b"]');
  draw(["a", "b"]);
  assert.equal(document.activeElement, document.body, "the rebuild drops focus");
  assert.equal(restoreFocus(document, key), true);
  assert.equal(document.activeElement.dataset.taskReschedule, "b");

  // The task is gone (completed by the agent): focus falls back to the summary, not to <body>.
  document.querySelector('[data-task-complete="b"]').focus();
  const gone = focusKey(document);
  draw(["a"]);
  assert.equal(restoreFocus(document, gone), true);
  assert.equal(document.activeElement.hasAttribute("data-tasks-summary"), true);

  // Focus outside the regions: no key, nothing is moved.
  document.querySelector("#outside").focus();
  assert.equal(focusKey(document), null);
  assert.equal(restoreFocus(document, '[data-task-complete="a"]'), false);
  assert.equal(document.activeElement.id, "outside");

  // A plant chip is carried over too.
  document.querySelector("#garden-region").innerHTML =
    '<button class="garden-chip" data-plant-id="p-1">Apple</button>';
  document.querySelector(".garden-chip").focus();
  assert.equal(focusKey(document), '.garden-chip[data-plant-id="p-1"]');
});

test("a live region inside a hidden panel gets its text after the panel is shown", async () => {
  setBody('<section id="panel" hidden><p id="status" role="status"></p></section>');
  const panel = document.querySelector("#panel");
  const status = document.querySelector("#status");
  const shown = drawRevealing(
    panel,
    status,
    (target) => {
      target.textContent = "Plan ready";
      return true;
    },
    5,
  );
  assert.equal(shown, true);
  assert.equal(panel.hidden, false);
  assert.equal(status.textContent, "", "revealed empty, so the later text is a change");
  await tick(30);
  assert.equal(status.textContent, "Plan ready");

  // Already visible: the text goes straight into the region.
  drawRevealing(
    panel,
    status,
    (target) => {
      target.textContent = "Updated";
      return true;
    },
    5,
  );
  assert.equal(status.textContent, "Updated");

  // Nothing to show: hidden again, no late write.
  drawRevealing(panel, status, () => false, 5);
  assert.equal(panel.hidden, true);
});

// ---------------------------------------------------------------- assistant replies

test("replies the assistant adds to the chat are copied into the persistent log, once each", async () => {
  setBody(
    '<div id="ns-msgs"><div class="ns-msg bot">Greeting</div></div><div id="assistant-live" role="log"></div>',
  );
  AssistantMount.announceReplies();
  const messages = document.querySelector("#ns-msgs");
  const add = (cls, text) => {
    const node = document.createElement("div");
    node.className = `ns-msg ${cls}`;
    node.textContent = text;
    messages.append(node);
  };
  add("user", "What is overdue?");
  add("bot ns-turn-status", "Working...");
  add("bot ns-consent", "Allow this site?");
  add("bot", "   ");
  add("bot ns-private-note", "Private to you. Booking code: X1");
  add("bot", 'website_complete_task: ok\n{\n  "ok": true\n}');
  add("bot", "Note: this is fine.\nSecond line of a normal reply.");
  add("bot", "Two tasks are overdue.");
  await tick();
  const lines = [...document.querySelectorAll("#assistant-live p")].map((p) => p.textContent);
  assert.deepEqual(lines, [
    "Note: this is fine.\nSecond line of a normal reply.",
    "Two tasks are overdue.",
  ]);

  for (let i = 0; i < 8; i++) add("bot", `Reply ${i}`);
  await tick();
  const kept = [...document.querySelectorAll("#assistant-live p")].map((p) => p.textContent);
  assert.equal(kept.length, 5, "the log stays short");
  assert.equal(kept.at(-1), "Reply 7");
});

// ---------------------------------------------------------------- page and stylesheet rules

test("real runtime markup: a reply is announced once; receipts, private notes, status and the visitor's text never", async () => {
  // Shapes copied from public/agent/runtime/ui.js: addBubble (div.ns-msg), runUserTurn (receipt text,
  // reply rendered as markdown children), renderPrivateNote, turn status with a spinner.
  setBody('<div id="ns-msgs"></div><div id="assistant-live" role="log"></div>');
  const messages = document.querySelector("#ns-msgs");
  assert.equal(messages.closest("[role=log],[aria-live]"), null, "the runtime's list is not live");
  AssistantMount.announceReplies();
  const bubble = (cls) => {
    const el = document.createElement("div");
    el.className = `ns-msg ${cls}`;
    messages.append(el);
    return el;
  };
  bubble("user").textContent = "Mark the tomatoes done";
  const status = bubble("bot ns-turn-status");
  status.innerHTML =
    '<span class="ns-turn-status-spinner"></span><span class="ns-turn-status-text">Working</span>';
  status.querySelector(".ns-turn-status-text").textContent = "Thinking...";
  // Receipt: empty bubble, text set right after (ui.js:647-648).
  bubble("bot").textContent =
    'website_complete_task: ok\n{\n  "ok": true,\n  "next": "2027-01-22"\n}';
  // Reply: bubble made empty, then filled with rendered markdown.
  const reply = bubble("bot");
  const para = document.createElement("p");
  para.textContent = "Done. Next watering is on 22 January.";
  reply.append(para);
  // Private note: empty bubble, class added, heading and lines appended.
  const note = bubble("bot");
  note.classList.add("ns-private-note");
  const heading = document.createElement("strong");
  heading.textContent = "Private to you. The assistant can't see this.";
  const line = document.createElement("div");
  line.append(
    "Booking code: ",
    Object.assign(document.createElement("span"), { textContent: "X1" }),
  );
  note.append(heading, line);
  // Later changes inside existing bubbles (spinner text, scrolling) are not new replies.
  status.querySelector(".ns-turn-status-text").textContent = "Almost there...";
  await tick();
  const lines = [...document.querySelectorAll("#assistant-live p")].map((p) => p.textContent);
  assert.deepEqual(lines, ["Done. Next watering is on 22 January."]);
  assert.doesNotMatch(document.querySelector("#assistant-live").textContent, /ok|X1|tomatoes/);
});

test("the settings code never turns the runtime's chat list into a log (it would read receipts)", () => {
  assert.doesNotMatch(read("agent/src/llm-settings.js"), /setAttribute\(\s*"role",\s*"log"/);
});

test("the page has one status region per area, a reply log and an alert for notices", () => {
  assert.match(html, /<p id="tasks-status"[^>]*role="status"/);
  assert.doesNotMatch(
    html,
    /id="tasks-status"[^>]*tabindex/,
    "the live region is not a focus target",
  );
  assert.match(html, /<p id="plan-status"[^>]*role="status"/);
  assert.match(html, /<p id="assistant-status"[^>]*role="status"/);
  assert.match(html, /id="assistant-live"[\s\S]*?role="log"[\s\S]*?aria-label="Assistant replies"/);
  assert.match(html, /<div id="notice"[^>]*role="alert"/);
  assert.equal((html.match(/role="status"/g) ?? []).length, 4, "load, tasks, plan, assistant");
});

test("the top bar sticks only where it leaves room; focus is never hidden behind it", () => {
  const base = /\.topbar\s*\{([^}]*)\}/.exec(css)[1];
  assert.match(base, /position:\s*relative/);
  assert.doesNotMatch(base, /sticky/);
  assert.match(
    css,
    /@media \(min-width: 48rem\) and \(min-height: 36rem\)\s*\{\s*\.topbar\s*\{\s*position:\s*sticky;[\s\S]*?scroll-padding-top/,
  );
});

test("forced colours keep the pressed and expanded states visible; motion can be turned off", () => {
  const block = css.slice(css.indexOf("@media (forced-colors: active)"));
  assert.match(block, /\[aria-pressed="true"\][\s\S]*?forced-color-adjust:\s*none/);
  assert.match(block, /background:\s*Highlight/);
  assert.match(block, /color:\s*HighlightText/);
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation:\s*none !important/,
  );
  // The only rule that drops an outline is the dialog heading, which takes focus on open but
  // cannot be operated (a visible ring there would suggest it is a control).
  const removed = [...css.matchAll(/([^{}]+)\{[^{}]*outline:\s*(?:none|0)\b[^{}]*\}/g)].map((m) =>
    m[1].replace(/\s+/g, " ").trim(),
  );
  assert.deepEqual(removed, [".assistant-review h2:focus"]);
});

test("the dark theme repaints what the runtime hard-codes white, (links and the profile hint are AW-56's)", () => {
  assert.match(css, /prefers-color-scheme: dark\)\s*\{\s*#agent-app\s*:is\([\s\S]*?\.ns-anode/);
  assert.match(css, /#agent-app ::placeholder\s*\{\s*color:\s*var\(--muted-foreground\)/);
  assert.match(css, /#agent-app :is\(\.ns-aname, \.ns-arole\)\s*\{\s*font-size:\s*1rem/);
});
