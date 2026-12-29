// node --test agent/tests/app-link.test.mjs
// #307 (AC-6 of #80): the demo links back to the main app, in the visitor's language.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { dictionaries } from "../src/i18n.js";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const html = read("agent/src/index.html");
const css = read("agent/src/style.css");
const ui = read("agent/src/ui.js");

test("the footer holds a plain, translated link to the main app", () => {
  const link = /<a\s[^>]*id="app-link"[^>]*>/.exec(html)?.[0];
  assert.ok(link, "no #app-link in index.html");
  assert.match(link, /\shref="\/en"/, "fallback href is the English app");
  assert.match(link, /data-i18n="footer\.appLink"/);
  assert.doesNotMatch(link, /target=|role=|onclick/);
  assert.match(html, /<footer[^>]*>[\s\S]*id="app-link"[\s\S]*<\/footer>/);
  assert.equal(dictionaries.en["footer.appLink"], "Sign in to track a real garden");
  assert.ok(dictionaries.lt["footer.appLink"]?.trim());
});

test("the href follows the language: lt -> /, en -> /en, set on every static-copy pass", () => {
  assert.match(ui, /getLocale\(\) === "lt" \? "\/" : "\/en"/);
  assert.match(ui, /setAttribute\("href"/);
  // applyStaticCopy runs on every render, including after a language switch.
  assert.match(ui, /function render[\s\S]*?applyStaticCopy\(\)/);
  assert.doesNotMatch(ui, /\.innerHTML|insertAdjacentHTML/);
});

test("the link has a 44 px target, 16 px text, a focus ring and theme tokens only", () => {
  const rule = /\.app-link\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /min-height:\s*var\(--target\)/);
  assert.match(rule, /font-size:\s*1rem/);
  assert.doesNotMatch(
    rule,
    /#[0-9a-f]{3,6}|rgb\(|oklch\(/i,
    "colours come from tokens (dark mode)",
  );
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--ring\)/);
});
