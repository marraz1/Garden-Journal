import { describe, expect, it } from "vitest";
import { chipKinds, countKinds, toggleHidden, visibleKindSet } from "./filters";
import { mergePlanPrefs, parsePlanPrefs } from "./prefs";

describe("countKinds / chipKinds", () => {
  it("counts per type, leaves the lawn out and orders by catalog", () => {
    const counts = countKinds([
      { kind: "tree" },
      { kind: "bed" },
      { kind: "tree" },
      { kind: "lawn" },
    ]);
    expect(counts).toEqual({ tree: 2, bed: 1 });
    expect(chipKinds(counts)).toEqual(["bed", "tree"]);
  });

  it("is empty for an empty garden", () => {
    expect(chipKinds(countKinds([]))).toEqual([]);
  });
});

describe("visibleKindSet / toggleHidden", () => {
  it("is null (no filtering) while nothing is hidden", () => {
    expect(visibleKindSet([])).toBeNull();
  });

  it("excludes only hidden types and keeps the lawn", () => {
    const v = visibleKindSet(["tree"])!;
    expect(v.has("tree")).toBe(false);
    expect(v.has("bed")).toBe(true);
    expect(v.has("lawn")).toBe(true);
  });

  it("toggles independently", () => {
    expect(toggleHidden(["tree"], "bed")).toEqual(["tree", "bed"]);
    expect(toggleHidden(["tree", "bed"], "tree")).toEqual(["bed"]);
  });
});

describe("hiddenKinds persistence", () => {
  it("round-trips and keeps unknown keys", () => {
    const raw = mergePlanPrefs(JSON.stringify({ other: 1 }), { hiddenKinds: ["tree"] });
    expect(JSON.parse(raw)).toEqual({ other: 1, hiddenKinds: ["tree"] });
    expect(parsePlanPrefs(raw).hiddenKinds).toEqual(["tree"]);
  });

  it("drops unknown kinds, the lawn, non-strings and duplicates", () => {
    const raw = JSON.stringify({ hiddenKinds: ["tree", "tree", "lawn", "nope", 3, null] });
    expect(parsePlanPrefs(raw).hiddenKinds).toEqual(["tree"]);
  });

  it("ignores a non-array value and corrupt JSON", () => {
    expect(parsePlanPrefs(JSON.stringify({ hiddenKinds: "tree" })).hiddenKinds).toBeUndefined();
    expect(parsePlanPrefs("{oops")).toEqual({});
    expect(parsePlanPrefs(null)).toEqual({});
  });
});
