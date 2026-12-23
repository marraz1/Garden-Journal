import { readFileSync } from "node:fs";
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
