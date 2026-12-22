/**
 * Pure helpers behind the object page (`/objects/[objectId]`, V2-24): the
 * per-year harvest totals, month-window formatting and the vector mini map.
 * No I/O so all of it is unit-tested.
 */
import { toLocal, type GeoOrigin, type LngLat } from "@/lib/geo";
import { rectToRing } from "@/lib/lawn";
import { APP_TIME_ZONE } from "@/lib/dates";
import type { Geometry } from "@/lib/validation";

/* ------------------------------ harvest -------------------------------- */

export type HarvestYear = { year: number; kg: number };

function readKg(metrics: Record<string, unknown> | null | undefined): number | null {
  const raw = metrics?.harvestKg;
  // Number("") is 0, so a blank string must be rejected before converting.
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = typeof raw === "string" ? Number(raw.trim().replace(",", ".")) : raw;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
  return n;
}

function yearInAppZone(date: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" }).format(date),
  );
}

/**
 * Sums `metrics.harvestKg` per calendar year (app time zone), newest first.
 * Entries without a usable number add nothing, so years with no data are
 * simply absent.
 */
export function harvestByYear(
  entries: readonly { occurredAt: Date; metrics: Record<string, unknown> | null }[],
): HarvestYear[] {
  const totals = new Map<number, number>();
  for (const entry of entries) {
    const kg = readKg(entry.metrics);
    if (kg === null) continue;
    const year = yearInAppZone(entry.occurredAt);
    totals.set(year, (totals.get(year) ?? 0) + kg);
  }
  return [...totals.entries()]
    .map(([year, kg]) => ({ year, kg: Math.round(kg * 100) / 100 }))
    .sort((a, b) => b.year - a.year);
}

/* ------------------------------- facts --------------------------------- */

export type MonthWindow = { from: number; to: number };

/** Both ends must be real months; otherwise there is no window to show. */
export function monthWindow(from: number | null, to: number | null): MonthWindow | null {
  const ok = (m: number | null): m is number =>
    m !== null && Number.isInteger(m) && m >= 1 && m <= 12;
  return ok(from) && ok(to) ? { from, to } : null;
}

/** Reads the typed attributes defensively: the column is untyped jsonb. */
export function readAttributes(attributes: unknown): { variety?: string; plantedYear?: number } {
  if (!attributes || typeof attributes !== "object") return {};
  const a = attributes as Record<string, unknown>;
  return {
    ...(typeof a.variety === "string" && a.variety ? { variety: a.variety } : {}),
    ...(typeof a.plantedYear === "number" && Number.isInteger(a.plantedYear)
      ? { plantedYear: a.plantedYear }
      : {}),
  };
}

/** Crown diameter in whole-or-half metres from a point's radius; null when absent. */
export function crownDiameterM(geometry: Geometry, kind: string): number | null {
  if (kind !== "tree" && kind !== "bush" && kind !== "plant") return null;
  if (geometry.type !== "point" || !geometry.r || geometry.r <= 0) return null;
  return Math.round(geometry.r * 2 * 10) / 10;
}

/* ----------------------------- mini map -------------------------------- */

/** `open` paths are polylines (hedge, path): stroked, never filled. `width` is metres. */
export type SketchPath = { d: string; open?: boolean; width?: number };
export type Sketch = {
  /** `minX minY width height` in sketch units (metres, y flipped for SVG). */
  viewBox: string;
  boundary: SketchPath | null;
  /** Other objects stay faint context; omitted by the caller when too many. */
  context: SketchPath[];
  highlight: { paths: SketchPath[]; circle: { cx: number; cy: number; r: number } | null };
  /** Stroke widths scaled to the view so thin lines stay visible. */
  unit: number;
};

type XY = readonly [number, number];

/** Local metres (y north) -> SVG (y south). */
const flip = ([x, y]: XY): XY => [x, -y];

const ringPath = (pts: readonly XY[], close: boolean) =>
  pts.map((p, i) => `${i === 0 ? "M" : "L"}${round(p[0])} ${round(p[1])}`).join("") +
  (close ? "Z" : "");
const round = (n: number) => Math.round(n * 100) / 100;

export function shapePaths(g: Geometry): {
  paths: SketchPath[];
  circle: Sketch["highlight"]["circle"];
} {
  switch (g.type) {
    case "point":
      return { paths: [], circle: { cx: g.x, cy: -g.y, r: Math.max(g.r ?? 0.5, 0.25) } };
    case "rect":
      return {
        paths: [{ d: ringPath(rectToRing(g).map(flip), true) }],
        circle: null,
      };
    case "polygon":
      return { paths: [{ d: ringPath(g.points.map(flip), true) }], circle: null };
    case "line":
      return {
        paths: [{ d: ringPath(g.points.map(flip), false), open: true, width: g.width }],
        circle: null,
      };
    case "multipolygon":
      return {
        paths: g.polygons.map((poly) => ({
          d: [poly.outer, ...poly.holes].map((ring) => ringPath(ring.map(flip), true)).join(""),
        })),
        circle: null,
      };
  }
}

/** WGS84 boundary ring -> local metres. Coordinates never leave the server. */
export function boundaryToLocal(
  boundary: { coordinates: number[][][] } | null,
  origin: GeoOrigin | null,
): XY[] | null {
  const ring = boundary?.coordinates?.[0];
  if (!ring || !origin || ring.length < 3) return null;
  return ring.map((p) => toLocal([p[0], p[1]] as LngLat, origin));
}

const MAX_CONTEXT_OBJECTS = 60;
const MIN_SPAN_M = 6;

/**
 * Builds a self-contained SVG description of where the object sits: garden
 * boundary, faint neighbours, the object highlighted. This is the "vector
 * sketch" mini map: it needs no Maps JS, no API key and no network.
 */
export function buildSketch(input: {
  object: Geometry;
  boundary: readonly XY[] | null;
  others: readonly Geometry[];
}): Sketch {
  const hi = shapePaths(input.object);
  const context = input.others.slice(0, MAX_CONTEXT_OBJECTS).flatMap((g) => shapePaths(g).paths);

  const xs: number[] = [];
  const ys: number[] = [];
  const add = (p: XY) => {
    xs.push(p[0]);
    ys.push(p[1]);
  };
  input.boundary?.map(flip).forEach(add);
  collectBounds(input.object).forEach(add);

  let minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, MIN_SPAN_M);
  const spanY = Math.max(maxY - minY, MIN_SPAN_M);
  const span = Math.max(spanX, spanY);
  const pad = span * 0.08;
  minX = (minX + maxX) / 2 - spanX / 2 - pad;
  minY = (minY + maxY) / 2 - spanY / 2 - pad;

  return {
    viewBox: `${round(minX)} ${round(minY)} ${round(spanX + pad * 2)} ${round(spanY + pad * 2)}`,
    boundary: input.boundary ? { d: ringPath(input.boundary.map(flip), true) } : null,
    context,
    highlight: { paths: hi.paths, circle: hi.circle },
    unit: round(span / 100),
  };
}

function collectBounds(g: Geometry): XY[] {
  switch (g.type) {
    case "point": {
      const r = Math.max(g.r ?? 0.5, 0.25);
      return [
        [g.x - r, -g.y - r],
        [g.x + r, -g.y + r],
      ];
    }
    case "rect":
      return rectToRing(g).map(flip);
    case "polygon":
    case "line":
      return g.points.map(flip);
    case "multipolygon":
      return g.polygons.flatMap((p) => p.outer.map(flip));
  }
}
