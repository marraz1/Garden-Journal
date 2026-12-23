import { describe, expect, it } from "vitest";
import {
  buildPatch,
  diameterFromRadius,
  isEmptyPatch,
  kindOptions,
  parseDiameter,
  parsePlantedYear,
  plantedYearMax,
  radiusFromDiameter,
  type EditInitial,
  type EditValues,
} from "@/lib/object-edit";

describe("plantedYear", () => {
  it("max is the app-zone year", () => expect(plantedYearMax("2026-12-31")).toBe(2026));
  it("blank is null", () =>
    expect(parsePlantedYear("  ", 2026)).toEqual({ ok: true, value: null }));
  it("accepts bounds", () => {
    expect(parsePlantedYear("1900", 2026)).toEqual({ ok: true, value: 1900 });
    expect(parsePlantedYear("2026", 2026)).toEqual({ ok: true, value: 2026 });
  });
  it("rejects out of range", () => {
    expect(parsePlantedYear("1899", 2026)).toEqual({ ok: false, error: "outOfRange" });
    expect(parsePlantedYear("2027", 2026)).toEqual({ ok: false, error: "outOfRange" });
  });
  it("rejects non-integers", () => {
    for (const s of ["20.5", "-5", "1e3", "abc", "2012a", "123456"]) {
      expect(parsePlantedYear(s, 2026).ok).toBe(false);
    }
  });
});

describe("diameter", () => {
  it("accepts comma and dot", () => {
    expect(parseDiameter("2,5")).toEqual({ ok: true, value: 2.5 });
    expect(parseDiameter("2.5")).toEqual({ ok: true, value: 2.5 });
  });
  it("blank is null", () => expect(parseDiameter("")).toEqual({ ok: true, value: null }));
  it("bounds", () => {
    expect(parseDiameter("0.1").ok).toBe(true);
    expect(parseDiameter("50").ok).toBe(true);
    expect(parseDiameter("0.05")).toEqual({ ok: false, error: "outOfRange" });
    expect(parseDiameter("50.01")).toEqual({ ok: false, error: "outOfRange" });
  });
  it("rejects garbage", () => {
    for (const s of ["-1", "1e2", "NaN", "Infinity", "1,2,3", "x"]) {
      expect(parseDiameter(s).ok).toBe(false);
    }
  });
  it("radius round trip", () => {
    expect(radiusFromDiameter(5)).toBe(2.5);
    expect(diameterFromRadius(2.5)).toBe("5");
    expect(diameterFromRadius(undefined)).toBe("");
  });
});

describe("kindOptions", () => {
  const status = (cur: Parameters<typeof kindOptions>[0], g: Parameters<typeof kindOptions>[1]) =>
    Object.fromEntries(kindOptions(cur, g).map((o) => [o.kind, o.status]));
  it("tree (point): other point kinds ok, areas need an area, bed locked, lawn absent", () => {
    const s = status("tree", "point");
    expect(s.tree).toBe("current");
    expect(s.bush).toBe("ok");
    expect(s.plant).toBe("ok");
    expect(s.other).toBe("ok");
    expect(s.building).toBe("needsArea");
    expect(s.patch).toBe("needsArea");
    expect(s.greenhouse).toBe("needsArea");
    expect(s.path).toBe("needsLine");
    expect(s.bed).toBe("locked");
    expect(s.lawn).toBeUndefined();
  });
  it("polygon cannot become a bed (locked) or a tree", () => {
    const s = status("patch", "polygon");
    expect(s.building).toBe("ok");
    expect(s.tree).toBe("needsPoint");
    expect(s.bed).toBe("locked");
  });
  it("a bed can change to nothing", () => {
    const others = kindOptions("bed", "rect").filter((o) => o.kind !== "bed");
    expect(others.every((o) => o.status === "locked")).toBe(true);
  });
});

describe("buildPatch", () => {
  const initial: EditInitial = {
    kind: "tree",
    name: "Old",
    catalogId: "c1",
    variety: "A",
    plantedYear: 2012,
    diameterM: 5,
  };
  const same: EditValues = {
    kind: "tree",
    name: "Old",
    catalogId: "c1",
    variety: "A",
    plantedYear: 2012,
    diameterM: 5,
  };
  it("is empty when nothing changed", () =>
    expect(isEmptyPatch(buildPatch(initial, same))).toBe(true));
  it("sends only changed fields", () => {
    expect(buildPatch(initial, { ...same, name: " New " })).toEqual({ name: "New" });
    expect(buildPatch(initial, { ...same, name: "" })).toEqual({ name: null });
    expect(buildPatch(initial, { ...same, diameterM: 6 })).toEqual({ diameterM: 6 });
    expect(buildPatch(initial, { ...same, catalogId: null })).toEqual({ catalogId: null });
  });
  it("attributes carry only the changed keys (the server merges the rest)", () => {
    expect(buildPatch(initial, { ...same, variety: "B" })).toEqual({
      attributes: { variety: "B" },
    });
    expect(buildPatch(initial, { ...same, plantedYear: 2015 })).toEqual({
      attributes: { plantedYear: 2015 },
    });
    expect(buildPatch(initial, { ...same, variety: "B", plantedYear: 2015 })).toEqual({
      attributes: { variety: "B", plantedYear: 2015 },
    });
  });
  it("clearing a field sends null so the merge removes it", () => {
    expect(buildPatch(initial, { ...same, variety: "  ", plantedYear: null })).toEqual({
      attributes: { variety: null, plantedYear: null },
    });
  });
  it("kind change to a non-planted kind sends no attributes or species (the server drops them)", () => {
    expect(buildPatch(initial, { ...same, kind: "other" })).toEqual({ kind: "other" });
    // other is not a catalog kind either
    expect(buildPatch(initial, { ...same, kind: "bush" })).toEqual({ kind: "bush" });
  });
});
