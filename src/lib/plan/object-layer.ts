/**
 * Pure geometry-to-screen logic for the plan's object layer (V2-15, R2.3, §4).
 * No React, no Maps JS: the component only applies what this module computes.
 *
 * Key idea: local metres relate to the screen by ONE affine transform per
 * camera (centre, zoom, heading, box size), because the local frame is an
 * equirectangular projection around the garden origin and Web Mercator is
 * locally conformal. So 300 objects cost one matrix, not 300 projections, and
 * a camera change never needs a React re-render (the component writes four
 * CSS variables).
 *
 *   screen.x =  a * x - b * y + ox
 *   screen.y = -b * x - a * y + oy        (local is y-up/north, screen is y-down)
 *   a = s * cos(h),  b = s * sin(h),  s = pixels per metre,  h = map heading
 *
 * The map heading starts at `gardens.bearing_deg` (the shell passes it as the
 * initial heading), so rotation by bearing is the map's own; local data stays
 * true-north (see geo.ts).
 */
import { OBJECT_CATALOG, isObjectKind } from "@/lib/garden-objects";
import { EARTH_RADIUS_M, type GeoOrigin } from "@/lib/geo";
import { rectToRing } from "@/lib/lawn";
import { project, type Camera } from "@/lib/boundary/screen";
import type { PlantFamily, ObjectKind } from "@/db/schema";
import type { Geometry } from "@/lib/validation";

export interface PlanObject {
  id: string;
  kind: ObjectKind;
  name: string | null;
  geometry: Geometry;
  /** Beds only: plant family that colours the bed (explicit colour or dominant plant). */
  family: PlantFamily | null;
}

export interface ObjectCamera extends Camera {
  /** Map heading in degrees clockwise from north (0 = north up). */
  heading: number;
}

export interface ObjectTransform {
  /** Pixels per metre. */
  s: number;
  a: number;
  b: number;
  /** Screen position of the garden origin. */
  ox: number;
  oy: number;
}

const TILE_PX = 256;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Pixels per metre at `lat`, `zoom` (Web Mercator, 256px world at zoom 0). */
export function pixelsPerMetre(lat: number, zoom: number): number {
  return (TILE_PX * 2 ** zoom) / (2 * Math.PI * EARTH_RADIUS_M * Math.cos(toRad(lat)));
}

export function objectTransform(cam: ObjectCamera, origin: GeoOrigin): ObjectTransform {
  const s = pixelsPerMetre(origin.lat, cam.zoom);
  const h = toRad(cam.heading);
  const p = project(cam, [origin.lng, origin.lat]);
  // Rotate the origin's offset from the box centre by -heading (visual CCW).
  const dx = p.x - cam.width / 2;
  const dy = p.y - cam.height / 2;
  const cos = Math.cos(h);
  const sin = Math.sin(h);
  return {
    s,
    a: s * cos,
    b: s * sin,
    ox: cam.width / 2 + dx * cos + dy * sin,
    oy: cam.height / 2 - dx * sin + dy * cos,
  };
}

export function localToScreen(t: ObjectTransform, x: number, y: number): { x: number; y: number } {
  return { x: t.a * x - t.b * y + t.ox, y: -t.b * x - t.a * y + t.oy };
}

/** Inverse of {@link localToScreen}; used to turn a pointer position into metres. */
export function screenToLocal(t: ObjectTransform, px: number, py: number): [number, number] {
  const dx = px - t.ox;
  const dy = py - t.oy;
  const k = t.a * t.a + t.b * t.b;
  return [(t.a * dx - t.b * dy) / k, (-t.b * dx - t.a * dy) / k];
}

const css = (n: number) => String(Math.round(n * 1e9) / 1e9 + 0);

/**
 * CSS `matrix()` mapping LOCAL metres to screen px (y flip included). Applied
 * once to the SVG group and once to the container of point icons, so nothing
 * is positioned per item per camera change.
 */
export function cssMatrix(t: ObjectTransform): string {
  return `matrix(${css(t.a)}, ${css(-t.b)}, ${css(-t.b)}, ${css(-t.a)}, ${css(t.ox)}, ${css(t.oy)})`;
}

/**
 * The linear part of {@link cssMatrix} undone, so an element inside the
 * transformed container stays upright and screen-sized. The linear part L
 * satisfies L*L = s^2 * I, hence its inverse is L / s^2.
 */
export function uprightMatrix(t: ObjectTransform): string {
  const k = t.s * t.s;
  return `matrix(${css(t.a / k)}, ${css(-t.b / k)}, ${css(-t.b / k)}, ${css(-t.a / k)}, 0, 0)`;
}

