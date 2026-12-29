// node --test agent/tests/page-shell.test.mjs
// AW-29 (#71): the page shell. Copy parity, design tokens, accessibility rules that can be
// checked from the source, and that what is built is what is published. No browser, no model.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { dictionaries, plural, t } from "../src/i18n.js";
import { loadPageModule, makeApp, publishedData, root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const html = read("agent/src/index.html");
const css = read("agent/src/style.css");
const squash = (s) => s.replace(/\s+/g, " ").trim();

test("en and lt have identical key sets, no empty values, and the same placeholders", () => {
  const en = Object.keys(dictionaries.en).sort();
  const lt = Object.keys(dictionaries.lt).sort();
  assert.deepEqual(en, lt);
  for (const key of en) {
    for (const lang of ["en", "lt"])
      assert.ok(dictionaries[lang][key].trim(), `${lang}.${key} is empty`);
    const holes = (s) =>
      [...s.matchAll(/\{(\w+)\}/g)]
        .map((m) => m[1])
        .sort()
        .join();
    assert.equal(
      holes(dictionaries.en[key]),
      holes(dictionaries.lt[key]),
      `placeholders of ${key}`,
    );
  }
});

test("every data-i18n key in index.html exists, and the HTML fallback is the English copy", () => {
  const found = [
    ...html.matchAll(/<([a-z0-9]+)[^>]*\sdata-i18n(?:-label)?="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g),
  ];
  assert.ok(found.length >= 10);
  for (const [, , key, inner] of found) {
    assert.ok(Object.hasOwn(dictionaries.en, key), `missing key ${key}`);
    if (!inner.includes("<"))
      assert.equal(squash(inner), dictionaries.en[key], `fallback text of ${key}`);
  }
});

test("source files hold no user-facing English strings outside the dictionaries", () => {
  for (const file of ["ui.js", "site.js", "regions/garden.js", "regions/tasks.js"]) {
    const src = read("agent/src", file);
    const literals = [...src.matchAll(/textContent\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(literals, [], `${file} sets text from a literal`);
  }
});

test("plural forms follow the language", () => {
  assert.equal(plural("dialog.addTasks", 1, {}, "en"), "Add 1 task");
  assert.equal(plural("dialog.addTasks", 14, {}, "en"), "Add 14 tasks");
  assert.equal(plural("dialog.addTasks", 14, {}, "lt"), "Pridėti 14 užduočių");
  assert.equal(t("no.such.key"), "no.such.key");
});

test("the stylesheet's tokens equal the main app's (src/app/globals.css)", () => {
  const globals = read("src/app/globals.css");
  const block = (source, opener) => {
    const start = source.indexOf(opener);
    assert.ok(start >= 0, `${opener} not found`);
    return source.slice(start, source.indexOf("\n}", start));
  };
  const tokens = (source) =>
    Object.fromEntries(
      [...source.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
    );
  const appLight = tokens(block(globals, ":root {"));
  const appDark = tokens(block(globals, ".dark {"));
  const siteLight = tokens(block(css, ":root {"));
  const siteDark = tokens(block(css, "  :root {"));
  const names = [
    "background",
    "foreground",
    "card",
    "card-foreground",
    "primary",
    "primary-foreground",
    "secondary",
    "muted",
    "muted-foreground",
    "destructive",
    "border",
    "ring",
    "harvest",
    "harvest-foreground",
    "harvest-muted",
    "radius",
  ];
  for (const name of names) {
    assert.equal(siteLight[name], appLight[name], `light --${name}`);
    if (name !== "radius") assert.equal(siteDark[name], appDark[name], `dark --${name}`);
  }
});

test("glass (backdrop-filter) is only used on the floating top bar", () => {
  const uses = [...css.matchAll(/([^{}]+)\{[^{}]*backdrop-filter/g)].map((m) => squash(m[1]));
  assert.deepEqual(uses, [".topbar"]);
  assert.ok(!/backdrop-filter/.test(html));
});

test("touch targets are at least 44 px and body text at least 16 px", () => {
  assert.match(css, /--target:\s*2\.75rem/); // 44 px
  assert.match(css, /button\s*\{[^}]*min-height:\s*var\(--target\)/);
  assert.match(css, /button\s*\{[^}]*min-width:\s*var\(--target\)/);
  assert.match(css, /body\s*\{[^}]*font:\s*1rem\//);
  const sizes = [...css.matchAll(/font-size:\s*([\d.]+)(px|rem)/g)].filter(
    (m) => !m[0].includes("13px"),
  );
  for (const [, n, unit] of sizes)
    assert.ok(unit === "rem" ? Number(n) >= 1 : Number(n) >= 16, `font-size ${n}${unit}`);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
});

test("the page is keyboard reachable and carries no inline script, handler or secret", () => {
  assert.ok(!/<script(?![^>]*\ssrc=)/i.test(html), "inline <script>");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "inline event handler");
  assert.ok(
    !/(api[_-]?key|secret|token|sk-[a-z0-9]{8})/i.test(html.replace(/data-i18n="[^"]*"/g, "")),
    "secret-looking text",
  );
  assert.match(html, /<a class="skip-link" href="#garden"/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /<main>/);
  for (const id of [
    "agent-app",
    "assistant-status",
    "garden-region",
    "tasks-region",
    "reset-demo",
    "lang-en",
    "lang-lt",
  ]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  // Every control is a real button or link, never a clickable div.
  assert.ok(!/<(div|span)[^>]*\s(onclick|role="button")/.test(html));
});

test("the page glue builds App.page from schema-parsed data (raw JSON would crash the plan engine)", async () => {
  const { page, state } = await makeApp();
  const preview = page.previewCarePlan({});
  assert.equal(preview.ok, true);
  assert.ok(preview.proposedCount > 0);
  assert.equal(state.getState().today, "2026-06-10");
  const { createApp } = await loadPageModule();
  assert.throws(
    () => createApp({ ...publishedData(), rules: [{ not: "a rule file" }] }),
    "invalid rules are rejected",
  );
});

test("the build publishes what the page loads", async () => {
  const { DATA_FILES } = await loadPageModule();
  for (const name of DATA_FILES)
    assert.ok(existsSync(path.join(root, "public/agent/data", name)), name);
  for (const name of [
    "index.html",
    "style.css",
    "page.js",
    "i18n.js",
    "site.js",
    "ui.js",
    "site-actions.js",
  ]) {
    assert.ok(existsSync(path.join(root, "public/agent", name)), name);
  }
  // site-actions.js and site.js import the page by URL, not a private copy of it.
  for (const name of ["site-actions", "site", "ui"]) {
    const out = read("public/agent", `${name}.js`);
    assert.ok(out.includes('"./page.js"'), `${name}.js must import ./page.js`);
    assert.ok(!out.includes("careRuleSetSchema"), `${name}.js must not bundle its own page logic`);
  }
});
