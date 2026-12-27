import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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

describe("no small text outside the allowlist (#225)", () => {
  // Files that intentionally keep < 16 px text: navigation labels, calendar
  // chrome, lightbox counter, photo-upload overlays, and shadcn primitives
  // whose small variants no screen uses for body copy.
  const ALLOWED = new Set([
    "components/shell/bottom-nav.tsx",
    "components/shell/side-nav.tsx",
    "components/tasks/task-calendar.tsx",
    "components/progress/lightbox.tsx",
    "components/progress/photo-uploader.tsx",
    "components/ui/calendar.tsx",
    "components/ui/button.tsx",
    "components/ui/avatar.tsx",
  ]);
  const SMALL = /(?<![\w-])text-(?:xs|sm|\[0\.\d+rem\])(?![\w-])/;
  const srcRoot = join(__dirname, "../..");

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return walk(full);
      return full.endsWith(".tsx") ? [full] : [];
    });
  }

  it("flags only allowlisted files", () => {
    const offenders = walk(srcRoot)
      .map((f) => f.slice(srcRoot.length + 1).replaceAll("\\", "/"))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => SMALL.test(readFileSync(join(srcRoot, rel), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("allowlist has no stale entries", () => {
    for (const rel of ALLOWED) {
      expect(SMALL.test(readFileSync(join(srcRoot, rel), "utf8")), rel).toBe(true);
    }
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
