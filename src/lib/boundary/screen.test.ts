import { describe, expect, it } from "vitest";
import { toLocal, validateBoundary, type LngLat } from "@/lib/geo";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import {
  clampToMap,
  defaultRectangle,
  edgeMidpoints,
  exceedsSlop,
  hitTest,
  insertCorner,
  LOUPE_SIZE_PX,
  loupePosition,
  loupeZoom,
  midpointVisible,
  moveCorner,
  nudgeCorner,
  project,
  projectRing,
  removeCorner,
  unproject,
  type Camera,
  type Pt,
} from "./screen";

const CAM: Camera = { center: { lat: 54.687, lng: 25.28 }, zoom: 19, width: 390, height: 600 };

describe("project / unproject", () => {
  it("puts the camera centre at the middle of the box", () => {
    const p = project(CAM, [CAM.center.lng, CAM.center.lat]);
    expect(p.x).toBeCloseTo(195, 6);
    expect(p.y).toBeCloseTo(300, 6);
  });

  it("round-trips pixels within a millimetre-ish tolerance", () => {
    for (const p of [
      { x: 0, y: 0 },
      { x: 390, y: 600 },
      { x: 123.4, y: 456.7 },
    ]) {
      const back = project(CAM, unproject(CAM, p));
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    }
  });

  it("moves east to the right and north up", () => {
    const east = project(CAM, [CAM.center.lng + 0.0001, CAM.center.lat]);
    const north = project(CAM, [CAM.center.lng, CAM.center.lat + 0.0001]);
    expect(east.x).toBeGreaterThan(195);
    expect(north.y).toBeLessThan(300);
  });

  it("zooming in by one doubles the pixel distance", () => {
    const pt: LngLat = [CAM.center.lng + 0.0002, CAM.center.lat];
    const d1 = project(CAM, pt).x - 195;
    const d2 = project({ ...CAM, zoom: CAM.zoom + 1 }, pt).x - 195;
    expect(d2 / d1).toBeCloseTo(2, 6);
  });

  it("agrees with ground metres (~0.2 m/px at zoom 19 near 54.7N)", () => {
    const a = unproject(CAM, { x: 100, y: 300 });
    const b = unproject(CAM, { x: 200, y: 300 });
    const [ax] = toLocal(a, CAM.center);
    const [bx] = toLocal(b, CAM.center);
    const metresPerPx = (bx - ax) / 100;
    const expected = (156543.03392 * Math.cos((54.687 * Math.PI) / 180)) / 2 ** 19;
    expect(metresPerPx).toBeCloseTo(expected, 3);
  });

  it("handles the antimeridian wrap", () => {
    const cam: Camera = { ...CAM, center: { lat: 0, lng: 179.9999 } };
    const p = project(cam, [-179.9999, 0]);
    expect(p.x).toBeGreaterThan(cam.width / 2);
    expect(p.x).toBeLessThan(cam.width / 2 + 100);
  });
});

describe("defaultRectangle", () => {
  it("is a 4-corner rectangle centred on the screen centre", () => {
    const ring = defaultRectangle(CAM);
    expect(ring).toHaveLength(4);
    const pts = projectRing(CAM, ring);
    const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
    const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
    expect(cx).toBeCloseTo(195, 6);
    expect(cy).toBeCloseTo(300, 6);
    expect(pts[0].x).toBeCloseTo(pts[3].x, 6);
    expect(pts[0].y).toBeCloseTo(pts[1].y, 6);
  });

  it("stays inside the box and clear of the attribution strip", () => {
    for (const p of projectRing(CAM, defaultRectangle(CAM))) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(CAM.width);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(CAM.height - MAP_ATTRIBUTION_SAFE_PX);
    }
  });

  it("passes boundary validation (simple, non-trivial area)", () => {
    const v = validateBoundary(defaultRectangle(CAM), CAM.center);
    expect(v.ok).toBe(true);
  });
});

describe("hitTest", () => {
  const pts: Pt[] = [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 300, y: 300 },
    { x: 100, y: 300 },
  ];

  it("hits a corner within 22px and misses outside it", () => {
    expect(hitTest(pts, { x: 110, y: 112 })).toEqual({ kind: "corner", index: 0 });
    expect(hitTest(pts, { x: 100, y: 130 })).toBeNull();
  });

  it("hits anywhere in the 44px handle square, corners of the square included", () => {
    expect(hitTest(pts, { x: 121, y: 79 })).toEqual({ kind: "corner", index: 0 });
    expect(hitTest(pts, { x: 123, y: 100 })).toBeNull();
  });

  it("hits an edge midpoint", () => {
    expect(hitTest(pts, { x: 200, y: 105 })).toEqual({ kind: "mid", index: 0 });
    expect(hitTest(pts, { x: 100, y: 200 })).toEqual({ kind: "mid", index: 3 });
  });

  it("prefers the corner over a nearby midpoint", () => {
    const tight: Pt[] = [
      { x: 100, y: 100 },
      { x: 170, y: 100 },
      { x: 170, y: 300 },
    ];
    // Edge 0 midpoint is at x=135; a press at x=120 is within reach of both.
    expect(midpointVisible(tight, 0)).toBe(true);
    expect(hitTest(tight, { x: 120, y: 100 })).toEqual({ kind: "corner", index: 0 });
  });

  it("never hits a hidden midpoint on a very short edge", () => {
    const short: Pt[] = [
      { x: 100, y: 100 },
      { x: 120, y: 100 },
      { x: 120, y: 300 },
    ];
    expect(midpointVisible(short, 0)).toBe(false);
    expect(hitTest(short, { x: 110, y: 130 })).toBeNull();
  });

  it("picks the nearest of two corners", () => {
    const near: Pt[] = [
      { x: 100, y: 100 },
      { x: 130, y: 100 },
      { x: 130, y: 300 },
    ];
    expect(hitTest(near, { x: 124, y: 100 })).toEqual({ kind: "corner", index: 1 });
  });

  it("edgeMidpoints closes the ring", () => {
    expect(edgeMidpoints(pts)[3]).toEqual({ x: 100, y: 200 });
  });
});

