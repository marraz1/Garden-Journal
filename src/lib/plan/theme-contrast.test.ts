import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// WCAG AA for the tokens the plan's floating UI and sheets use, in both themes
// (V2-22: dark theme). Object colours vs background are covered in garden-objects.test.ts.
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  return css.slice(start, css.indexOf("\n}", start));
}

type Oklch = [number, number, number];

function token(blockText: string, name: string): Oklch {
  const m = blockText.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`));
  if (!m) throw new Error(`--${name} missing or not an opaque oklch()`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function luminance([L, C, h]: Oklch): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
  const [r, g, bl] = lin;
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(a: Oklch, b: Oklch): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const PAIRS: [fg: string, bg: string][] = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["primary-foreground", "primary"],
  ["destructive", "card"],
  ["harvest-foreground", "harvest"],
];

describe.each([
  ["light", block(":root")],
  ["dark", block(".dark")],
])("%s theme text contrast (WCAG AA 4.5:1)", (_theme, blk) => {
  it.each(PAIRS)("%s on %s", (fg, bg) => {
    expect(contrast(token(blk, fg), token(blk, bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark overrides every object token", () => {
  it("has a --object-* value per light token", () => {
    const names = [...block(":root").matchAll(/--(object-[a-z]+):/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(block(".dark")).toContain(`--${n}:`);
  });
});
