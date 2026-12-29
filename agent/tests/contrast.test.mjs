// node --test agent/tests/contrast.test.mjs
// AW-56 QA D1: the runtime panel's links, warning hint and focus ring in dark mode. The colours
// come from the theme tokens in style.css; the ratios are computed here (WCAG 2.x relative
// luminance) against the real stacked background (card, plus the 6% primary tint the runtime
// puts behind its key help). A browser pass with computed styles backs this up (see README).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { root } from "./helpers.mjs";

const css = readFileSync(path.join(root, "agent/src/style.css"), "utf8");

/** oklch(L C h) to an sRGB triple in 0..255 (Oklab matrices from the CSS Color 4 spec). */
function oklch(text) {
  const [l, c, h] = text.trim().split(/\s+/).map(Number);
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return lin.map((v) => {
    const x = Math.min(1, Math.max(0, v));
    return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  });
}
const luminance = (rgb) =>
  rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (top, bottom, share) => top.map((v, i) => v * share + bottom[i] * (1 - share));

/** The tokens of one rule block, as sRGB. */
function tokens(block) {
  const out = {};
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*oklch\(([^)/]+)\)\s*;/g))
    out[name] = oklch(value);
  return out;
}
const light = tokens(css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {"))));
const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const dark = tokens(css.slice(darkStart, css.indexOf("}", css.indexOf(":root", darkStart))));
const panelStart = css.indexOf("#agent-app {");
const nsPrimary = tokens(css.slice(panelStart, css.indexOf("}", panelStart))).primary ?? null;
const sage = tokens(css.slice(panelStart, css.indexOf("}", panelStart)))["ns-primary"];

test("the runtime's own colours fail in dark mode: that is why the override exists", () => {
  assert.ok(nsPrimary === null && sage, "the panel keeps the dark sage --ns-primary");
  assert.ok(ratio(sage, dark.card) < 3, "sage links on the dark card");
});

test("dark mode: links and the focus ring use the lighter primary and pass", () => {
  const keyHelp = mix(sage, dark.card, 0.06); // .ns-key-help tint behind the provider links
  assert.ok(ratio(dark.primary, dark.card) >= 4.5, "link on card");
  assert.ok(ratio(dark.primary, keyHelp) >= 4.5, "link on the key help tint");
  assert.ok(ratio(dark.primary, dark.card) >= 3, "focus ring on card (non-text, 3:1)");
  assert.ok(ratio(dark.primary, dark.background) >= 3, "focus ring on page background");
});

test("dark mode: the warning hint uses the harvest token and passes", () => {
  assert.ok(ratio(dark.harvest, dark.card) >= 4.5);
  assert.ok(ratio([0xb4, 0x53, 0x09], dark.card) < 4.5, "the runtime's #b45309 does not");
});

test("light mode keeps passing with the runtime's own colours", () => {
  assert.ok(ratio(sage, light.card) >= 4.5, "links");
  assert.ok(ratio([0xb4, 0x53, 0x09], light.card) >= 4.5, "warning hint");
  assert.ok(ratio(sage, light.card) >= 3, "focus ring");
});

test("the stylesheet applies the dark overrides under #agent-app, in the dark media query only", () => {
  const block = css.slice(css.indexOf("@media (prefers-color-scheme: dark) {\n  #agent-app"));
  assert.match(block, /--ns-focus:\s*var\(--primary\)/);
  assert.match(block, /\.ns-key-help > a, \.ns-key-providers a/);
  assert.match(block, /\.ns-hint\.warn\s*\{\s*color:\s*var\(--harvest\)/);
  assert.match(css, /outline:\s*2px solid var\(--ns-focus\)/);
  assert.match(css, /--ns-focus:\s*var\(--ns-primary\)/);
});
