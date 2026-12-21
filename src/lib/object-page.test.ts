import { describe, expect, it } from "vitest";
import {
  boundaryToLocal,
  buildSketch,
  crownDiameterM,
  harvestByYear,
  monthWindow,
  readAttributes,
} from "@/lib/object-page";

const at = (iso: string) => new Date(iso);

describe("harvestByYear", () => {
  it("sums per year, newest first, and omits years without data", () => {
    const result = harvestByYear([
      { occurredAt: at("2026-09-28T10:00:00Z"), metrics: { harvestKg: 12 } },
      { occurredAt: at("2026-08-01T10:00:00Z"), metrics: { harvestKg: 26.5 } },
      { occurredAt: at("2025-09-01T10:00:00Z"), metrics: { harvestKg: "31" } },
      { occurredAt: at("2024-05-05T10:00:00Z"), metrics: { heightCm: 80 } },
      { occurredAt: at("2023-05-05T10:00:00Z"), metrics: null },
    ]);
    expect(result).toEqual([
      { year: 2026, kg: 38.5 },
      { year: 2025, kg: 31 },
    ]);
  });

  it("ignores junk values", () => {
    const result = harvestByYear([
      { occurredAt: at("2026-06-01T10:00:00Z"), metrics: { harvestKg: "abc" } },
      { occurredAt: at("2026-06-01T10:00:00Z"), metrics: { harvestKg: -3 } },
      { occurredAt: at("2026-06-01T10:00:00Z"), metrics: { harvestKg: Infinity } },
    ]);
    expect(result).toEqual([]);
  });

  it("accepts a decimal comma and buckets by the Vilnius calendar year", () => {
    const result = harvestByYear([
      { occurredAt: at("2025-12-31T22:30:00Z"), metrics: { harvestKg: "1,5" } },
    ]);
    expect(result).toEqual([{ year: 2026, kg: 1.5 }]);
  });
});

describe("harvestByYear edge cases", () => {
  const one = (v: unknown) =>
    harvestByYear([
      { occurredAt: at("2026-06-01T10:00:00Z"), metrics: { harvestKg: v as number } },
    ]);

  it("treats blank strings as no data, not 0", () => {
    expect(one("")).toEqual([]);
    expect(one("   ")).toEqual([]);
  });

  it("keeps an explicit 0 as data", () => {
    expect(one(0)).toEqual([{ year: 2026, kg: 0 }]);
    expect(one("0")).toEqual([{ year: 2026, kg: 0 }]);
  });

  it("rounds the sum to two decimals", () => {
    const r = harvestByYear([
      { occurredAt: at("2026-06-01T10:00:00Z"), metrics: { harvestKg: 0.1 } },
      { occurredAt: at("2026-06-02T10:00:00Z"), metrics: { harvestKg: 0.2 } },
      { occurredAt: at("2026-06-03T10:00:00Z"), metrics: { harvestKg: 1.004 } },
    ]);
    expect(r).toEqual([{ year: 2026, kg: 1.3 }]);
    expect(one(1.005 * 1000)).toEqual([{ year: 2026, kg: 1005 }]);
    expect(one(2.346)).toEqual([{ year: 2026, kg: 2.35 }]);
  });
});

describe("facts helpers", () => {
  it("crown diameter only applies to tree, bush and plant", () => {
    const g = { type: "point", x: 0, y: 0, r: 1 } as const;
    expect(crownDiameterM(g, "bush")).toBe(2);
    expect(crownDiameterM(g, "plant")).toBe(2);
    expect(crownDiameterM(g, "other")).toBeNull();
  });

  it("monthWindow needs both valid months", () => {
    expect(monthWindow(8, 9)).toEqual({ from: 8, to: 9 });
    expect(monthWindow(null, 9)).toBeNull();
    expect(monthWindow(0, 9)).toBeNull();
    expect(monthWindow(8, 13)).toBeNull();
  });

  it("readAttributes tolerates untyped jsonb", () => {
    expect(readAttributes({ variety: "Antaninis", plantedYear: 2012, x: 1 })).toEqual({
      variety: "Antaninis",
      plantedYear: 2012,
    });
    expect(readAttributes(null)).toEqual({});
    expect(readAttributes({ plantedYear: "2012", variety: "" })).toEqual({});
  });

  it("crownDiameterM is twice the point radius", () => {
    expect(crownDiameterM({ type: "point", x: 0, y: 0, r: 2.5 }, "tree")).toBe(5);
    expect(crownDiameterM({ type: "point", x: 0, y: 0 }, "tree")).toBeNull();
    expect(crownDiameterM({ type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 }, "tree")).toBeNull();
  });
});