describe("corner edits", () => {
  const ring = defaultRectangle(CAM);

  it("inserts after the given corner, keeping order", () => {
    const mid = unproject(CAM, edgeMidpoints(projectRing(CAM, ring))[1]);
    const out = insertCorner(ring, 1, mid);
    expect(out).toHaveLength(5);
    expect(out[2]).toEqual(mid);
    expect(out[3]).toEqual(ring[2]);
    expect(ring).toHaveLength(4);
  });

  it("inserting on the closing edge appends", () => {
    const out = insertCorner(ring, 3, [25.28, 54.687]);
    expect(out[4]).toEqual([25.28, 54.687]);
  });

  it("removes a corner when more than 3 remain", () => {
    const r = removeCorner(ring, 0);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ring).toEqual(ring.slice(1));
  });

  it("refuses removal at exactly 3 corners", () => {
    const tri = ring.slice(0, 3);
    expect(removeCorner(tri, 1)).toEqual({ ok: false, reason: "minCorners" });
  });

  it("refuses an out-of-range index", () => {
    expect(removeCorner(ring, 9).ok).toBe(false);
    expect(removeCorner(ring, -1).ok).toBe(false);
  });

  it("moves exactly one corner without mutating", () => {
    const out = moveCorner(ring, 2, [1, 2]);
    expect(out[2]).toEqual([1, 2]);
    expect(out[0]).toBe(ring[0]);
    expect(ring[2]).not.toEqual([1, 2]);
  });

  it("nudges by screen pixels", () => {
    const out = nudgeCorner(ring, 0, 4, -8, CAM);
    const before = project(CAM, ring[0]);
    const after = project(CAM, out[0]);
    expect(after.x - before.x).toBeCloseTo(4, 6);
    expect(after.y - before.y).toBeCloseTo(-8, 6);
  });

  it("clamps drags to the box and the attribution strip", () => {
    expect(clampToMap(CAM, { x: -5, y: -5 })).toEqual({ x: 0, y: 0 });
    expect(clampToMap(CAM, { x: 999, y: 999 })).toEqual({
      x: CAM.width,
      y: CAM.height - MAP_ATTRIBUTION_SAFE_PX,
    });
  });
});

describe("exceedsSlop", () => {
  it("tolerates jitter and flags real movement", () => {
    expect(exceedsSlop({ x: 0, y: 0 }, { x: 6, y: 6 })).toBe(false);
    expect(exceedsSlop({ x: 0, y: 0 }, { x: 12, y: 0 })).toBe(true);
  });
});

describe("loupePosition", () => {
  const view = { width: 390, height: 600 };
  const r = LOUPE_SIZE_PX / 2;

  function expectSafe(finger: Pt) {
    const c = loupePosition(finger, view);
    expect(c.x - r).toBeGreaterThanOrEqual(0);
    expect(c.x + r).toBeLessThanOrEqual(view.width);
    expect(c.y - r).toBeGreaterThanOrEqual(0);
    // Never reaches into the strip holding Google's logo and copyright.
    expect(c.y + r).toBeLessThanOrEqual(view.height - MAP_ATTRIBUTION_SAFE_PX);
    return c;
  }

  it("sits above the finger when there is room", () => {
    const c = expectSafe({ x: 195, y: 400 });
    expect(c.y).toBeLessThan(400 - r);
    expect(c.x).toBe(195);
  });

  it("never covers the attribution strip, for fingers anywhere", () => {
    for (let x = 0; x <= 390; x += 15) {
      for (let y = 0; y <= 600; y += 15) expectSafe({ x, y });
    }
  });

  it("does not cover the finger", () => {
    for (let x = 0; x <= 390; x += 15) {
      for (let y = 0; y <= 568; y += 15) {
        const c = loupePosition({ x, y }, view);
        expect(Math.hypot(c.x - x, c.y - y)).toBeGreaterThan(r + 22);
      }
    }
  });

  it("moves off the top edge to the side when the finger is near it", () => {
    const c = expectSafe({ x: 60, y: 10 });
    expect(c.y).toBeGreaterThanOrEqual(r);
    expect(Math.hypot(c.x - 60, c.y - 10)).toBeGreaterThan(r);
  });

  it("stays safe when the box is smaller than the loupe", () => {
    const c = loupePosition({ x: 20, y: 20 }, { width: 100, height: 120 });
    expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true);
  });

  it("magnifies by two zoom levels, capped", () => {
    expect(loupeZoom(19)).toBe(21);
    expect(loupeZoom(21)).toBe(21);
  });
});
