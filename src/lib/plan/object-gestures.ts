/**
 * Pure move / resize math for the plan's selected object (V2-20, R2.7, R6.7).
 * No React, no Maps: screen deltas become local-metre deltas through the same
 * affine transform the object layer draws with, and every result is clamped so
 * the server's geometry validation (`geometrySchema`) cannot reject a gesture
 * that the UI let through.
 *
 * Rects: `x, y` is the CENTRE, `rot` is degrees counter-clockwise in the y-up
 * local frame (see `rectToRing` in lawn.ts); corner order matches it:
 * 0 = (-,-), 1 = (+,-), 2 = (+,+), 3 = (-,+) in the rect's own axes.
 */
import { DIAMETER_MAX_M, DIAMETER_MIN_M, radiusFromDiameter } from "@/lib/object-edit";
import { COORD_LIMIT_M, MIN_POLYGON_AREA_M2, MIN_SIZE_M, polygonArea } from "@/lib/validation";
import type { Geometry } from "@/lib/validation";
import type { ObjectTransform } from "@/lib/plan/object-layer";

type Point = Extract<Geometry, { type: "point" }>;
type Rect = Extract<Geometry, { type: "rect" }>;
type Polygon = Extract<Geometry, { type: "polygon" }>;
type XY = [number, number];

/**
 * Shortest rect side a gesture can produce: 10 cm, a usable touch-sized shape.
 * The server minimum (`MIN_SIZE_M`, 1 cm) is deliberately lower: it only rejects
 * degenerate numbers and must keep accepting rects stored before the editor
 * enforced 10 cm (a stricter server would make those unrenameable/unmovable).
 * `validation.test.ts` pins that the server limit is never stricter than this one.
 */
export const MIN_RECT_SIDE_M = 0.1;
/** Longest rect side / polygon extent a gesture can produce. */
export const MAX_SIZE_M = 500;
/** Arrow-key step in metres; Shift multiplies it. */
export const NUDGE_M = 0.1;
export const NUDGE_BIG_M = 1;
/** Upward travel (px) that turns a drag on the card into "open the full page". */
export const SWIPE_UP_PX = 64;

/** Centimetre precision: finer values are noise and make patches needlessly large. */
export const cm = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Screen-pixel delta to local-metre delta (linear part of `screenToLocal`). */
export function screenDeltaToLocal(t: ObjectTransform, dx: number, dy: number): XY {
  const k = t.a * t.a + t.b * t.b;
  return [(t.a * dx - t.b * dy) / k, (-t.b * dx - t.a * dy) / k];
}

export type ResizeKind = "point" | "rect" | "polygon";

/** What the object can do. The derived lawn (multipolygon) can do nothing. */
export function editCapabilities(g: Geometry): { move: boolean; resize: ResizeKind | null } {
  switch (g.type) {
    case "point":
      return { move: true, resize: "point" };
    case "rect":
      return { move: true, resize: "rect" };
    case "polygon":
      return { move: true, resize: "polygon" };
    case "line":
      return { move: true, resize: null };
    case "multipolygon":
      return { move: false, resize: null };
  }
}

function eachPoint(g: Geometry): XY[] {
  if (g.type === "polygon" || g.type === "line") return g.points.map((p) => [p[0], p[1]]);
  if (g.type === "point" || g.type === "rect") return [[g.x, g.y]];
  return [];
}

/** Extent a geometry needs around its anchor points (so clamping keeps it inside the limit). */
function reach(g: Geometry): number {
  if (g.type === "rect") return Math.hypot(g.w, g.h) / 2;
  if (g.type === "point") return g.r ?? 0;
  return 0;
}

/** Moves the object by a local delta, clamped so nothing leaves +-COORD_LIMIT_M. */
export function translateGeometry(g: Geometry, dx: number, dy: number): Geometry {
  if (g.type === "multipolygon") return g;
  const pts = eachPoint(g);
  const pad = reach(g);
  const lim = COORD_LIMIT_M - pad;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const cx = clamp(dx, -lim - Math.min(...xs), lim - Math.max(...xs));
  const cy = clamp(dy, -lim - Math.min(...ys), lim - Math.max(...ys));
  const mx = (v: number) => cm(v + cx);
  const my = (v: number) => cm(v + cy);
  switch (g.type) {
    case "point":
    case "rect":
      return { ...g, x: mx(g.x), y: my(g.y) };
    case "polygon":
    case "line":
      return { ...g, points: g.points.map(([x, y]) => [mx(x), my(y)] as XY) };
  }
}

