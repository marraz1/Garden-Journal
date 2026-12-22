/**
 * Geometry helpers for the map-based garden plan (V2).
 *
 * Pure functions, no I/O. Boundaries are GeoJSON-style WGS84 rings of
 * `[lng, lat]` pairs. The plan itself is stored in local metres relative to a
 * garden origin (`gardens.origin_lat` / `origin_lng`).
 *
 * Local coordinate convention: `[x, y]` where x is metres EAST and y is metres
 * NORTH of the origin (a right-handed, y-up frame). Local coordinates are
 * always true north-aligned; `gardens.bearing_deg` (plan rotation) is a
 * presentation concern and is deliberately NOT applied here.
 *
 * Projection: equirectangular on a sphere of the mean Earth radius (the same
 * radius `@turf/area` uses). It is exactly invertible, and for a garden-sized
 * extent (well under a few km) the distortion is millimetres. Area is NOT
 * derived from the local projection; it is geodesic via `@turf/area`.
 * Longitude differences are wrapped into [-180, 180], so gardens next to the
 * antimeridian work.
 *
 * Untrusted input: `validateBoundary` is the ONLY entry point that checks its
 * input (finite, in range, origin away from the poles). `toLocal`, `toLngLat`,
 * `ringAreaM2`, `ringPerimeterM` and `isSelfIntersecting` assume finite,
 * in-range values and return garbage (NaN) otherwise.
 */
import area from "@turf/area";

/** Mean Earth radius in metres (matches @turf/helpers `earthRadius`). */
export const EARTH_RADIUS_M = 6371008.8;

/** Origins closer to a pole than this are rejected (cos(lat) -> 0). */
export const MAX_ORIGIN_LAT = 89.9;

/** Below this a boundary is reported as too small (m²). */
export const MIN_BOUNDARY_AREA_M2 = 1;

/** `[lng, lat]` in degrees (GeoJSON order). */
export type LngLat = readonly [lng: number, lat: number];
/** `[x east, y north]` in metres from the garden origin. */
export type LocalPoint = readonly [x: number, y: number];
/** Garden origin in degrees. */
export type GeoOrigin = { lat: number; lng: number };

/** Maps to `errors.boundaryInvalid` / `errors.boundaryTooSmall`. */
export type BoundaryError = "invalid" | "tooSmall";

export type BoundaryMetrics = {
  /** Geodesic area in m². */
  areaM2: number;
  /** Perimeter in metres (local planar distance, closing edge included). */
  perimeterM: number;
  /** Distinct corners (closing duplicate excluded). */
  corners: number;
};

export type BoundaryValidation =
  ({ ok: true } & BoundaryMetrics) | { ok: false; error: BoundaryError };

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Wraps a longitude difference into [-180, 180]. */
const wrapDelta = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** WGS84 `[lng, lat]` -> local metres `[x east, y north]` from `origin`. */
export function toLocal(point: LngLat, origin: GeoOrigin): LocalPoint {
  const [lng, lat] = point;
  const x = EARTH_RADIUS_M * toRad(wrapDelta(lng - origin.lng)) * Math.cos(toRad(origin.lat));
  const y = EARTH_RADIUS_M * toRad(lat - origin.lat);
  return [x, y];
}

/** Local metres `[x east, y north]` -> WGS84 `[lng, lat]`. Inverse of {@link toLocal}. */
export function toLngLat(point: LocalPoint, origin: GeoOrigin): LngLat {
  const [x, y] = point;
  const lat = origin.lat + toDeg(y / EARTH_RADIUS_M);
  const lng = wrapDelta(origin.lng + toDeg(x / (EARTH_RADIUS_M * Math.cos(toRad(origin.lat)))));
  return [lng, lat];
}

/** Drops the closing point of a GeoJSON ring (if present) and consecutive duplicates. */
function openRing<T extends readonly number[]>(ring: readonly T[]): T[] {
  const pts: T[] = [];
  for (const p of ring) {
    const prev = pts[pts.length - 1];
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) pts.push(p);
  }
  if (pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) pts.pop();
  }
  return pts;
}

/** Geodesic area (m²) of a WGS84 ring. Accepts open or closed rings. */
export function ringAreaM2(ring: readonly LngLat[]): number {
  const pts = openRing(ring);
  if (pts.length < 3) return 0;
  // Unwrap longitudes relative to the first corner so a ring straddling the
  // antimeridian is not treated as spanning the whole globe.
  const base = pts[0][0];
  const closed = [...pts, pts[0]].map((p) => [base + wrapDelta(p[0] - base), p[1]]);
  return area({ type: "Polygon", coordinates: [closed] });
}

