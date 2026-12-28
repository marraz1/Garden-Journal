import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Issue #221: shared primitives must keep the design contract (44 px targets,
// >= 16 px body text). Class-level checks on the source of record, so a
// regression in a primitive fails here before it spreads to every menu.
const read = (file: string) => readFileSync(join(__dirname, file), "utf8");

/** Class strings of every `className={cn("...",` literal in a file. */
function classLiterals(src: string): string[] {
  return [...src.matchAll(/cn\(\s*\n?\s*"([^"]+)"/g)].map((m) => m[1]);
}
function literalFor(src: string, slot: string): string {
  const hit = classLiterals(src).find((c) => c.includes(slot));
  if (!hit) throw new Error(`no class literal containing ${slot}`);
  return hit;
}
const tokens = (c: string) => c.split(/\s+/);

const srcRoot = join(__dirname, "../..");
/** Shared by every source scan: .ts/.tsx under src/, test files excluded. */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(full) && !/\.test\.tsx?$/.test(full) ? [full] : [];
  });
}
const rel = (f: string) => f.slice(srcRoot.length + 1).replaceAll("\\", "/");
const sourceFiles = walk(srcRoot).map(rel);

/** String-literal text found anywhere inside a node (cn(...), ternaries, templates). */
function literalText(node: ts.Node): string {
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))
      out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return out.join(" ");
}

const TOUCH_SIZES = new Set(["touch", "icon-touch"]);

/**
 * Every <Button> whose rendered height can be below 44 px. Inspects JSX
 * attributes via the TypeScript AST (so `>` in expressions and attribute
 * values like data-x="h-11" cannot confuse it): the `size` prop and the
 * unprefixed h-/size-/min-h- classes in `className` are judged separately.
 */
