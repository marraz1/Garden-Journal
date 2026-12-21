import polygonClipping from "polygon-clipping";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeLawn, rectToRing, ringArea, type LawnObject } from "@/lib/lawn";
import { ringAreaM2, toLngLat, type GeoOrigin, type LocalPoint } from "@/lib/geo";
import type { Geometry } from "@/lib/validation";

// 20 x 10 m boundary = 200 m².
const boundary: LocalPoint[] = [
  [0, 0],
  [20, 0],
  [20, 10],
  [0, 10],
];

const rect = (x: number, y: number, w: number, h: number, rot = 0): Geometry => ({
  type: "rect",
  x,
  y,
  w,
  h,
  rot,
});
const poly = (...points: [number, number][]): Geometry => ({ type: "polygon", points });
const obj = (kind: LawnObject["kind"], geometry: Geometry): LawnObject => ({ kind, geometry });

describe("computeLawn", () => {
  it("returns the whole boundary when there are no objects (AC-1, AC-6)", () => {
    const r = computeLawn(boundary, []);
    expect(r.areaM2).toBeCloseTo(200, 9);
    expect(r.polygons).toHaveLength(1);
    expect(r.invalidBoundary).toBe(false);
  });

  it("accepts a closed ring and either winding", () => {
    const closed = [...boundary, boundary[0]];
    expect(computeLawn(closed, []).areaM2).toBeCloseTo(200, 9);
    expect(computeLawn([...boundary].reverse(), []).areaM2).toBeCloseTo(200, 9);
  });

  it.each([
    ["bed", rect(10, 5, 4, 2)],
    ["greenhouse", rect(10, 5, 4, 2)],
    ["patch", poly([8, 4], [12, 4], [12, 6], [8, 6])],
    ["building", poly([8, 4], [12, 4], [12, 6], [8, 6])],
    ["water", poly([8, 4], [12, 4], [12, 6], [8, 6])],
    ["other", poly([8, 4], [12, 4], [12, 6], [8, 6])],
  ] as const)("%s subtracts its 8 m² and leaves a hole (AC-1)", (kind, g) => {
    const r = computeLawn(boundary, [obj(kind, g)]);
    expect(r.areaM2).toBeCloseTo(192, 9);
    expect(r.polygons).toHaveLength(1);
    expect(r.polygons[0]).toHaveLength(2); // outer + one hole
  });

  it("ignores point and line objects (AC-2)", () => {
    const r = computeLawn(boundary, [
      obj("tree", { type: "point", x: 10, y: 5, r: 3 }),
      obj("bush", { type: "point", x: 5, y: 5 }),
      obj("plant", { type: "point", x: 6, y: 5 }),
      obj("other", { type: "point", x: 7, y: 5, r: 1 }),
      obj("path", {
        type: "line",
        points: [
          [0, 5],
          [20, 5],
        ],
        width: 2,
      }),
      obj("hedge", {
        type: "line",
        points: [
          [0, 2],
          [20, 2],
        ],
      }),
    ]);
    expect(r.areaM2).toBeCloseTo(200, 9);
    expect(r.polygons[0]).toHaveLength(1);
    expect(r.skipped).toEqual([]);
  });

  it("ignores the derived lawn kind", () => {
    const r = computeLawn(boundary, [obj("lawn", poly([0, 0], [20, 0], [20, 10], [0, 10]))]);
    expect(r.areaM2).toBeCloseTo(200, 9);
    expect(r.skipped).toEqual([]);
  });

  it("subtracts overlapping objects once, not twice (AC-3)", () => {
    // Two 4x4 squares overlapping in a 2x4 strip: union = 16 + 16 - 8 = 24.
    const r = computeLawn(boundary, [obj("bed", rect(6, 5, 4, 4)), obj("bed", rect(8, 5, 4, 4))]);
    expect(r.areaM2).toBeCloseTo(200 - 24, 9);
  });

  it("an identical duplicate object subtracts once", () => {
    const r = computeLawn(boundary, [obj("bed", rect(10, 5, 4, 2)), obj("bed", rect(10, 5, 4, 2))]);
    expect(r.areaM2).toBeCloseTo(192, 9);
  });

  it("only subtracts the part inside the boundary (AC-4)", () => {
    // 4x4 square centred on the right edge: only the 2x4 inside counts.
    const r = computeLawn(boundary, [obj("building", poly([18, 3], [22, 3], [22, 7], [18, 7]))]);
    expect(r.areaM2).toBeCloseTo(200 - 8, 9);
    expect(r.polygons[0]).toHaveLength(1); // notch, not a hole
  });

  it("an object entirely outside changes nothing (AC-4)", () => {
    const r = computeLawn(boundary, [obj("bed", rect(100, 100, 5, 5))]);
    expect(r.areaM2).toBeCloseTo(200, 9);
  });

  it("object touching the boundary edge from inside makes a notch", () => {
    const r = computeLawn(boundary, [obj("bed", rect(2, 1, 4, 2))]); // x 0..4, y 0..2
    expect(r.areaM2).toBeCloseTo(192, 9);
    expect(r.polygons[0]).toHaveLength(1);
  });

  it("object strictly inside produces a hole: area = boundary - object (AC-1)", () => {
    const r = computeLawn(boundary, [obj("water", poly([5, 3], [9, 3], [9, 7], [5, 7]))]);
    expect(r.polygons[0]).toHaveLength(2);
    expect(ringArea(r.polygons[0][0])).toBeCloseTo(200, 9);
    expect(ringArea(r.polygons[0][1])).toBeCloseTo(16, 9);
    expect(r.areaM2).toBeCloseTo(184, 9);
  });

  it("splits into several parts when an object cuts across (multipolygon)", () => {
    const r = computeLawn(boundary, [obj("patch", poly([9, -1], [11, -1], [11, 11], [9, 11]))]);
    expect(r.polygons).toHaveLength(2);
    expect(r.areaM2).toBeCloseTo(200 - 20, 9);
  });

  it("rotated rect: area preserved and corners follow CCW rotation about the centre", () => {
    const r = computeLawn(boundary, [obj("bed", rect(10, 5, 4, 2, 45))]);
    // Corner snapping to 1e-9 m perturbs non-axis-aligned areas by ~1e-9 m².
    expect(r.areaM2).toBeCloseTo(192, 6);
    // 90 deg CCW swaps the extents: a 4x2 rect becomes 2 wide, 4 tall.
    const ring = rectToRing({ type: "rect", x: 10, y: 5, w: 4, h: 2, rot: 90 });
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4, 9);
    // First corner (-hw,-hh) = (-2,-1) rotated 90 CCW = (1,-2).
    expect(ring[0][0]).toBeCloseTo(11, 9);
    expect(ring[0][1]).toBeCloseTo(3, 9);
  });

  it("rotated rect partly outside subtracts only the overlap", () => {
    // Diamond (square 2*sqrt2 side rotated 45) centred on the left edge:
    // half of its 8 m² area lies inside.
    const side = 2 * Math.SQRT2;
    const r = computeLawn(boundary, [obj("bed", rect(0, 5, side, side, 45))]);
    expect(r.areaM2).toBeCloseTo(196, 6);
  });

  it("empty lawn when objects cover the whole boundary, no error (AC-5)", () => {
    const r = computeLawn(boundary, [
      obj("building", poly([-1, -1], [21, -1], [21, 11], [-1, 11])),
    ]);
    expect(r.polygons).toEqual([]);
    expect(r.areaM2).toBe(0);
    expect(r.invalidBoundary).toBe(false);
  });

  it("empty lawn when two objects tile the boundary exactly (AC-5)", () => {
    const r = computeLawn(boundary, [
      obj("building", poly([0, 0], [10, 0], [10, 10], [0, 10])),
      obj("patch", poly([10, 0], [20, 0], [20, 10], [10, 10])),
    ]);
    expect(r.polygons).toEqual([]);
    expect(r.areaM2).toBe(0);
  });

  it("skips bad geometry without throwing and still cuts the good objects", () => {
    const r = computeLawn(boundary, [
      { id: "nan", kind: "bed", geometry: rect(NaN, 5, 4, 2) },
      { id: "flat", kind: "building", geometry: poly([0, 0], [5, 0], [10, 0]) },
      {
        id: "few",
        kind: "patch",
        geometry: {
          type: "polygon",
          points: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      { id: "zero", kind: "bed", geometry: rect(5, 5, 0, 2) },
      { id: "bad-kind", kind: "tree" as never, geometry: rect(5, 5, 1, 1) },
      { id: "good", kind: "bed", geometry: rect(10, 5, 4, 2) },
    ]);
    expect(r.areaM2).toBeCloseTo(192, 9);
    expect(r.skipped.map((s) => [s.id, s.reason])).toEqual([
      ["nan", "invalidGeometry"],
      ["flat", "invalidGeometry"],
      ["few", "invalidGeometry"],
      ["zero", "invalidGeometry"],
      ["bad-kind", "geometryNotAllowedForKind"],
    ]);
  });

  it("reports an unknown kind carrying an area geometry", () => {
    const r = computeLawn(boundary, [obj("gazebo" as never, rect(5, 5, 1, 1))]);
    expect(r.skipped[0]).toMatchObject({ index: 0, reason: "unknownKind" });
    expect(r.areaM2).toBeCloseTo(200, 9);
  });

  it("returns an empty lawn flagged invalid for a bad boundary", () => {
    for (const b of [
      [],
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0, 0],
        [5, 0],
        [10, 0],
      ],
      [
        [0, 0],
        [NaN, 1],
        [2, 2],
      ],
    ]) {
      const r = computeLawn(b as unknown as LocalPoint[], [obj("bed", rect(1, 1, 1, 1))]);
      expect(r).toMatchObject({ polygons: [], areaM2: 0, invalidBoundary: true });
    }
  });

  it("drops result slivers below 1 mm\u00b2", () => {
    // A 1e-8 m strip along the bottom edge is 2e-7 m\u00b2, under the 1e-6 threshold.
    const r = computeLawn(boundary, [
      obj("building", poly([-1, 0.00000001], [21, 0.00000001], [21, 11], [-1, 11])),
    ]);
    expect(r.polygons).toEqual([]);
    expect(r.areaM2).toBe(0);
  });

  it.each([0, 33, 90])(
    "a minimum-size 0.01 x 0.01 m object (rot %i) still cuts the lawn",
    (rot) => {
      const r = computeLawn(boundary, [obj("bed", rect(10, 5, 0.01, 0.01, rot))]);
      expect(r.areaM2).toBeCloseTo(200 - 1e-4, 8);
      expect(r.polygons[0]).toHaveLength(2); // the hole is kept
    },
  );

  it("D1 regression: 90-degree rotations next to each other do not break clipping", () => {
    const r = computeLawn(boundary, [
      obj("bed", rect(1, 1, 2, 5, 180)), // x 0..2, y -1.5..3.5 -> 2 x 3.5 inside = 7
      obj("bed", rect(3, 3, 2, 3, 270)), // 3 wide, 2 tall: x 1.5..4.5, y 2..4
    ]);
    expect(r.skipped).toEqual([]);
    expect(r.areaM2).toBeCloseTo(187.75, 9);
  });

  it("adjacent grid-aligned rects with rot 90 tile without errors", () => {
    // Each 2x4 rect rotated 90 deg is 4 wide, 2 tall; they share an edge.
    const r = computeLawn(boundary, [
      obj("bed", rect(2, 1, 2, 4, 90)),
      obj("bed", rect(6, 1, 2, 4, 90)),
      obj("bed", rect(10, 1, 2, 4, 270)),
    ]);
    expect(r.skipped).toEqual([]);
    expect(r.areaM2).toBeCloseTo(200 - 24, 9);
  });

  it("rot -30 rect partly outside matches an independent half-plane clip", () => {
    // Expected value: Sutherland-Hodgman against x >= 0 on corners built here
    // with a negative (clockwise) angle, then shoelace. Independent of lawn.ts.
    const [cx, cy, w, h] = [1, 5, 4, 2];
    const a = (-30 * Math.PI) / 180;
    const corners = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ].map(([dx, dy]) => [
      cx + dx * Math.cos(a) - dy * Math.sin(a),
      cy + dx * Math.sin(a) + dy * Math.cos(a),
    ]);
    const clipped: number[][] = [];
    for (let i = 0; i < 4; i++) {
      const p = corners[i];
      const q = corners[(i + 1) % 4];
      if (p[0] >= 0) clipped.push(p);
      if (p[0] >= 0 !== q[0] >= 0) {
        const t = (0 - p[0]) / (q[0] - p[0]);
        clipped.push([0, p[1] + t * (q[1] - p[1])]);
      }
    }
    let sum = 0;
    for (let i = 0; i < clipped.length; i++) {
      const [x1, y1] = clipped[i];
      const [x2, y2] = clipped[(i + 1) % clipped.length];
      sum += x1 * y2 - x2 * y1;
    }
    const expectedCut = Math.abs(sum) / 2;
    expect(expectedCut).toBeLessThan(8); // really clipped
    expect(expectedCut).toBeGreaterThan(4);
    const r = computeLawn(boundary, [obj("bed", rect(cx, cy, w, h, -30))]);
    expect(r.areaM2).toBeCloseTo(200 - expectedCut, 6);
  });

  it("handles an L-shaped concave boundary", () => {
    const lShape: LocalPoint[] = [
      [0, 0],
      [20, 0],
      [20, 10],
      [10, 10],
      [10, 20],
      [0, 20],
    ];
    expect(computeLawn(lShape, []).areaM2).toBeCloseTo(300, 9);
    const r = computeLawn(lShape, [
      obj("bed", rect(5, 15, 2, 2)), // inside the upper arm
      obj("bed", rect(15, 15, 4, 4)), // in the notch, outside the boundary
    ]);
    expect(r.areaM2).toBeCloseTo(296, 9);
  });

  it("works 5 km from the origin", () => {
    const far: LocalPoint[] = [
      [5000, 5000],
      [5020, 5000],
      [5020, 5010],
      [5000, 5010],
    ];
    const r = computeLawn(far, [
      obj("bed", rect(5010, 5005, 4, 2, 30)),
      obj("bed", rect(5003, 5002, 2, 2, 90)),
    ]);
    expect(r.skipped).toEqual([]);
    expect(r.areaM2).toBeCloseTo(200 - 8 - 4, 6);
  });

  describe("clipping fallback", () => {
    afterEach(() => vi.restoreAllMocks());

    it("recovers the good objects and reports only the failing one as clipFailed", () => {
      const real = polygonClipping.difference.bind(polygonClipping);
      const spy = vi.spyOn(polygonClipping, "difference").mockImplementation((geom, ...clips) => {
        // First (all-at-once) call fails; afterwards only the cutter at x ~ 15 fails.
        const failing =
          spy.mock.calls.length === 1 || clips.some((c) => (c as number[][][])[0]?.[0]?.[0] > 13);
        if (failing) throw new Error("boom");
        return real(geom, ...clips);
      });
      const r = computeLawn(boundary, [
        { id: "a", kind: "bed", geometry: rect(5, 5, 2, 2) },
        { id: "bad", kind: "bed", geometry: rect(15, 5, 2, 2) },
        { id: "b", kind: "bed", geometry: rect(10, 2, 2, 2) },
      ]);
      expect(r.skipped).toEqual([{ index: 1, id: "bad", reason: "clipFailed" }]);
      expect(r.areaM2).toBeCloseTo(200 - 4 - 4, 9);
    });
  });

  it("matches the geodesic boundary area within 1 % (AC-6)", () => {
    const origin: GeoOrigin = { lat: 54.687, lng: 25.28 };
    const local: LocalPoint[] = [
      [0, 0],
      [60, 0],
      [60, 40],
      [0, 40],
    ];
    const geodesic = ringAreaM2(local.map((p) => toLngLat(p, origin)));
    const lawn = computeLawn(local, []).areaM2;
    expect(lawn).toBeCloseTo(2400, 9);
    expect(Math.abs(lawn - geodesic) / geodesic).toBeLessThan(0.01);
  });

  it("handles 500 objects well inside a second", () => {
    const big: LocalPoint[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ];
    const objects: LawnObject[] = [];
    for (let i = 0; i < 500; i++) {
      objects.push(obj("bed", rect((i % 25) * 4 + 2, Math.floor(i / 25) * 4 + 2, 2, 1, i * 7)));
    }
    const t = performance.now();
    const r = computeLawn(big, objects);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(r.areaM2).toBeCloseTo(10000 - 500 * 2, 6);
  });
});