describe("buildSketch", () => {
  const boundary: [number, number][] = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ];

  it("highlights a point as a circle with y flipped for SVG", () => {
    const s = buildSketch({ object: { type: "point", x: 3, y: 4, r: 2 }, boundary, others: [] });
    expect(s.highlight.circle).toEqual({ cx: 3, cy: -4, r: 2 });
    expect(s.boundary?.d.startsWith("M")).toBe(true);
    const [, , w, h] = s.viewBox.split(" ").map(Number);
    expect(w).toBeGreaterThan(20);
    expect(h).toBeGreaterThan(20);
  });

  it("draws rects, lines and multipolygons as paths", () => {
    const rect = buildSketch({
      object: { type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 },
      boundary: null,
      others: [],
    });
    expect(rect.highlight.paths).toHaveLength(1);
    expect(rect.highlight.paths[0].d.endsWith("Z")).toBe(true);
    expect(rect.boundary).toBeNull();

    const line = buildSketch({
      object: {
        type: "line",
        points: [
          [0, 0],
          [5, 0],
        ],
      },
      boundary: null,
      others: [],
    });
    expect(line.highlight.paths[0].d.endsWith("Z")).toBe(false);
  });

  it("draws open lines as polylines with their width and lawn as one multi-ring path", () => {
    const line = buildSketch({
      object: {
        type: "line",
        points: [
          [0, 0],
          [5, 0],
        ],
        width: 0.6,
      },
      boundary: null,
      others: [],
    });
    expect(line.highlight.paths[0]).toMatchObject({ open: true, width: 0.6 });

    const ring = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 0],
    ] as [number, number][];
    const lawn = buildSketch({
      object: {
        type: "multipolygon",
        polygons: [{ outer: ring, holes: [ring] }],
      },
      boundary: null,
      others: [],
    });
    expect(lawn.highlight.paths).toHaveLength(1);
    expect(lawn.highlight.paths[0].open).toBeUndefined();
    expect(lawn.highlight.paths[0].d.match(/M/g)).toHaveLength(2);
  });

  it("keeps a tiny object visible with a minimum span and caps context", () => {
    const others = Array.from({ length: 200 }, () => ({
      type: "point" as const,
      x: 0,
      y: 0,
    }));
    const s = buildSketch({ object: { type: "point", x: 0, y: 0 }, boundary: null, others });
    const [, , w] = s.viewBox.split(" ").map(Number);
    expect(w).toBeGreaterThanOrEqual(6);
    expect(s.context.length).toBe(0); // points have no path; only areas/lines add context
  });
});

describe("boundaryToLocal", () => {
  it("projects around the origin and returns nothing without one", () => {
    const origin = { lat: 54.7, lng: 25.3 };
    const ring = {
      coordinates: [
        [
          [25.3, 54.7],
          [25.301, 54.7],
          [25.301, 54.701],
          [25.3, 54.7],
        ],
      ],
    };
    const local = boundaryToLocal(ring, origin);
    expect(local).toHaveLength(4);
    expect(local![0][0]).toBeCloseTo(0, 6);
    expect(local![1][0]).toBeGreaterThan(50);
    expect(boundaryToLocal(ring, null)).toBeNull();
    expect(boundaryToLocal(null, origin)).toBeNull();
  });
});
