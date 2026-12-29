// node --test agent/tests/i18n.test.mjs
// AW-35 (#77): en and lt dictionaries with identical key sets, English by default, and no
// user-facing string outside the dictionaries. No browser, no model.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ABOUT_MODELS } from "../src/about-models.js";
import { DEFAULT_LOCALE, LOCALES, dictionaries, getLocale, setLocale, t } from "../src/i18n.js";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const src = (...p) => path.join(root, "agent/src", ...p);

/** Keys present in one dictionary and not the other: [onlyInA, onlyInB]. */
const keyDiff = (a, b) => [
  Object.keys(a).filter((k) => !Object.hasOwn(b, k)),
  Object.keys(b).filter((k) => !Object.hasOwn(a, k)),
];

test("AC-1: en.json and lt.json hold identical key sets (read from the files, not the bundle)", () => {
  const en = JSON.parse(read("agent/src/i18n/en.json"));
  const lt = JSON.parse(read("agent/src/i18n/lt.json"));
  assert.deepEqual(keyDiff(en, lt), [[], []]);
  assert.deepEqual(LOCALES, ["en", "lt"]);
  assert.deepEqual(Object.keys(dictionaries.en), Object.keys(en));
  assert.ok(Object.keys(en).length > 100);
});

const holes = (text) =>
  [...text.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join();
/** Keys whose {placeholder} sets differ between two dictionaries. */
const placeholderDiff = (a, b) =>
  Object.keys(a).filter((k) => Object.hasOwn(b, k) && holes(a[k]) !== holes(b[k]));

test("AC-1: every key has the same {placeholders} in en and lt (negative control included)", () => {
  assert.deepEqual(placeholderDiff(dictionaries.en, dictionaries.lt), []);
  assert.deepEqual(placeholderDiff({ k: "Add {count} tasks" }, { k: "Pridėti {n}" }), ["k"]);
  assert.deepEqual(placeholderDiff({ k: "Add {count}" }, { k: "Pridėti" }), ["k"]);
  assert.deepEqual(placeholderDiff({ k: "{a} {b}" }, { k: "{b} {a}" }), [], "order is free");
});

/** Every data-i18n* value in the markup that is missing from a dictionary. */
const missingKeys = (markup, dicts) =>
  [...markup.matchAll(/\sdata-i18n[\w-]*="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((key) => dicts.some((d) => !Object.hasOwn(d, key)));

test("every data-i18n, data-i18n-label and other data-i18n-* value in index.html is in both dictionaries", () => {
  const html = read("agent/src/index.html");
  assert.ok((html.match(/\sdata-i18n[\w-]*="/g) ?? []).length >= 20);
  assert.deepEqual(missingKeys(html, [dictionaries.en, dictionaries.lt]), []);
  // Negative control: an unknown key, and a key present in only one language.
  assert.deepEqual(missingKeys('<p data-i18n="no.such.key">x</p>', [dictionaries.en]), [
    "no.such.key",
  ]);
  assert.deepEqual(missingKeys('<p data-i18n-label="a.b">x</p>', [{ "a.b": "A" }, {}]), ["a.b"]);
  assert.deepEqual(missingKeys('<p data-i18n-title="a.b">x</p>', [{}]), ["a.b"]);
});

test("AC-2: the parity check fails when the key sets differ (negative control)", () => {
  const en = { "a.one": "One", "a.two": "Two" };
  assert.deepEqual(keyDiff(en, { "a.one": "Viena" }), [["a.two"], []], "a key missing in lt");
  assert.deepEqual(keyDiff({ "a.one": "One" }, en), [[], ["a.two"]], "a key missing in en");
  assert.deepEqual(keyDiff(en, { "a.one": "Viena", "a.two": "Dvi", "a.x": "?" }), [[], ["a.x"]]);
  assert.throws(() => assert.deepEqual(keyDiff(en, { "a.one": "Viena" }), [[], []]));
});

test("AC-1: English is the default, an unknown or missing choice falls back to it", () => {
  assert.equal(DEFAULT_LOCALE, "en");
  assert.match(read("agent/src/index.html"), /<html lang="en">/);
  setLocale("xx"); // ignored
  assert.equal(getLocale(), "en");
  assert.equal(t("app.title"), "Garden Care Assistant");
  setLocale("lt");
  assert.equal(getLocale(), "lt");
  assert.equal(t("app.title"), "Sodo priežiūros padėjėjas");
  setLocale("en");
  assert.equal(getLocale(), "en");
});

test("the page description is translated through the dictionaries like the rest", () => {
  const html = read("agent/src/index.html");
  const content = /<meta\s+name="description"\s+content="([^"]*)"/.exec(
    html.replace(/\s+/g, " "),
  )?.[1];
  assert.equal(content, dictionaries.en["app.description"]);
  assert.ok(dictionaries.lt["app.description"].trim());
  assert.match(read("agent/src/ui.js"), /meta\[name="description"\][^;]*app\.description/);
});

test("the About-models copy (a data module, not a dictionary) has both languages with the same fields", () => {
  const { en, lt } = ABOUT_MODELS.text;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(lt).sort());
  for (const key of Object.keys(en)) assert.ok(en[key].trim() && lt[key].trim(), key);
});

/**
 * User-facing literals set straight into the page from JavaScript: text content, accessible
 * names, placeholders, and the (tag, class, text) helpers the regions use.
 */
const LITERAL_PATTERNS = [
  [/\.(?:textContent|innerText)\s*=\s*(["'`])(?=[^"'`$]*[A-Za-z]{2})/g, "textContent = literal"],
  [
    /\.(?:placeholder|title|alt|ariaLabel)\s*=\s*(["'`])(?=[^"'`$]*[A-Za-z]{2})/g,
    "attribute = literal",
  ],
  [
    /setAttribute\(\s*"(?:aria-label|aria-description|title|placeholder|alt)"\s*,\s*(["'`])(?=[^"'`$]*[A-Za-z]{2})/g,
    "setAttribute(name, literal)",
  ],
  [
    /\b(?:el|make|cell)\(\s*(?:doc\s*,\s*)?"[a-z0-9]+"\s*,\s*"[^"]*"\s*,\s*"[^"]*[A-Za-z]{2}/g,
    "helper(tag, class, literal)",
  ],
  [/\b(?:alert|confirm|prompt)\(\s*(["'`])/g, "dialog with literal text"],
];
const findLiterals = (code) =>
  LITERAL_PATTERNS.flatMap(([pattern, label]) =>
    [...code.matchAll(pattern)].map((m) => `${label}: ${m[0]}`),
  );

test("AC-3: the scanner catches a hard-coded string (negative control)", () => {
  assert.ok(findLiterals('node.textContent = "Save";').length);
  assert.ok(findLiterals('button.setAttribute("aria-label", "Close");').length);
  assert.ok(findLiterals('input.placeholder = "Type here";').length);
  assert.ok(findLiterals('const b = el("button", "tasks-save", "Save date");').length);
  assert.ok(findLiterals('window.confirm("Sure?")').length);
  assert.deepEqual(findLiterals("node.textContent = t(key); el.textContent = `${count}`;"), []);
  assert.deepEqual(findLiterals('el.textContent = "";'), [], "an empty reset is not copy");
});

test("AC-3: no user-facing string is hard-coded in the page's modules", () => {
  // Out of scope on purpose: about-models.js (both languages, checked above), site-actions.js
  // (descriptions the model reads, English by design), bridge/ (another origin's shared read).
  const skip = new Set(["about-models.js", "site-actions.js"]);
  const files = [
    ...readdirSync(src()).filter((f) => f.endsWith(".js") && !skip.has(f)),
    ...readdirSync(src("regions")).map((f) => `regions/${f}`),
  ];
  assert.ok(files.length >= 8);
  for (const file of files) {
    const code = read("agent/src", file)
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    assert.deepEqual(findLiterals(code), [], `${file} sets copy from a literal`);
  }
});

test("AC-3: every static string in index.html is a dictionary key with the English text as fallback", () => {
  // A text node of the page that is not marked data-i18n would be English-only. Collect the
  // visible text of elements without data-i18n and without an i18n ancestor.
  const body = read("agent/src/index.html").split("<body>")[1];
  const stripped = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<([a-z0-9]+)\b[^>]*\sdata-i18n="[^"]*"[^>]*>[\s\S]*?<\/\1\s*>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Left on purpose: the colon after "Today" and the language names, which name themselves.
  const left = stripped.replace(/\b(?:EN|LT)\b/g, "").replace(/[:\s]+/g, "");
  assert.equal(left, "", `untranslated text in index.html: ${stripped}`);
});
