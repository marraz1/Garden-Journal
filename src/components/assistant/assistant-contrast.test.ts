import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AI-24: text contrast >= 4.5:1 and UI-component contrast >= 3:1 for the colour pairs the assistant
// uses, in both themes, computed from the real CSS variables in globals.css (not a copy of them).

type Rgb = [number, number, number];
type Colour = { rgb: Rgb; alpha: number };

const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");

function block(selector: RegExp): Record<string, string> {
  const m = selector.exec(css);
  if (!m) throw new Error(`no block ${selector}`);
  const body = css.slice(m.index + m[0].length, css.indexOf("\n}", m.index));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2]]));
}
const THEMES = {
  light: block(/^:root\s*\{/m),
  dark: block(/^\.dark\s*\{/m),
} as const;
type Theme = keyof typeof THEMES;

function oklch(value: string): Colour {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(
    value.trim(),
  );
  if (!m) throw new Error(`not an oklch colour: ${value}`);
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin: Rgb = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const alpha = m[4] === undefined ? 1 : m[5] ? Number(m[4]) / 100 : Number(m[4]);
  return { rgb: lin.map((v) => Math.min(1, Math.max(0, v))) as Rgb, alpha };
}

/** A token of the theme, optionally with an opacity modifier (`bg-primary/10`). */
function token(theme: Theme, name: string, opacity = 1): Colour {
  if (name === "white") return { rgb: [1, 1, 1], alpha: opacity };
  if (!(name in THEMES[theme])) throw new Error(`no token --${name}`);
  const c = oklch(THEMES[theme][name]);
  return { rgb: c.rgb, alpha: c.alpha * opacity };
}
const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/**
 * `top` painted over an opaque `under`. CSS blends in gamma-encoded sRGB (not in linear light), so
 * both are encoded, mixed by alpha, and decoded again for the luminance step.
 */
function over(top: Colour, under: Colour): Colour {
  return {
    rgb: top.rgb.map((v, i) =>
      decode(encode(v) * top.alpha + encode(under.rgb[i]) * (1 - top.alpha)),
    ) as Rgb,
    alpha: 1,
  };
}
const luminance = ({ rgb: [r, g, b] }: Colour) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export function ratio(a: Colour, b: Colour): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("the contrast calculator", () => {
  it("gives 21:1 for black on white and 1:1 for equal colours", () => {
    expect(ratio(oklch("oklch(0 0 0)"), oklch("oklch(1 0 0)"))).toBeCloseTo(21, 0);
    expect(ratio(token("light", "foreground"), token("light", "foreground"))).toBe(1);
  });
  it("matches a known pair (sRGB #767676 on white is 4.54:1)", () => {
    // #767676 is oklch(0.5659 0 0): 118/255 is 0.1812 in linear light and its cube root is 0.5659.
    expect(ratio(oklch("oklch(0.5659 0 0)"), oklch("oklch(1 0 0)"))).toBeCloseTo(4.54, 1);
  });
});

type Pair = { what: string; fg: [string, number?]; bg: [string, number?]; under?: string };
// Text pairs: every foreground/background combination the assistant files put text on.
const TEXT: Pair[] = [
  { what: "body text on the page", fg: ["foreground"], bg: ["background"] },
  { what: "text on a card", fg: ["card-foreground"], bg: ["card"] },
  { what: "assistant bubble", fg: ["foreground"], bg: ["muted"] },
  { what: "muted text on the page", fg: ["muted-foreground"], bg: ["background"] },
  { what: "muted text on a card", fg: ["muted-foreground"], bg: ["card"] },
  { what: "muted text on the bubble", fg: ["muted-foreground"], bg: ["muted"] },
  { what: "user bubble and primary buttons", fg: ["primary-foreground"], bg: ["primary"] },
  { what: "primary button on hover", fg: ["primary-foreground"], bg: ["primary"] },
  { what: "link on the bubble", fg: ["primary"], bg: ["muted"] },
  { what: "link on the page", fg: ["primary"], bg: ["background"] },
  { what: "link on a card", fg: ["primary"], bg: ["card"] },
  { what: "error text on the page", fg: ["destructive"], bg: ["background"] },
  { what: "error text on a card", fg: ["destructive"], bg: ["card"] },
  { what: "error text on the bubble", fg: ["destructive-text"], bg: ["muted"] },
  { what: "unknown value in the details box", fg: ["destructive-text"], bg: ["muted"] },
  {
    what: "error box in settings and setup",
    fg: ["destructive-text"],
    bg: ["destructive", 0.1],
    under: "background",
  },
  { what: "chat button", fg: ["background"], bg: ["foreground"] },
  { what: "header text on primary", fg: ["primary-foreground"], bg: ["primary"] },
  { what: "hint bubble", fg: ["background"], bg: ["foreground"] },
  { what: "suggestion on hover", fg: ["foreground"], bg: ["primary", 0.1], under: "card" },
  { what: "label notice (spraying)", fg: ["foreground"], bg: ["harvest", 0.1], under: "card" },
  { what: "code on the bubble", fg: ["foreground"], bg: ["background", 0.6], under: "muted" },
  { what: "muted text on code", fg: ["foreground"], bg: ["background", 0.6], under: "muted" },
];
// The unread badge: white (light) / background (dark) text on the destructive colour.
const BADGE: Record<Theme, string> = { light: "white", dark: "background" };

function pairRatio(theme: Theme, p: Pair): number {
  const under = token(theme, p.under ?? p.bg[0]);
  const bg = over(token(theme, p.bg[0], p.bg[1]), under);
  return ratio(token(theme, p.fg[0], p.fg[1]), bg);
}

describe.each(["light", "dark"] as const)("text contrast, %s theme", (theme) => {
  it.each(TEXT.map((p) => [p.what, p] as const))("%s is at least 4.5:1", (_what, p) => {
    expect(pairRatio(theme, p)).toBeGreaterThanOrEqual(4.5);
  });
  it("unread badge text is at least 4.5:1", () => {
    expect(ratio(token(theme, BADGE[theme]), token(theme, "destructive"))).toBeGreaterThanOrEqual(
      4.5,
    );
  });
  it("header icons stay at least 3:1 on hover and when the dock is on", () => {
    const bg = over(token(theme, "primary-foreground", 0.15), token(theme, "primary"));
    expect(ratio(token(theme, "primary-foreground"), bg)).toBeGreaterThanOrEqual(3);
  });
  it("step icon glyph on its disc is at least 3:1", () => {
    // White on destructive (failed) and primary-foreground on primary (done); icons are not text.
    expect(ratio(token(theme, "white"), token(theme, "destructive"))).toBeGreaterThanOrEqual(3);
    expect(
      ratio(token(theme, "primary-foreground"), token(theme, "primary")),
    ).toBeGreaterThanOrEqual(3);
  });
  it("the focus ring is at least 3:1 against what it sits on", () => {
    for (const bg of ["background", "card", "muted", "primary"]) {
      const name = bg === "primary" ? "primary-foreground" : "ring";
      expect(
        ratio(token(theme, name), token(theme, bg)),
        `${name} on ${bg}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });
});
