/**
 * Lawn derivation for the map-based garden plan (V2, requirements R4.5 / §6).
 *
 * lawn = garden boundary minus every area object (bed, patch, greenhouse,
 * building, water, `other` drawn as a polygon). Pure function: no DB, no UI.
 * Persisting the result in the same transaction as the object change is a
 * later story.
 *
 * Coordinates: local metres `[x east, y north]` from the garden origin, exactly
 * the frame of `src/lib/geo.ts`. The boundary is stored as WGS84, so callers
 * convert it first: `ring.map((p) => toLocal(p, origin))`.
 *
 * Rect convention (the spec does not pin it down, so it is fixed here and the
 * editor must match): `x, y` is the rectangle CENTRE, `w` extends along the
 * local x axis and `h` along y before rotation, and `rot` is degrees
 * COUNTER-CLOCKWISE (the standard direction in this y-up frame) about the
 * centre.
 *
 * Area: planar shoelace in local metres, holes subtracted. The local frame is
 * an equirectangular projection scaled by cos(origin lat), so area distortion
 * for a garden-sized extent is far below the +-1 % that `ringAreaM2` (geodesic)
 * is held to; the two agree to well under that for plots of up to a few
 * hundred metres.
 *
 * Robustness: a single bad object never throws or poisons the lawn; it is
 * skipped and reported in `skipped`. A bad boundary yields an empty lawn with
 * `invalidBoundary: true`.
 */
import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from "polygon-clipping";
import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import type { LocalPoint } from "@/lib/geo";
import type { Geometry } from "@/lib/validation";

/**
 * Pieces of the RESULT (lawn outer rings and holes) below this area are
 * dropped as clipping slivers: 1 mm². It is applied only to results, never to
 * input objects. The smallest valid object is 0.01 x 0.01 m = 1e-4 m² (see
 * validation.ts), so the threshold sits two orders of magnitude below it: a
 * minimum-size object still leaves its hole in the lawn, while float noise
 * (typically < 1e-9 m²) is removed.
 */
export const MIN_LAWN_PIECE_AREA_M2 = 1e-6;

/**
 * Input vertices are rounded to this grid (1e-9 m) before clipping.
 * polygon-clipping throws on near-coincident edges, which float noise from
 * rotations creates (cos 90 deg = 6e-17); snapping makes them exactly equal.
 */
const SNAP_M = 1e-9;
const snap = (v: number) => Math.round(v / SNAP_M) * SNAP_M;
const snapPoint = (x: number, y: number): [number, number] => [snap(x), snap(y)];

export type LawnObject = { id?: string; kind: ObjectKind; geometry: Geometry };

export type LawnSkipReason =
  "invalidGeometry" | "unknownKind" | "geometryNotAllowedForKind" | "clipFailed";

export type LawnResult = {
  /**
   * GeoJSON-like MultiPolygon in local metres: `[polygon][ring][point]`; ring 0
   * is the outer ring, the rest are holes; rings are closed. Empty when the
   * lawn is empty.
   */
  polygons: MultiPolygon;
  /** Lawn area in m² (holes excluded); 0 when empty. */
  areaM2: number;
  /** True when the boundary was unusable (then the lawn is empty). */
  invalidBoundary: boolean;
  /** Objects that should have cut the lawn but did not: unusable data, or `clipFailed` when the clipping library failed on valid input (not the user's fault). */
  skipped: { index: number; id?: string; reason: LawnSkipReason }[];
};

const isFiniteNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const isPoint = (p: unknown): p is readonly [number, number] =>
  Array.isArray(p) && p.length === 2 && isFiniteNum(p[0]) && isFiniteNum(p[1]);

/** Signed-area-free shoelace: absolute area of one ring (open or closed). */
export function ringArea(ring: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

/** Area of a polygon with holes (outer minus holes). */
function polygonAreaWithHoles(poly: Polygon): number {
  const [outer, ...holes] = poly;
  return ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0);
}

/**
 * Corners of a rect geometry as a closed-free ring (4 points, counter-
 * clockwise before any mirroring). THE shared rect-to-polygon implementation:
 * editor, hit-testing, rendering and migration code must use this, not their
 * own trigonometry.
 *
 * Convention: `x, y` is the rect CENTRE; `w` spans the local x axis (east) and
 * `h` the local y axis (north) before rotation; `rot` is degrees
 * COUNTER-CLOCKWISE in the y-up local frame, about the centre. Screen/map
 * overlays are y-down (rotation appears clockwise), so they must convert.
 * Multiples of 90 deg use exact sin/cos and corners are snapped to 1e-9 m.
 */
