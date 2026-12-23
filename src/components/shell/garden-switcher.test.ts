import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The menu items render in a Radix portal that jsdom cannot open reliably, so pin the
// source classes: 44 px minimum height and 16 px text on every item (issue #204).
describe("GardenSwitcher menu items", () => {
  const src = readFileSync(new URL("./garden-switcher.tsx", import.meta.url), "utf8");
  const items = [...src.matchAll(/<DropdownMenuItem[\s\S]*?className="([^"]*)"/g)].map((m) => m[1]);
  it("has both item kinds and each is 44 px / 16 px", () => {
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toContain("min-h-11");
      expect(item).toContain("text-base");
    }
  });
});
