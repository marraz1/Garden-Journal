import { describe, expect, it } from "vitest";
import { geometrySchema } from "@/lib/validation";
import { rectToRing } from "@/lib/lawn";
import { localToScreen, objectTransform, screenToLocal } from "@/lib/plan/object-layer";
import {
  adjustSize,
  describeDimensions,
  editCapabilities,
  patchForChange,
  rectCorner,
  resizePointRadius,
  resizePolygonByHandle,
  resizeRectCorner,
  scalePolygon,
  screenDeltaToLocal,
  translateGeometry,
  withRadius,
} from "./object-gestures";
import type { Geometry } from "@/lib/validation";

const origin = { lat: 54.7, lng: 25.3 };
const valid = (g: Geometry) => expect(geometrySchema.safeParse(g).success).toBe(true);

describe("screenDeltaToLocal", () => {
  it("agrees with screenToLocal at any heading", () => {
    for (const heading of [0, 33, 90, 180, 271]) {
      const t = objectTransform(
        { width: 400, height: 600, center: origin, zoom: 20, heading },
        origin,
      );
      const a = screenToLocal(t, 100, 120);
      const b = screenToLocal(t, 130, 90);
      const d = screenDeltaToLocal(t, 30, -30);
      expect(d[0]).toBeCloseTo(b[0] - a[0], 9);
      expect(d[1]).toBeCloseTo(b[1] - a[1], 9);
    }
  });
  it("round-trips through localToScreen", () => {
    const t = objectTransform(
      { width: 400, height: 600, center: origin, zoom: 19, heading: 40 },
      origin,
    );
    const s0 = localToScreen(t, 1, 2);
    const [dx, dy] = screenDeltaToLocal(t, 25, 10);
    const s1 = localToScreen(t, 1 + dx, 2 + dy);
    expect(s1.x - s0.x).toBeCloseTo(25, 6);
    expect(s1.y - s0.y).toBeCloseTo(10, 6);
  });
});