export function rectToRing(g: Extract<Geometry, { type: "rect" }>): Ring {
  const turns = g.rot / 90;
  let cos: number;
  let sin: number;
  if (Number.isInteger(turns)) {
    const q = ((turns % 4) + 4) % 4;
    cos = [1, 0, -1, 0][q];
    sin = [0, 1, 0, -1][q];
  } else {
    const rad = (g.rot * Math.PI) / 180;
    cos = Math.cos(rad);
    sin = Math.sin(rad);
  }
  const hw = g.w / 2;
  const hh = g.h / 2;
  return (
    [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ] as const
  ).map(([dx, dy]) => snapPoint(g.x + dx * cos - dy * sin, g.y + dx * sin + dy * cos));
}

/** Ring of an area geometry, or null when unusable. */
function areaRing(g: Geometry): Ring | null {
  if (g.type === "rect") {
    if (![g.x, g.y, g.w, g.h, g.rot].every(isFiniteNum) || g.w <= 0 || g.h <= 0) return null;
    return rectToRing(g);
  }
  if (g.type === "polygon") {
    if (!Array.isArray(g.points) || g.points.length < 3 || !g.points.every(isPoint)) return null;
    const ring = g.points.map(([x, y]) => snapPoint(x, y));
    return ringArea(ring) > 0 ? ring : null;
  }
  return null;
}

/**
 * Computes the lawn. `boundary` is the garden ring in local metres (open or
 * closed, any winding). Objects of kinds/geometries that do not occupy area
 * (tree, bush, plant, path, hedge, point `other`) and the derived `lawn` kind
 * are ignored without being reported.
 */
export function computeLawn(
  boundary: readonly LocalPoint[],
  objects: readonly LawnObject[],
): LawnResult {
  const empty = (invalidBoundary: boolean, skipped: LawnResult["skipped"] = []): LawnResult => ({
    polygons: [],
    areaM2: 0,
    invalidBoundary,
    skipped,
  });

  if (!Array.isArray(boundary) || boundary.length < 3 || !boundary.every(isPoint)) {
    return empty(true);
  }
  const boundaryRing: Ring = boundary.map(([x, y]) => snapPoint(x, y));
  if (ringArea(boundaryRing) <= 0) return empty(true);

  const skipped: LawnResult["skipped"] = [];
  const cutters: Polygon[] = [];
  const cutterSource: { index: number; id?: string }[] = [];

  objects.forEach((obj, index) => {
    if (obj.kind === "lawn") return;
    const def = (OBJECT_CATALOG as Record<string, (typeof OBJECT_CATALOG)[ObjectKind]>)[obj.kind];
    const type = obj.geometry?.type;
    if (type !== "rect" && type !== "polygon") {
      // Points and lines never cut the lawn (also covers malformed input).
      if (!def && type !== "point" && type !== "line") {
        skipped.push({ index, id: obj.id, reason: "unknownKind" });
      }
      return;
    }
    if (!def) {
      skipped.push({ index, id: obj.id, reason: "unknownKind" });
      return;
    }
    if (!(def.geometry as readonly string[]).includes(type)) {
      skipped.push({ index, id: obj.id, reason: "geometryNotAllowedForKind" });
      return;
    }
    const ring = areaRing(obj.geometry);
    if (!ring) {
      skipped.push({ index, id: obj.id, reason: "invalidGeometry" });
      return;
    }
    cutters.push([ring]);
    cutterSource.push({ index, id: obj.id });
  });

  let result: MultiPolygon;
  try {
    // One difference against all cutters: polygon-clipping unions overlapping
    // clips internally, so shared area is subtracted once.
    result = polygonClipping.difference([boundaryRing], ...cutters);
  } catch {
    // A pathological (e.g. near-degenerate self-touching) input can make the
    // sweep line bail out. Fall back to cutting one at a time, dropping
    // whichever object breaks it rather than failing the whole lawn.
    result = [[boundaryRing]];
    cutters.forEach((c, i) => {
      try {
        result = polygonClipping.difference(result, c);
      } catch {
        skipped.push({ ...cutterSource[i], reason: "clipFailed" });
      }
    });
  }

  const polygons: MultiPolygon = [];
  for (const poly of result) {
    const [outer, ...holes] = poly;
    if (ringArea(outer) < MIN_LAWN_PIECE_AREA_M2) continue;
    const keptHoles = holes.filter((h) => ringArea(h) >= MIN_LAWN_PIECE_AREA_M2);
    const cleaned: Polygon = [outer, ...keptHoles];
    if (polygonAreaWithHoles(cleaned) >= MIN_LAWN_PIECE_AREA_M2) polygons.push(cleaned);
  }

  const areaM2 = polygons.reduce((s, p) => s + polygonAreaWithHoles(p), 0);
  return { polygons, areaM2, invalidBoundary: false, skipped };
}
