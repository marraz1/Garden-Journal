import { describe, expect, it } from "vitest";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { MAX_BATCH_OBJECTS, newObjectsSchema } from "@/lib/object-input";
import { validateObjectInput } from "@/lib/garden-objects";
import {
  QUICK_MARK_KINDS,
  batches,
  draftsOf,
  freeSpotNear,
  isDuplicateTap,
  isQuickMarkKind,
  marksAsObjects,
  newMark,
  toCreateInput,
} from "./quick-mark";

describe("QUICK_MARK_KINDS", () => {
  it("is the point types, in bar order", () => {
    expect(QUICK_MARK_KINDS).toEqual(["tree", "bush", "plant", "other"]);
  });

  it("only offers kinds the server accepts as a one-tap point", () => {
    for (const kind of QUICK_MARK_KINDS) {
      const m = newMark(kind, 1, 2, "k")!;
      expect(validateObjectInput(kind, toCreateInput(m).geometry).success).toBe(true);
    }
  });

  it("rejects area, line and derived kinds", () => {
    for (const kind of ["bed", "path", "lawn", "building"])
      expect(isQuickMarkKind(kind)).toBe(false);
    expect(isQuickMarkKind("nope")).toBe(false);
  });
});

describe("newMark", () => {
  it("uses the catalog default radius and rounds to centimetres", () => {
    const m = newMark("tree", 1.23456, -7.891, "a")!;
    expect(m).toMatchObject({ x: 1.23, y: -7.89, status: "draft", key: "a" });
    expect(m.r).toBe(OBJECT_CATALOG.tree.defaultRadius);
    expect(newMark("plant", 0, 0, "b")!.r).toBe(OBJECT_CATALOG.plant.defaultRadius);
  });

  it("refuses unstorable positions and non-point kinds", () => {
    expect(newMark("tree", NaN, 0, "a")).toBeNull();
    expect(newMark("tree", 0, Infinity, "a")).toBeNull();
    expect(newMark("tree", 10_001, 0, "a")).toBeNull();
    expect(newMark("bed", 0, 0, "a")).toBeNull();
  });
});

describe("toCreateInput", () => {
  it("carries no name, species or attributes: those come later", () => {
    const input = toCreateInput(newMark("bush", 3, 4, "a")!);
    expect(input).toEqual({ kind: "bush", geometry: { type: "point", x: 3, y: 4, r: 0.75 } });
    expect(newObjectsSchema.safeParse([input]).success).toBe(true);
  });
});

describe("isDuplicateTap", () => {
  const a = { x: 0, y: 0, at: 1000 };
  it("flags the second click of a double tap", () => {
    expect(isDuplicateTap(a, { x: 0.1, y: 0, at: 1200 })).toBe(true);
  });
  it("lets a later or a distant tap through", () => {
    expect(isDuplicateTap(a, { x: 0.1, y: 0, at: 1500 })).toBe(false);
    expect(isDuplicateTap(a, { x: 2, y: 0, at: 1100 })).toBe(false);
    expect(isDuplicateTap(null, a)).toBe(false);
  });
});

describe("freeSpotNear", () => {
  it("keeps the centre when it is free and steps east when taken", () => {
    expect(freeSpotNear([], 5, 5, 2)).toEqual([5, 5]);
    expect(freeSpotNear([{ x: 5, y: 5 }], 5, 5, 2)).toEqual([7, 5]);
    expect(
      freeSpotNear(
        [
          { x: 5, y: 5 },
          { x: 7, y: 5 },
        ],
        5,
        5,
        2,
      ),
    ).toEqual([9, 5]);
  });
});

describe("batches and drafts", () => {
  it("splits into server-sized batches", () => {
    const items = Array.from({ length: MAX_BATCH_OBJECTS * 2 + 1 }, (_, i) => i);
    expect(batches(items).map((b) => b.length)).toEqual([MAX_BATCH_OBJECTS, MAX_BATCH_OBJECTS, 1]);
    expect(batches([])).toEqual([]);
  });

  it("selects only drafts", () => {
    const d = newMark("tree", 0, 0, "d")!;
    expect(
      draftsOf([d, { ...d, key: "s", status: "saved" }, { ...d, key: "x", status: "saving" }]),
    ).toEqual([d]);
  });
});

describe("marksAsObjects", () => {
  it("draws marks as point objects and drops the ones the server now returns", () => {
    const a = newMark("tree", 1, 1, "qm-1")!;
    const b = { ...newMark("bush", 2, 2, "qm-2")!, status: "saved" as const, id: "srv-2" };
    const shown = marksAsObjects([a, b], new Set());
    expect(shown.map((o) => o.id)).toEqual(["qm-1", "srv-2"]);
    expect(shown[0]).toMatchObject({ kind: "tree", geometry: { type: "point", x: 1, y: 1, r: 2 } });
    expect(marksAsObjects([a, b], new Set(["srv-2"])).map((o) => o.id)).toEqual(["qm-1"]);
  });
});
