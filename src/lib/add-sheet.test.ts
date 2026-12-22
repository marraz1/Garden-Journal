import { describe, expect, it } from "vitest";
import { MORE_OBJECT_KINDS, PRIMARY_OBJECT_KINDS } from "@/lib/garden-objects";
import { addSheetTypes, isPlanPath, resolveAddSheetMode } from "./add-sheet";

describe("resolveAddSheetMode", () => {
  const base = { hasMap: true, pathname: "/" };

  it("hides the add action from viewers and when no garden is active", () => {
    expect(resolveAddSheetMode({ ...base, role: "viewer" })).toBe("hidden");
    expect(resolveAddSheetMode({ ...base, role: null })).toBe("hidden");
  });

  it("editors and owners get the mark sheet on the plan and add sheet elsewhere", () => {
    for (const role of ["editor", "owner"] as const) {
      expect(resolveAddSheetMode({ role, hasMap: true, pathname: "/plan" })).toBe("mark");
      for (const pathname of ["/", "/tasks", "/progress", "/settings"]) {
        expect(resolveAddSheetMode({ role, hasMap: true, pathname })).toBe("add");
      }
    }
  });

  it("keeps the legacy menu for V1 gardens everywhere, including the plan", () => {
    expect(resolveAddSheetMode({ role: "owner", hasMap: false, pathname: "/plan" })).toBe("legacy");
    expect(resolveAddSheetMode({ role: "owner", hasMap: false, pathname: "/" })).toBe("legacy");
  });

  it("recognises plan paths without matching lookalikes", () => {
    expect(isPlanPath("/plan")).toBe(true);
    expect(isPlanPath("/plan/x")).toBe(true);
    expect(isPlanPath("/planner")).toBe(false);
  });
});

describe("addSheetTypes", () => {
  it("is generated from the catalog: 6 primary, 5 more, no lawn", () => {
    const { primary, more } = addSheetTypes();
    expect(primary).toEqual(PRIMARY_OBJECT_KINDS);
    expect(more).toEqual(MORE_OBJECT_KINDS);
    expect(primary).toHaveLength(6);
    expect(more).toHaveLength(5);
    expect([...primary, ...more]).not.toContain("lawn");
  });
});