describe("capabilities", () => {
  it("lawn cannot be moved, lines cannot be resized", () => {
    expect(editCapabilities({ type: "multipolygon", polygons: [] })).toEqual({
      move: false,
      resize: null,
    });
    expect(
      editCapabilities({
        type: "line",
        points: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toEqual({ move: true, resize: null });
    expect(editCapabilities({ type: "point", x: 0, y: 0 }).resize).toBe("point");
  });
});

describe("translateGeometry", () => {
  it("moves every kind and stays valid", () => {
    const gs: Geometry[] = [
      { type: "point", x: 1, y: 1, r: 0.5 },
      { type: "rect", x: 1, y: 1, w: 2, h: 1, rot: 30 },
      {
        type: "polygon",
        points: [
          [0, 0],
          [2, 0],
          [1, 2],
        ],
      },
      {
        type: "line",
        points: [
          [0, 0],
          [3, 0],
        ],
        width: 0.5,
      },
    ];
    for (const g of gs) valid(translateGeometry(g, 1.234, -2.5));
    expect(translateGeometry(gs[0], 1.234, -2.5)).toEqual({
      type: "point",
      x: 2.23,
      y: -1.5,
      r: 0.5,
    });
  });
  it("clamps to the coordinate limit", () => {
    const moved = translateGeometry({ type: "point", x: 9999, y: 0 }, 1e6, 0);
    expect(moved).toMatchObject({ x: 10000 });
    const rect = translateGeometry({ type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 0 }, -1e9, 1e9);
    valid(rect);
    const poly = translateGeometry(
      {
        type: "polygon",
        points: [
          [0, 0],
          [2, 0],
          [1, 2],
        ],
      },
      1e9,
      1e9,
    );
    valid(poly);
  });
  it("leaves the lawn alone", () => {
    const g: Geometry = { type: "multipolygon", polygons: [] };
    expect(translateGeometry(g, 1, 1)).toBe(g);
  });
});

describe("point resize", () => {
  it("is continuous at the start of the drag", () => {
    const r = resizePointRadius({
      startR: 0.25,
      startHandleDist: 1.2,
      centre: [0, 0],
      target: [1.2, 0],
    });
    expect(r).toBeCloseTo(0.25, 2);
  });
  it("grows with the pointer and is clamped to the diameter limits", () => {
    expect(
      resizePointRadius({ startR: 1, startHandleDist: 1, centre: [0, 0], target: [3, 0] }),
    ).toBe(3);
    expect(
      resizePointRadius({ startR: 1, startHandleDist: 1, centre: [0, 0], target: [1e6, 0] }),
    ).toBe(25);
    expect(
      resizePointRadius({ startR: 1, startHandleDist: 1, centre: [0, 0], target: [0, 0] }),
    ).toBe(0.05);
  });
  it("sends only the diameter when only the size changed", () => {
    const before: Geometry = { type: "point", x: 1, y: 2 };
    expect(patchForChange(before, withRadius({ type: "point", x: 1, y: 2 }, 0.75))).toEqual({
      diameterM: 1.5,
    });
    expect(patchForChange(before, { type: "point", x: 2, y: 2, r: 0.5 })).toEqual({
      geometry: { type: "point", x: 2, y: 2, r: 0.5 },
    });
    expect(patchForChange(before, before)).toBeNull();
  });
});

describe("rect resize", () => {
  it("keeps the opposite corner fixed, also when rotated", () => {
    for (const rot of [0, 30, 90, -45, 200]) {
      const g = { type: "rect", x: 3, y: -2, w: 4, h: 2, rot } as const;
      const anchor = rectCorner(g, 0);
      const target = rectCorner(g, 2);
      const grown = resizeRectCorner(g, 2, [
        target[0] + (target[0] - g.x) * 0.5,
        target[1] + (target[1] - g.y) * 0.5,
      ]);
      valid(grown);
      expect(grown.rot).toBe(rot);
      const a2 = rectCorner(grown, 0);
      expect(a2[0]).toBeCloseTo(anchor[0], 1);
      expect(a2[1]).toBeCloseTo(anchor[1], 1);
      expect(grown.w * grown.h).toBeGreaterThan(g.w * g.h);
    }
  });
  it("matches rectToRing corners", () => {
    const g = { type: "rect", x: 1, y: 1, w: 3, h: 1, rot: 40 } as const;
    const ring = rectToRing(g);
    for (let i = 0; i < 4; i++) {
      const c = rectCorner(g, i);
      expect(c[0]).toBeCloseTo(ring[i][0], 6);
      expect(c[1]).toBeCloseTo(ring[i][1], 6);
    }
  });
  it("never flips or collapses and respects the maximum", () => {
    const g = { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 0 } as const;
    const shrunk = resizeRectCorner(g, 2, [-50, -50]);
    expect(shrunk.w).toBe(0.1);
    expect(shrunk.h).toBe(0.1);
    valid(shrunk);
    const huge = resizeRectCorner(g, 2, [1e7, 1e7]);
    expect(huge.w).toBe(500);
    valid(huge);
  });
});

describe("polygon resize", () => {
  const tri: Extract<Geometry, { type: "polygon" }> = {
    type: "polygon",
    points: [
      [0, 0],
      [4, 0],
      [2, 3],
    ],
  };
  it("scales about the bbox centre and stays valid", () => {
    const big = scalePolygon(tri, 2);
    valid(big);
    const xs = big.points.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(8, 1);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(2, 1);
  });
  it("cannot shrink below the minimum area or grow beyond the maximum extent", () => {
    valid(scalePolygon(tri, 0.0001));
    const huge = scalePolygon(tri, 1e6);
    valid(huge);
    const xs = huge.points.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(500.1);
  });
  it("handle drag scales relative to the handle distance", () => {
    const same = resizePolygonByHandle(tri, [4, 3]);
    expect(same.points).toEqual(tri.points);
    valid(resizePolygonByHandle(tri, [8, 6]));
  });
});

describe("keyboard size", () => {
  it("adjusts each resizable kind", () => {
    expect(adjustSize({ type: "point", x: 0, y: 0, r: 0.5 }, 0.2)).toMatchObject({ r: 0.6 });
    expect(adjustSize({ type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 }, 1)).toMatchObject({
      w: 3,
      h: 2,
    });
    valid(
      adjustSize(
        {
          type: "polygon",
          points: [
            [0, 0],
            [4, 0],
            [2, 3],
          ],
        },
        -1,
      ),
    );
    const line: Geometry = {
      type: "line",
      points: [
        [0, 0],
        [1, 0],
      ],
    };
    expect(adjustSize(line, 1)).toBe(line);
  });
});

describe("describeDimensions", () => {
  it("summarises every shape", () => {
    expect(describeDimensions({ type: "point", x: 0, y: 0, r: 1.25 })).toEqual({
      type: "diameter",
      m: 2.5,
    });
    expect(describeDimensions({ type: "point", x: 0, y: 0 })).toBeNull();
    expect(describeDimensions({ type: "rect", x: 0, y: 0, w: 3, h: 1, rot: 0 })).toEqual({
      type: "size",
      w: 3,
      h: 1,
    });
    expect(
      describeDimensions({
        type: "polygon",
        points: [
          [0, 0],
          [4, 0],
          [4, 3],
        ],
      }),
    ).toEqual({ type: "area", m2: 6 });
    expect(
      describeDimensions({
        type: "line",
        points: [
          [0, 0],
          [3, 4],
        ],
      }),
    ).toEqual({ type: "length", m: 5 });
  });
});