/** Perimeter in metres of a WGS84 ring (closing edge included). */
export function ringPerimeterM(ring: readonly LngLat[], origin: GeoOrigin): number {
  const pts = openRing(ring).map((p) => toLocal(p, origin));
  if (pts.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

function orient(a: LocalPoint, b: LocalPoint, c: LocalPoint): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function onSegment(a: LocalPoint, b: LocalPoint, p: LocalPoint): boolean {
  return (
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1])
  );
}

/** True when closed segments a-b and c-d share any point (touching counts). */
function segmentsIntersect(a: LocalPoint, b: LocalPoint, c: LocalPoint, d: LocalPoint): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && onSegment(a, b, c)) ||
    (o2 === 0 && onSegment(a, b, d)) ||
    (o3 === 0 && onSegment(c, d, a)) ||
    (o4 === 0 && onSegment(c, d, b))
  );
}

/**
 * True when a ring is not simple: two non-adjacent edges cross or touch, or two
 * adjacent edges fold back over each other. O(n²), fine for hand-drawn
 * boundaries (tens of corners). Works on local metres to avoid degree skew.
 */
export function isSelfIntersecting(ring: readonly LngLat[], origin: GeoOrigin): boolean {
  return isSimpleRingViolated(openRing(ring).map((p) => toLocal(p, origin)));
}

/**
 * {@link isSelfIntersecting} for corners already in local metres (the plan
 * editor works in them), open ring (no repeated closing point). Same rules.
 */
export function isLocalRingSelfIntersecting(points: readonly LocalPoint[]): boolean {
  return isSimpleRingViolated(points);
}

function isSimpleRingViolated(pts: readonly LocalPoint[]): boolean {
  const n = pts.length;
  if (n < 4) {
    // A triangle cannot self-intersect unless its corners are collinear.
    return n === 3 && orient(pts[0], pts[1], pts[2]) === 0;
  }
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      const c = pts[j];
      const d = pts[(j + 1) % n];
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) {
        // Edges share one vertex; they only conflict if collinear and overlapping.
        const shared = j === i + 1 ? b : a;
        const farA = j === i + 1 ? a : b;
        const farC = j === i + 1 ? d : c;
        if (orient(farA, shared, farC) === 0) {
          const dot =
            (farA[0] - shared[0]) * (farC[0] - shared[0]) +
            (farA[1] - shared[1]) * (farC[1] - shared[1]);
          if (dot > 0) return true;
        }
      } else if (segmentsIntersect(a, b, c, d)) {
        return true;
      }
    }
  }
  return false;
}

/** True when every corner lies on one line (zero area), within 1 mm. */
function allCollinear(pts: readonly LocalPoint[]): boolean {
  const a = pts[0];
  let far = a;
  let best = 0;
  for (const p of pts) {
    const d = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > best) {
      best = d;
      far = p;
    }
  }
  if (best === 0) return true;
  return pts.every(
    (p) =>
      Math.abs((far[0] - a[0]) * (p[1] - a[1]) - (far[1] - a[1]) * (p[0] - a[0])) / best < 0.001,
  );
}

const validPoint = (p: LngLat) =>
  Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90 && Math.abs(p[0]) <= 180;

/**
 * Validates a boundary ring and, when valid, returns its metrics. This is the
 * entry point for untrusted input.
 *
 * Check order:
 *  1. non-finite / out-of-range origin or coordinates -> "invalid"
 *  2. fewer than 3 distinct corners -> "tooSmall"
 *  3. all corners collinear (zero area) -> "tooSmall"
 *  4. self-intersection -> "invalid" (before the area check, because a bow-tie
 *     can have a near-zero signed area)
 *  5. area below MIN_BOUNDARY_AREA_M2 -> "tooSmall"
 *  6. non-finite results -> "invalid"
 */
export function validateBoundary(ring: readonly LngLat[], origin: GeoOrigin): BoundaryValidation {
  if (
    !Number.isFinite(origin.lat) ||
    !Number.isFinite(origin.lng) ||
    Math.abs(origin.lat) > MAX_ORIGIN_LAT ||
    Math.abs(origin.lng) > 180 ||
    !ring.every(validPoint)
  ) {
    return { ok: false, error: "invalid" };
  }
  const open = openRing(ring);
  if (open.length < 3) return { ok: false, error: "tooSmall" };
  if (allCollinear(open.map((p) => toLocal(p, origin)))) return { ok: false, error: "tooSmall" };
  if (isSelfIntersecting(ring, origin)) return { ok: false, error: "invalid" };
  const areaM2 = ringAreaM2(ring);
  const perimeterM = ringPerimeterM(ring, origin);
  if (!Number.isFinite(areaM2) || !Number.isFinite(perimeterM)) {
    return { ok: false, error: "invalid" };
  }
  if (areaM2 < MIN_BOUNDARY_AREA_M2) return { ok: false, error: "tooSmall" };
  return { ok: true, areaM2, perimeterM, corners: open.length };
}