/** Point radius for a pointer-driven resize, continuous at the start of the drag. */
export function resizePointRadius(args: {
  startR: number;
  /** Where the resize handle is drawn (m from the centre) when the drag starts. */
  startHandleDist: number;
  centre: XY;
  /** Handle position in local metres after the pointer delta. */
  target: XY;
}): number {
  const d = Math.hypot(args.target[0] - args.centre[0], args.target[1] - args.centre[1]);
  return clampRadius(args.startR + (d - args.startHandleDist));
}

export const clampRadius = (r: number) =>
  clamp(radiusFromDiameter(cm(r * 2)), DIAMETER_MIN_M / 2, DIAMETER_MAX_M / 2);

export function withRadius(g: Point, r: number): Point {
  return { ...g, r: clampRadius(r) };
}

/** Local position of a rect corner (0..3). */
export function rectCorner(g: Rect, index: number): XY {
  const [sx, sy] = CORNER_SIGNS[index];
  const { u, v } = axes(g);
  return [
    g.x + (sx * g.w * u[0]) / 2 + (sy * g.h * v[0]) / 2,
    g.y + (sx * g.w * u[1]) / 2 + (sy * g.h * v[1]) / 2,
  ];
}

const CORNER_SIGNS: readonly XY[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function axes(g: Rect): { u: XY; v: XY } {
  const rad = (g.rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { u: [c, s], v: [-s, c] };
}

/**
 * Drags corner `index` to `target`; the opposite corner stays put, so the
 * rotation never changes. Sides stay within [MIN_RECT_SIDE_M, MAX_SIZE_M]; a
 * pointer dragged past the opposite corner shrinks to the minimum, not a flip.
 */
export function resizeRectCorner(g: Rect, index: number, target: XY): Rect {
  const [sx, sy] = CORNER_SIGNS[index];
  const { u, v } = axes(g);
  const anchor: XY = [
    g.x - (sx * g.w * u[0]) / 2 - (sy * g.h * v[0]) / 2,
    g.y - (sx * g.w * u[1]) / 2 - (sy * g.h * v[1]) / 2,
  ];
  const dx = target[0] - anchor[0];
  const dy = target[1] - anchor[1];
  // An object already past the maximum is never shrunk by being touched.
  const w = clamp(sx * (dx * u[0] + dy * u[1]), MIN_RECT_SIDE_M, Math.max(MAX_SIZE_M, g.w));
  const h = clamp(sy * (dx * v[0] + dy * v[1]), MIN_RECT_SIDE_M, Math.max(MAX_SIZE_M, g.h));
  const x = anchor[0] + (sx * w * u[0]) / 2 + (sy * h * v[0]) / 2;
  const y = anchor[1] + (sx * w * u[1]) / 2 + (sy * h * v[1]) / 2;
  return fitRect({ ...g, x, y, w, h });
}

function fitRect(g: Rect): Rect {
  const lim = COORD_LIMIT_M - Math.hypot(g.w, g.h) / 2;
  return {
    ...g,
    x: cm(clamp(g.x, -lim, lim)),
    y: cm(clamp(g.y, -lim, lim)),
    w: Math.max(MIN_SIZE_M, cm(g.w)),
    h: Math.max(MIN_SIZE_M, cm(g.h)),
  };
}

export function polygonCentre(g: Polygon): XY {
  const xs = g.points.map((p) => p[0]);
  const ys = g.points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** The polygon's resize handle: the top-right corner of its bounding box. */
export function polygonHandle(g: Polygon): XY {
  return [Math.max(...g.points.map((p) => p[0])), Math.max(...g.points.map((p) => p[1]))];
}

/**
 * Scales a polygon about its bounding-box centre (shape and proportions are
 * kept). The factor is limited so the area stays above the server minimum, the
 * extent below MAX_SIZE_M and every vertex inside the coordinate limit.
 */
export function scalePolygon(g: Polygon, factor: number): Polygon {
  const [cx, cy] = polygonCentre(g);
  const xs = g.points.map((p) => p[0]);
  const ys = g.points.map((p) => p[1]);
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const area = polygonArea(g.points);
  const minK = Math.max(Math.sqrt((MIN_POLYGON_AREA_M2 * 4) / Math.max(area, 1e-9)), 0.05);
  let maxK = extent > 0 ? Math.max(MAX_SIZE_M, extent) / extent : 1;
  const farthest = Math.max(
    ...g.points.map(([x, y]) => Math.max(Math.abs(x - cx), Math.abs(y - cy))),
  );
  if (farthest > 0) {
    maxK = Math.min(maxK, (COORD_LIMIT_M - Math.max(Math.abs(cx), Math.abs(cy))) / farthest);
  }
  const k = clamp(factor, Math.min(minK, maxK), Math.max(maxK, 1e-6));
  const points = g.points.map(([x, y]) => [cm(cx + (x - cx) * k), cm(cy + (y - cy) * k)] as XY);
  // Rounding a very small shape could collapse it; keep the original instead.
  return polygonArea(points) >= MIN_POLYGON_AREA_M2 ? { ...g, points } : g;
}

export function resizePolygonByHandle(g: Polygon, target: XY): Polygon {
  const c = polygonCentre(g);
  const h = polygonHandle(g);
  const d0 = Math.hypot(h[0] - c[0], h[1] - c[1]);
  if (d0 < 1e-6) return g;
  return scalePolygon(g, Math.hypot(target[0] - c[0], target[1] - c[1]) / d0);
}

/** Keyboard resize: grows (positive) or shrinks the object by `deltaM` of size. */
export function adjustSize(g: Geometry, deltaM: number): Geometry {
  switch (g.type) {
    case "point":
      return withRadius(g, (g.r ?? 0) + deltaM / 2);
    case "rect": {
      const w = clamp(g.w + deltaM, MIN_RECT_SIDE_M, Math.max(MAX_SIZE_M, g.w));
      const h = clamp(g.h + deltaM, MIN_RECT_SIDE_M, Math.max(MAX_SIZE_M, g.h));
      return fitRect({ ...g, w, h });
    }
    case "polygon": {
      const xs = g.points.map((p) => p[0]);
      const ys = g.points.map((p) => p[1]);
      const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      return scalePolygon(g, extent > 0 ? (extent + deltaM) / extent : 1);
    }
    default:
      return g;
  }
}

/** Structural equality of two geometries (plain JSON values). */
export function sameGeometry(a: Geometry, b: Geometry): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The `updateObject` patch for a gesture. A point whose only change is its
 * size is sent as `diameterM`, which the server applies to the locked row, so
 * a stale client position can never move it as a side effect.
 */
export function patchForChange(
  before: Geometry,
  after: Geometry,
): { geometry: Geometry } | { diameterM: number } | null {
  if (sameGeometry(before, after)) return null;
  if (before.type === "point" && after.type === "point" && after.r !== undefined) {
    if (before.x === after.x && before.y === after.y) {
      return { diameterM: cm(after.r * 2) };
    }
  }
  return { geometry: after };
}

/** Keyboard step for a key, in metres; null for keys that do not nudge. */
export function arrowDirection(key: string): XY | null {
  // Screen directions (x right, y down).
  switch (key) {
    case "ArrowLeft":
      return [-1, 0];
    case "ArrowRight":
      return [1, 0];
    case "ArrowUp":
      return [0, -1];
    case "ArrowDown":
      return [0, 1];
    default:
      return null;
  }
}

/** Short summary of the geometry's size for the card (kind-agnostic, unit-tagged). */
export type Dimensions =
  | { type: "diameter"; m: number }
  | { type: "size"; w: number; h: number }
  | { type: "area"; m2: number }
  | { type: "length"; m: number };

export function describeDimensions(g: Geometry): Dimensions | null {
  switch (g.type) {
    case "point":
      return g.r ? { type: "diameter", m: cm(g.r * 2) } : null;
    case "rect":
      return { type: "size", w: cm(g.w), h: cm(g.h) };
    case "polygon":
      return { type: "area", m2: Math.round(polygonArea(g.points) * 10) / 10 };
    case "line": {
      let len = 0;
      for (let i = 1; i < g.points.length; i++) {
        len += Math.hypot(g.points[i][0] - g.points[i - 1][0], g.points[i][1] - g.points[i - 1][1]);
      }
      return { type: "length", m: Math.round(len * 10) / 10 };
    }
    case "multipolygon":
      return null;
  }
}
