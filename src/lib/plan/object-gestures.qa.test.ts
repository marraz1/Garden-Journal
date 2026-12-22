import { describe, expect, it } from "vitest";
import { COORD_LIMIT_M, geometrySchema } from "@/lib/validation";
import type { Geometry } from "@/lib/validation";
import { localToScreen, objectTransform } from "@/lib/plan/object-layer";
import {
  adjustSize,
  rectCorner,
  resizePolygonByHandle,
  resizeRectCorner,
  screenDeltaToLocal,
  translateGeometry,
  scalePolygon,
} from "./object-gestures";

const origin = { lat: 54.7, lng: 25.3 };
let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const between = (a: number, b: number) => a + rnd() * (b - a);
const ok = (g: Geometry) => geometrySchema.safeParse(g).success;

describe("QA: gesture outputs always pass the server geometry schema", () => {
  it("rotated rect: corner drags anywhere, incl. extreme targets", () => {
    for (let n = 0; n < 2000; n++) {
      const g = {
        type: "rect" as const,
        x: between(-9000, 9000),
        y: between(-9000, 9000),
        w: between(0.05, 400),
        h: between(0.05, 400),
        rot: between(-360, 360),
      };
      const i = Math.floor(rnd() * 4);
      const c = rectCorner(g, i);
      const t: [number, number] = [c[0] + between(-2e4, 2e4), c[1] + between(-2e4, 2e4)];
      const r = resizeRectCorner(g, i, t);
      expect(ok(r), JSON.stringify([g, i, t, r])).toBe(true);
      expect(r.rot).toBe(g.rot);
    }
  });
  it("rotated rect: translate near the limit stays within +-limit incl. corners", () => {
    for (let n = 0; n < 500; n++) {
      const g = {
        type: "rect" as const,
        x: between(-9990, 9990),
        y: between(-9990, 9990),
        w: between(0.1, 300),
        h: between(0.1, 300),
        rot: between(-360, 360),
      };
      const r = translateGeometry(g, between(-3e4, 3e4), between(-3e4, 3e4));
      expect(ok(r)).toBe(true);
      if (r.type !== "rect") throw 0;
      for (let i = 0; i < 4; i++) {
        const [cx, cy] = rectCorner(r, i);
        expect(Math.abs(cx)).toBeLessThanOrEqual(COORD_LIMIT_M + 0.01);
        expect(Math.abs(cy)).toBeLessThanOrEqual(COORD_LIMIT_M + 0.01);
      }
    }
  });
  it("polygon scale / handle drag / adjustSize stay valid", () => {
    for (let n = 0; n < 1000; n++) {
      const cx = between(-9000, 9000);
      const cy = between(-9000, 9000);
      const s = between(0.2, 200);
      const g = {
        type: "polygon" as const,
        points: [
          [cx, cy],
          [cx + s, cy],
          [cx + s, cy + s * between(0.2, 2)],
          [cx, cy + s],
        ] as [number, number][],
      };
      const a = scalePolygon(g, between(0, 50));
      expect(ok(a)).toBe(true);
      const b = resizePolygonByHandle(g, [cx + between(-1e4, 1e4), cy + between(-1e4, 1e4)]);
      expect(ok(b)).toBe(true);
      expect(ok(adjustSize(g, between(-300, 300)))).toBe(true);
    }
  });
  it("EDGE: a legal polygon larger than the 500 m gesture cap is not shrunk by a tiny resize (D2)", () => {
    const g = {
      type: "polygon" as const,
      points: [
        [0, 0],
        [800, 0],
        [800, 800],
        [0, 800],
      ] as [number, number][],
    };
    const r = scalePolygon(g, 1.001);
    if (r.type !== "polygon") throw 0;
    const w = Math.max(...r.points.map((p) => p[0])) - Math.min(...r.points.map((p) => p[0]));
    expect(w).toBeGreaterThanOrEqual(800);
  });
});

describe("QA: keyboard nudging follows SCREEN directions at any heading", () => {
  const dirs: Record<string, [number, number]> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  it("local delta computed as in moveByKey moves the object along the screen arrow", () => {
    for (const heading of [0, 17, 90, 133, 180, 271, 359]) {
      const t = objectTransform(
        { width: 400, height: 600, center: origin, zoom: 20, heading },
        origin,
      );
      for (const [, dir] of Object.entries(dirs)) {
        const [lx, ly] = screenDeltaToLocal(t, dir[0], dir[1]);
        const len = Math.hypot(lx, ly) || 1;
        const step = 0.5;
        const g = translateGeometry(
          { type: "point", x: 1, y: 2, r: 0.5 },
          (lx / len) * step,
          (ly / len) * step,
        );
        if (g.type !== "point") throw 0;
        const a = localToScreen(t, 1, 2);
        const b = localToScreen(t, g.x, g.y);
        const sx = b.x - a.x;
        const sy = b.y - a.y;
        // direction unit vector match (cm rounding tolerance)
        const m = Math.hypot(sx, sy);
        expect(sx / m).toBeCloseTo(dir[0], 1);
        expect(sy / m).toBeCloseTo(dir[1], 1);
      }
    }
  });
});

describe("QA: rect resize never flips from any corner", () => {
  it("dragging every corner far past the opposite one keeps rot and minimum sides", () => {
    for (const rot of [0, 30, 90, 200, -45]) {
      const g = { type: "rect" as const, x: 5, y: 5, w: 4, h: 2, rot };
      for (let i = 0; i < 4; i++) {
        const [sx, sy] = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ][i];
        const c = rectCorner(g, i);
        // pointer travels 50 m through the centre and beyond the opposite corner
        const t: [number, number] = [
          2 * g.x - c[0] + (g.x - c[0]) * 10,
          2 * g.y - c[1] + (g.y - c[1]) * 10,
        ];
        const r = resizeRectCorner(g, i, t);
        expect(r.w, `rot ${rot} corner ${i} (${sx},${sy})`).toBeCloseTo(0.1, 5);
        expect(r.h).toBeCloseTo(0.1, 5);
      }
    }
  });
});