export interface LocalBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The visible box in local metres, grown by `padPx` (icons and names overhang their anchor). */
export function viewBounds(
  t: ObjectTransform,
  width: number,
  height: number,
  padPx: number,
): LocalBounds {
  const corners = [
    screenToLocal(t, -padPx, -padPx),
    screenToLocal(t, width + padPx, -padPx),
    screenToLocal(t, width + padPx, height + padPx),
    screenToLocal(t, -padPx, height + padPx),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

export function inBounds(b: LocalBounds, x: number, y: number): boolean {
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

/* ------------------------------ ordering ---------------------------------- */

export type ShapeClass = "lawn" | "area" | "line" | "point";
const RANK: Record<ShapeClass, number> = { lawn: 0, area: 1, line: 2, point: 3 };

export function shapeClass(o: Pick<PlanObject, "kind" | "geometry">): ShapeClass {
  if (o.kind === "lawn" || o.geometry.type === "multipolygon") return "lawn";
  if (o.geometry.type === "point") return "point";
  if (o.geometry.type === "line") return "line";
  return "area";
}

/**
 * Painting order, bottom to top: lawn, areas, lines, points. Within a class,
 * bigger areas go first so a small bed inside a big patch stays visible and
 * tappable. Stable for equal keys; does not mutate the input.
 */
export function sortForRender(objects: readonly PlanObject[]): PlanObject[] {
  return objects
    .map((o, i) => ({ o, i, r: RANK[shapeClass(o)], area: shapeArea(o.geometry) }))
    .sort((p, q) => p.r - q.r || q.area - p.area || p.i - q.i)
    .map((e) => e.o);
}

function ringArea(points: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function shapeArea(g: Geometry): number {
  switch (g.type) {
    case "rect":
      return g.w * g.h;
    case "polygon":
      return ringArea(g.points);
    case "multipolygon":
      return g.polygons.reduce(
        (s, p) => s + ringArea(p.outer) - p.holes.reduce((h, r) => h + ringArea(r), 0),
        0,
      );
    default:
      return 0;
  }
}

/* ------------------------------ drawing ----------------------------------- */

const fmt = (n: number) => String(Math.round(n * 1e4) / 1e4);
const ringPath = (pts: readonly (readonly [number, number])[], close = true) =>
  pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${fmt(x)} ${fmt(y)}`).join("") + (close ? "Z" : "");

/**
 * SVG path in LOCAL metres (the layer's group applies the matrix, including the
 * y flip), or null for a point. Rects go through `rectToRing`, the single
 * rect-to-polygon implementation, so rotation matches the lawn derivation.
 */
export function geometryPath(g: Geometry): string | null {
  switch (g.type) {
    case "point":
      return null;
    case "rect":
      return ringPath(rectToRing(g) as [number, number][]);
    case "polygon":
      return ringPath(g.points);
    case "line":
      return ringPath(g.points, false);
    case "multipolygon":
      return g.polygons.map((p) => [p.outer, ...p.holes].map((r) => ringPath(r)).join("")).join("");
  }
}

/** Default drawn radius (m) of a point; matches the catalog's one-tap radius. */
export function pointRadius(kind: ObjectKind, g: Extract<Geometry, { type: "point" }>): number {
  const def = OBJECT_CATALOG[kind] as { defaultRadius?: number };
  return g.r ?? def.defaultRadius ?? 0.5;
}

/** Line width in metres when the object does not carry one. */
export function lineWidth(kind: ObjectKind, g: Extract<Geometry, { type: "line" }>): number {
  return g.width ?? (kind === "hedge" ? 0.6 : 1);
}

/** Where a name or focus ring is anchored, in local metres. */
export function labelAnchor(g: Geometry): [number, number] {
  switch (g.type) {
    case "point":
    case "rect":
      return [g.x, g.y];
    case "polygon":
      return interiorPoint(g.points);
    case "line": {
      const mid = g.points[Math.floor((g.points.length - 1) / 2)];
      const next = g.points[Math.floor((g.points.length - 1) / 2) + 1] ?? mid;
      return [(mid[0] + next[0]) / 2, (mid[1] + next[1]) / 2];
    }
    case "multipolygon": {
      // The largest piece, so the name sits on grass and not in a sliver.
      const net = (p: (typeof g.polygons)[number]) =>
        ringArea(p.outer) - p.holes.reduce((m, r) => m + ringArea(r), 0);
      const biggest = [...g.polygons].sort((p, q) => net(q) - net(p))[0];
      return interiorPoint(biggest.outer, biggest.holes);
    }
  }
}

type Ring = readonly (readonly [number, number])[];

/**
 * A point inside the shape (outer ring minus holes) for names and focus
 * anchors. The bbox centre when it is on the shape (the common, cheap case);
 * otherwise the middle of the widest horizontal run found by scanning the
 * shape at several heights. Scanning (even-odd over every ring) respects holes
 * and still finds slivers, where a coarse grid sample would miss them.
 */
export function interiorPoint(outer: Ring, holes: readonly Ring[] = []): [number, number] {
  const c = bboxCentre(outer);
  const onShape = (x: number, y: number) =>
    pointInRing(x, y, outer) && !holes.some((h) => pointInRing(x, y, h));
  if (onShape(c[0], c[1])) return c;

  const rings = [outer, ...holes];
  const ys = outer.map((p) => p[1]);
  const y0 = Math.min(...ys);
  const h = Math.max(...ys) - y0;
  let best: [number, number] = c;
  let bestW = -1;
  const LEVELS = 24;
  for (let i = 0; i <= LEVELS; i++) {
    // Offset by a hair so a scanline never runs exactly through a vertex row.
    const y = y0 + h * ((i + 0.5) / (LEVELS + 1));
    const xs: number[] = [];
    for (const ring of rings) {
      for (let k = 0; k < ring.length; k++) {
        const [x1, y1] = ring[k];
        const [x2, y2] = ring[(k + 1) % ring.length];
        if (y1 > y !== y2 > y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      if (w > bestW) {
        bestW = w;
        best = [(xs[k] + xs[k + 1]) / 2, y];
      }
    }
  }
  return best;
}

function bboxCentre(points: readonly (readonly [number, number])[]): [number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/* ------------------------------ hit testing ------------------------------- */

function pointInRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(
  px: number,
  py: number,
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/**
 * Whether local point `(x, y)` is on the object. `tolM` is the finger slop in
 * metres (pass `22 / pixelsPerMetre`), applied to lines and points so thin or
 * tiny objects stay tappable.
 */
export function containsPoint(o: PlanObject, x: number, y: number, tolM: number): boolean {
  const g = o.geometry;
  switch (g.type) {
    case "point":
      return Math.hypot(x - g.x, y - g.y) <= Math.max(pointRadius(o.kind, g), tolM);
    case "rect":
      return pointInRing(x, y, rectToRing(g) as [number, number][]);
    case "polygon":
      return pointInRing(x, y, g.points);
    case "line": {
      const reach = Math.max(lineWidth(o.kind, g) / 2, tolM);
      for (let i = 1; i < g.points.length; i++) {
        if (distToSegment(x, y, g.points[i - 1], g.points[i]) <= reach) return true;
      }
      return false;
    }
    case "multipolygon":
      return g.polygons.some(
        (p) => pointInRing(x, y, p.outer) && !p.holes.some((h) => pointInRing(x, y, h)),
      );
  }
}

/**
 * How far (metres) a tap may miss an area and still select it, so the area's
 * effective target is at least `minTargetM` across (pass `44 / pixelsPerMetre`).
 * Growing the shape by `r` on every side widens its narrow side by `2r`, so the
 * reach is half the shortfall. Zero for anything that is not a plain area
 * (lines and points carry their own finger slop; the lawn is a backdrop) and for
 * areas already big enough, so large beds behave exactly as before.
 */
export function areaHitReach(o: PlanObject, minTargetM: number): number {
  const g = o.geometry;
  if (shapeClass(o) !== "area" || minTargetM <= 0) return 0;
  let narrow: number;
  if (g.type === "rect") narrow = Math.min(g.w, g.h);
  else if (g.type === "polygon") {
    const xs = g.points.map((p) => p[0]);
    const ys = g.points.map((p) => p[1]);
    narrow = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  } else return 0;
  return Math.max(0, (minTargetM - narrow) / 2);
}

/** Distance from a point to the outline of a plain area; Infinity for other shapes. */
function distToOutline(g: Geometry, x: number, y: number): number {
  const ring: Ring | null =
    g.type === "rect" ? rectToRing(g) : g.type === "polygon" ? g.points : null;
  if (!ring) return Infinity;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    best = Math.min(best, distToSegment(x, y, a as [number, number], b as [number, number]));
  }
  return best;
}

/**
 * Top-most object under the point (reverse paint order), or null.
 *
 * `minTargetM` (optional) enlarges small plain areas into an invisible halo so a
 * bed that is a few pixels across at fit zoom is still a 44px target. The halo
 * is purely a fallback: a tap that lands on any real shape other than the lawn
 * backdrop (a point, a line, a neighbouring bed) keeps that shape, and the lawn
 * only wins when no halo claims the tap. Of several halos the nearest outline wins.
 * Nothing here touches the DOM, so panning over empty background is unaffected.
 */
export function hitTestObjects(
  objects: readonly PlanObject[],
  x: number,
  y: number,
  tolM: number,
  minTargetM = 0,
): PlanObject | null {
  const sorted = sortForRender(objects);
  let exact: PlanObject | null = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (containsPoint(sorted[i], x, y, tolM)) {
      exact = sorted[i];
      break;
    }
  }
  if (exact && shapeClass(exact) !== "lawn") return exact;
  if (minTargetM > 0) {
    let halo: PlanObject | null = null;
    let haloDist = Infinity;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const reach = areaHitReach(sorted[i], minTargetM);
      if (reach <= 0) continue;
      const d = distToOutline(sorted[i].geometry, x, y);
      if (d <= reach && d < haloDist) {
        halo = sorted[i];
        haloDist = d;
      }
    }
    if (halo) return halo;
  }
  return exact;
}

/** Narrowing for rows read from the database; unknown kinds are dropped. */
export function isDrawableKind(kind: unknown): kind is ObjectKind {
  return isObjectKind(kind);
}
