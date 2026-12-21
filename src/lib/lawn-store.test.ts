import { describe, expect, it } from "vitest";
import { computeLawn } from "@/lib/lawn";
import { lawnSyncNeeded, lawnToGeometry, type ObjectShape } from "@/lib/lawn-store";
import { geometrySchema, type Geometry } from "@/lib/validation";
import { validateObjectInput } from "@/lib/garden-objects";

const rect = (x: number, y: number, w = 2, h = 1): Geometry => ({
  type: "rect",
  x,
  y,
  w,
  h,
  rot: 0,
});
const poly: Geometry = {
  type: "polygon",
  points: [
    [0, 0],
    [3, 0],
    [3, 3],
  ],
};
const point = (x: number, y: number): Geometry => ({ type: "point", x, y });
const line: Geometry = {
  type: "line",
  points: [
    [0, 0],
    [5, 0],
  ],
};
const s = (kind: ObjectShape["kind"], geometry: Geometry): ObjectShape => ({ kind, geometry });

describe("lawnSyncNeeded", () => {
  it("create / delete of an area object recomputes", () => {
    expect(lawnSyncNeeded(null, s("bed", rect(1, 1)))).toBe(true);
    expect(lawnSyncNeeded(s("building", poly), null)).toBe(true);
    expect(lawnSyncNeeded(null, s("other", poly))).toBe(true);
  });

  it("move or resize of an area object recomputes", () => {
    expect(lawnSyncNeeded(s("bed", rect(1, 1)), s("bed", rect(2, 1)))).toBe(true);
    expect(lawnSyncNeeded(s("bed", rect(1, 1)), s("bed", rect(1, 1, 3, 1)))).toBe(true);
  });

  it("key order (as jsonb returns it) is not a change", () => {
    const reordered = { rot: 0, h: 1, w: 2, y: 1, x: 1, type: "rect" } as Geometry;
    expect(lawnSyncNeeded(s("bed", reordered), s("bed", rect(1, 1)))).toBe(false);
  });

  it("an unchanged area object (e.g. a rename) does not", () => {
    expect(lawnSyncNeeded(s("bed", rect(1, 1)), s("bed", rect(1, 1)))).toBe(false);
  });

  it("point and line objects never recompute, including a point move", () => {
    expect(lawnSyncNeeded(null, s("tree", point(1, 1)))).toBe(false);
    expect(lawnSyncNeeded(s("tree", point(1, 1)), s("tree", point(9, 9)))).toBe(false);
    expect(lawnSyncNeeded(s("tree", point(1, 1)), null)).toBe(false);
    expect(lawnSyncNeeded(s("path", line), null)).toBe(false);
    expect(lawnSyncNeeded(s("other", point(1, 1)), s("other", point(2, 2)))).toBe(false);
  });

  it("a kind or geometry-type change across the area line recomputes", () => {
    expect(lawnSyncNeeded(s("other", point(1, 1)), s("other", poly))).toBe(true);
    expect(lawnSyncNeeded(s("other", poly), s("other", point(1, 1)))).toBe(true);
    expect(lawnSyncNeeded(s("bed", rect(1, 1)), s("patch", poly))).toBe(true);
  });

  it("a kind change between area kinds with the same geometry does not", () => {
    // Both cut the lawn identically.
    expect(lawnSyncNeeded(s("building", poly), s("water", poly))).toBe(false);
  });

  it("the lawn itself never triggers a recompute", () => {
    const lawn = s("lawn", {
      type: "multipolygon",
      polygons: [
        {
          outer: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
          holes: [],
        },
      ],
    });
    expect(lawnSyncNeeded(null, lawn)).toBe(false);
    expect(lawnSyncNeeded(lawn, null)).toBe(false);
  });
});

describe("lawnToGeometry", () => {
  const boundary: [number, number][] = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ];

  it("returns null for an empty lawn", () => {
    expect(lawnToGeometry({ polygons: [] })).toBeNull();
    expect(
      lawnToGeometry(
        computeLawn(boundary, [{ kind: "greenhouse", geometry: rect(10, 5, 40, 40) }]),
      ),
    ).toBeNull();
  });

  it("keeps holes and produces a geometry the system schema accepts", () => {
    const g = lawnToGeometry(computeLawn(boundary, [{ kind: "bed", geometry: rect(10, 5, 2, 2) }]));
    expect(g?.type).toBe("multipolygon");
    expect(geometrySchema.safeParse(g).success).toBe(true);
    expect(validateObjectInput("lawn", g, {}, "system").success).toBe(true);
    if (g?.type !== "multipolygon") throw new Error("unreachable");
    expect(g.polygons).toHaveLength(1);
    expect(g.polygons[0].holes).toHaveLength(1);
  });

  it("keeps separate pieces as separate polygons", () => {
    // A full-height strip splits the lawn in two.
    const g = lawnToGeometry(
      computeLawn(boundary, [{ kind: "greenhouse", geometry: rect(10, 5, 2, 20) }]),
    );
    if (g?.type !== "multipolygon") throw new Error("expected multipolygon");
    expect(g.polygons).toHaveLength(2);
    expect(validateObjectInput("lawn", g, {}, "system").success).toBe(true);
  });
});