function buttonViolations(source: string): string[] {
  const sf = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const bad: string[] = [];
  const visit = (n: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) &&
      n.tagName.getText(sf) === "Button"
    ) {
      let size: string | null = null; // null = prop absent or not a literal
      let cls: string[] = [];
      for (const a of n.attributes.properties) {
        if (!ts.isJsxAttribute(a)) continue;
        const name = a.name.getText(sf);
        if (name === "size") {
          const init = a.initializer;
          const lit = init && ts.isJsxExpression(init) ? init.expression : init;
          if (lit && ts.isStringLiteralLike(lit)) size = lit.text;
        } else if (name === "className" && a.initializer) {
          cls = tokens(literalText(a.initializer)).filter(Boolean);
        }
      }
      // The ^ anchors reject variant-prefixed tokens: md:h-11 does not set the base height.
      const base = cls;
      let explicit: number | null = null; // last explicit height in rem*4 units
      let minH = false;
      let capped = false;
      for (const raw of base) {
        // `!h-7` / `h-7!` are important modifiers; strip them so they count.
        const t = raw.replace(/^!|!$/g, "");
        const m = /^(?:h|size)-(\d+(?:\.\d+)?)$/.exec(t);
        if (m) explicit = Number(m[1]);
        // Arbitrary values: h-[40px] / h-[2.5rem] (16 px per rem), in 4 px units.
        const arb = /^(?:h|size)-\[(\d+(?:\.\d+)?)(px|rem)\]$/.exec(t);
        if (arb) explicit = (Number(arb[1]) * (arb[2] === "rem" ? 16 : 1)) / 4;
        const mx = /^max-h-(\d+(?:\.\d+)?)$/.exec(t);
        if (mx && Number(mx[1]) < 11) capped = true;
        const mm = /^min-h-(\d+(?:\.\d+)?)$/.exec(t);
        if (mm && Number(mm[1]) >= 11) minH = true;
      }
      const touchSize = size !== null && TOUCH_SIZES.has(size);
      const tooSmall = (explicit !== null && explicit < 11) || capped;
      const ok = !tooSmall && (touchSize || (explicit !== null && explicit >= 11) || minH);
      if (!ok) {
        const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
        bad.push(`line ${line + 1}: ${n.getText(sf).replace(/\s+/g, " ").slice(0, 90)}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return bad;
}

describe("dropdown menu items (#221)", () => {
  const items = classLiterals(read("dropdown-menu.tsx")).filter(
    (c) => c.includes("rounded-md") && c.includes("focus:bg-accent"),
  );
  it("covers item, checkbox, radio and sub-trigger", () => {
    expect(items).toHaveLength(4);
  });
  it("every selectable item is >= 44 px tall with 16 px text", () => {
    for (const c of items) {
      expect(tokens(c)).toContain("min-h-11");
      expect(tokens(c)).toContain("text-base");
      expect(tokens(c)).not.toContain("text-sm");
    }
  });
});

describe("select (#221)", () => {
  const src = read("select.tsx");
  it("trigger is 44 px tall at default size with 16 px text", () => {
    const t = tokens(literalFor(src, "select-none focus-visible"));
    expect(t).toContain("data-[size=default]:h-11");
    expect(t).toContain("text-base");
  });
  it("items are 44 px tall with 16 px text", () => {
    const t = tokens(literalFor(src, "pr-8 pl-1.5"));
    expect(t).toContain("min-h-11");
    expect(t).toContain("text-base");
  });
});

describe("form primitives (#221)", () => {
  it("Label is 16 px", () => {
    expect(tokens(literalFor(read("label.tsx"), "font-medium"))).toContain("text-base");
  });
  it("Input is 44 px tall", () => {
    expect(tokens(literalFor(read("input.tsx"), "rounded-lg border"))).toContain("h-11");
  });
  it("Card body text is 16 px", () => {
    const t = tokens(literalFor(read("card.tsx"), "group/card"));
    expect(t).toContain("text-base");
    expect(t).not.toContain("text-sm");
  });
});

describe("menu call sites do not shrink the primitives (#221)", () => {
  it("garden switcher and profile menu have no text-xs/min-h override", () => {
    const sw = read("../shell/garden-switcher.tsx");
    const pm = read("../shell/profile-menu.tsx");
    expect(pm).not.toMatch(/text-xs/);
    expect(sw).not.toMatch(/text-xs|text-sm/);
  });
  it("Change role trigger inherits the 44 px select height", () => {
    const mp = read("../garden/members-panel.tsx");
    expect(mp).not.toMatch(/SelectTrigger className="[^"]*\bh-\d/);
  });
});

describe("badge (#225)", () => {
  it("is 16 px text and grows with its content", () => {
    // Badge uses cva(), not cn(), so match its base string directly.
    const base = /cva\(\s*"([^"]+)"/.exec(read("badge.tsx"))?.[1] ?? "";
    const t = tokens(base);
    expect(t).toContain("text-base");
    expect(t).toContain("min-h-6");
    expect(t).not.toContain("h-5");
  });
});

describe("no small text outside the allowlist (#225, #245)", () => {
  // Each entry must say why it may keep < 16 px text; the stale-entry test
  // below removes any that no longer match.
  const ALLOWED: Record<string, string> = {
    "components/shell/bottom-nav.tsx": "tab labels; the 44 px tap target is the item, not the text",
    "components/shell/side-nav.tsx": "desktop nav labels at 15.2 px inside 44 px items",
    "components/tasks/task-calendar.tsx": "calendar chrome: weekday header and day numbers",
    "components/progress/lightbox.tsx": "photo counter overlay, decorative position hint",
    "components/progress/photo-uploader.tsx": "tiny status text over upload thumbnails",
    "components/ui/calendar.tsx": "react-day-picker wrapper; no screen imports it (checked below)",
    "components/ui/button.tsx": "xs/sm variants; no call site uses them (checked below)",
    "components/ui/avatar.tsx": "initials inside a circular avatar, not body copy",
  };
  const SMALL = /(?<![\w-])text-(?:xs|sm|\[0\.\d+rem\])(?![\w-])/;
  const files = sourceFiles;

  it("scan covers .ts and .tsx sources", () => {
    expect(files.some((f) => f.endsWith(".ts"))).toBe(true);
    expect(files.some((f) => f.endsWith(".tsx"))).toBe(true);
  });

  it("flags only allowlisted files", () => {
    const offenders = files
      .filter((f) => !(f in ALLOWED))
      .filter((f) => SMALL.test(readFileSync(join(srcRoot, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("allowlist has no stale entries", () => {
    for (const f of Object.keys(ALLOWED)) {
      expect(SMALL.test(readFileSync(join(srcRoot, f), "utf8")), f).toBe(true);
    }
  });

  it("every allowlist entry has a reason", () => {
    for (const [f, why] of Object.entries(ALLOWED)) expect(why.trim().length, f).toBeGreaterThan(0);
  });

  it("ui/calendar.tsx is not imported by any screen", () => {
    const users = files
      .filter((f) => !f.startsWith("components/ui/"))
      .filter((f) => readFileSync(join(srcRoot, f), "utf8").includes("components/ui/calendar"));
    expect(users).toEqual([]);
  });
});

describe("sheet header leaves room for the 44 px close button (#245)", () => {
  const src = read("sheet.tsx");
  it("header reserves right padding and the title wraps long names", () => {
    expect(tokens(literalFor(src, "gap-0.5"))).toContain("pr-14");
    const title = tokens(literalFor(src, "font-heading"));
    expect(title).toContain("break-words");
    expect(title).toContain("min-w-0");
  });
  it("bed sheet title wraps a long unbroken name inside its flex row", () => {
    const bed = read("../garden/bed-sheet.tsx");
    expect(bed).toMatch(
      /<span className="[^"]*\bmin-w-0\b[^"]*\bbreak-words\b[^"]*">\{bed\.name\}<\/span>/,
    );
  });
});

describe("shadcn Button sizes at call sites (#245)", () => {
  // Default/xs/sm/lg/icon* variants are 24-36 px tall. Call sites must use
  // size="touch" / "icon-touch" (or an unprefixed h-11 / size-11 / min-h-11),
  // and no unprefixed h-N / size-N below 11 may override it.
  it("no <Button> in src is smaller than 44 px", () => {
    const offenders = sourceFiles
      .filter((f) => f.endsWith(".tsx") && !/^components\/ui\/(button|calendar)\.tsx$/.test(f))
      .flatMap((f) =>
        buttonViolations(readFileSync(join(srcRoot, f), "utf8")).map((v) => `${f} ${v}`),
      );
    expect(offenders).toEqual([]);
  });

  const flagged = (jsx: string) => buttonViolations(`const a = (${jsx});`).length;
  it("flags a small className override on a touch button", () => {
    expect(flagged('<Button size="touch" className="h-7">x</Button>')).toBe(1);
    expect(flagged('<Button size="icon-touch" className="size-8" />')).toBe(1);
  });
  it("does not treat responsive prefixes as the base height", () => {
    expect(flagged('<Button className="md:h-11">x</Button>')).toBe(1);
  });
  it("ignores h-11 outside className", () => {
    expect(flagged('<Button size="sm" data-x="h-11">x</Button>')).toBe(1);
  });
  it("is not confused by > inside attribute expressions", () => {
    expect(flagged('<Button disabled={n > 0} size="touch">x</Button>')).toBe(0);
    expect(flagged('<Button size="touch" className={n > 1 ? "a" : "b"}>x</Button>')).toBe(0);
  });
  it("flags arbitrary, important and max-h small heights", () => {
    expect(flagged('<Button size="touch" className="h-[40px]">x</Button>')).toBe(1);
    expect(flagged('<Button size="touch" className="h-[2.5rem]">x</Button>')).toBe(1);
    expect(flagged('<Button size="touch" className="h-7!">x</Button>')).toBe(1);
    expect(flagged('<Button size="touch" className="!h-7">x</Button>')).toBe(1);
    expect(flagged('<Button size="touch" className="max-h-10">x</Button>')).toBe(1);
    expect(flagged('<Button className="h-[44px]">x</Button>')).toBe(0);
    expect(flagged('<Button className="h-[2.75rem]!">x</Button>')).toBe(0);
  });
  it("accepts the sanctioned patterns", () => {
    expect(flagged('<Button size="touch">x</Button>')).toBe(0);
    expect(flagged('<Button size="icon-touch" />')).toBe(0);
    expect(flagged('<Button className="h-11 text-base">x</Button>')).toBe(0);
    expect(flagged('<Button size="icon" className="size-11">x</Button>')).toBe(0);
    expect(flagged('<Button size="sm" className="min-h-11">x</Button>')).toBe(0);
    expect(flagged('<Button size="touch" className="md:h-7">x</Button>')).toBe(0);
  });
  it("flags missing or non-literal size without a 44 px class", () => {
    expect(flagged("<Button>x</Button>")).toBe(1);
    expect(flagged("<Button size={s}>x</Button>")).toBe(1);
  });
});

describe("#225 QA follow-ups", () => {
  const app = (f: string) => readFileSync(join(__dirname, "../..", f), "utf8");
  it("standalone auth links are 44 px tall", () => {
    for (const f of [
      "app/[locale]/forgot-password/page.tsx",
      "app/[locale]/reset-password/[token]/page.tsx",
      "app/[locale]/sign-in/page.tsx",
      "app/[locale]/sign-up/page.tsx",
    ]) {
      expect(app(f), f).toContain("min-h-11");
    }
  });
  it("task checkbox overlay is at least 44 px", () => {
    expect(app("components/tasks/task-checkbox.tsx")).toContain("before:-inset-3.5");
  });
  it("bed tile button covers the whole tile", () => {
    expect(app("components/garden/bed-grid.tsx")).toContain("absolute -inset-0.5");
  });
  it("profile menu groups are labelled for screen readers", () => {
    const pm = app("components/shell/profile-menu.tsx");
    expect(pm).toContain('role="group"');
    expect(pm).toContain('aria-label={t("theme")}');
    expect(pm).toContain('aria-label={t("language")}');
  });
});
