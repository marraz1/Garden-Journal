/**
 * Pure geometry for the boundary editor (R1.2, R1.3): screen <-> lng/lat,
 * the default rectangle, handle hit-testing, add/remove/move of corners and
 * the loupe placement. No React, no Maps JS, so all of it is unit-tested.
 *
 * The projection is Web Mercator with Google's 256px world tile at zoom 0,
 * which is exactly what a north-up, untilted Google map draws. The editor
 * therefore needs only the map's centre and zoom, not the Maps projection
 * object, and works the same in tests.
 *
 * Rings here are OPEN (no repeated closing point) arrays of `[lng, lat]`.
 */
import type { LngLat } from "@/lib/geo";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";

export interface Pt {
  x: number;
  y: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/** The visible map: centre and zoom plus the size of the box it fills. */
export interface Camera extends Viewport {
  center: { lat: number; lng: number };
  zoom: number;
}

const TILE_PX = 256;
/** Mercator is undefined at the poles; Google clips at about this latitude. */
const MAX_LAT = 85.0511287798;

export const MIN_CORNERS = 3;
/** Handles are 44px touch targets; hit radius is half of that. */
export const HANDLE_SIZE_PX = 44;
export const HIT_RADIUS_PX = HANDLE_SIZE_PX / 2;
/** A "+" is hidden when its edge is too short to keep it clear of both corners. */
export const MIN_EDGE_FOR_MIDPOINT_PX = HANDLE_SIZE_PX + 20;
export const LONG_PRESS_MS = 500;
/** Finger jitter allowed during a long press / tap before it becomes a drag. */
export const MOVE_SLOP_PX = 10;
export const KEY_STEP_PX = 4;
export const KEY_STEP_BIG_PX = 16;

const worldSize = (zoom: number) => TILE_PX * 2 ** zoom;
const clampLat = (lat: number) => Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

const mercY = (lat: number) => {
  const s = Math.sin((clampLat(lat) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const invMercY = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** `[lng, lat]` -> pixel inside the map box (origin top-left). */
export function project(cam: Camera, [lng, lat]: LngLat): Pt {
  const w = worldSize(cam.zoom);
  return {
    x: cam.width / 2 + (wrap180(lng - cam.center.lng) / 360) * w,
    y: cam.height / 2 + (mercY(lat) - mercY(cam.center.lat)) * w,
  };
}

/** Pixel inside the map box -> `[lng, lat]`. Inverse of {@link project}. */
export function unproject(cam: Camera, p: Pt): LngLat {
  const w = worldSize(cam.zoom);
  const lng = wrap180(cam.center.lng + ((p.x - cam.width / 2) / w) * 360);
  const lat = invMercY(mercY(cam.center.lat) + (p.y - cam.height / 2) / w);
  return [lng, lat];
}

/**
 * R1.2: the starting boundary, a rectangle centred in the visible map. Sized
 * as a share of the box and kept clear of the attribution strip. Clockwise
 * from top-left (screen space), so the ring is never degenerate.
 */
export function defaultRectangle(
  cam: Camera,
  opts: { widthShare?: number; heightShare?: number } = {},
): LngLat[] {
  const { widthShare = 0.6, heightShare = 0.4 } = opts;
  const halfW = (cam.width * widthShare) / 2;
  const halfH = (Math.min(cam.height, cam.height - MAP_ATTRIBUTION_SAFE_PX) * heightShare) / 2;
  const cx = cam.width / 2;
  const cy = cam.height / 2;
  return [
    unproject(cam, { x: cx - halfW, y: cy - halfH }),
    unproject(cam, { x: cx + halfW, y: cy - halfH }),
    unproject(cam, { x: cx + halfW, y: cy + halfH }),
    unproject(cam, { x: cx - halfW, y: cy + halfH }),
  ];
}

export function projectRing(cam: Camera, ring: readonly LngLat[]): Pt[] {
  return ring.map((p) => project(cam, p));
}

/** Midpoint of each edge `i -> i+1` (the last edge closes the ring). */
export function edgeMidpoints(pts: readonly Pt[]): Pt[] {
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
}

export function edgeLength(pts: readonly Pt[], i: number): number {
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Whether edge `i` is long enough on screen to offer a "+" without overlapping its corners. */
export function midpointVisible(pts: readonly Pt[], i: number): boolean {
  return edgeLength(pts, i) >= MIN_EDGE_FOR_MIDPOINT_PX;
}

/** The handle is a 44px square button, so its whole square is the target (no dead corners). */
const inSquare = (c: Pt, p: Pt, half: number) =>
  Math.abs(c.x - p.x) <= half && Math.abs(c.y - p.y) <= half;

export type HandleHit = { kind: "corner"; index: number } | { kind: "mid"; index: number };

/**
 * Which handle a pointer at `p` grabs: anything inside a handle's square (`radius` = half its side). Corners win over "+" handles when both
 * are in reach (so a corner near an edge midpoint stays draggable); within a
 * kind the nearest wins. Hidden "+" handles are never hit.
 */
export function hitTest(
  pts: readonly Pt[],
  p: Pt,
  radius: number = HIT_RADIUS_PX,
): HandleHit | null {
  let best: HandleHit | null = null;
  let bestD = Infinity;
  pts.forEach((c, index) => {
    if (!inSquare(c, p, radius)) return;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bestD) {
      best = { kind: "corner", index };
      bestD = d;
    }
  });
  if (best) return best;
  const mids = edgeMidpoints(pts);
  mids.forEach((m, index) => {
    if (!midpointVisible(pts, index)) return;
    if (!inSquare(m, p, radius)) return;
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d < bestD) {
      best = { kind: "mid", index };
      bestD = d;
    }
  });
  return best;
}

export type RemoveResult = { ok: true; ring: LngLat[] } | { ok: false; reason: "minCorners" };

/** R1.2: removal is refused while only {@link MIN_CORNERS} corners remain. */
export function removeCorner(ring: readonly LngLat[], index: number): RemoveResult {
  if (ring.length <= MIN_CORNERS || index < 0 || index >= ring.length) {
    return { ok: false, reason: "minCorners" };
  }
  return { ok: true, ring: ring.filter((_, i) => i !== index) };
}

/** Inserts `point` as a new corner after corner `afterIndex`. */
export function insertCorner(ring: readonly LngLat[], afterIndex: number, point: LngLat): LngLat[] {
  const out = ring.slice();
  out.splice(afterIndex + 1, 0, point);
  return out;
}

export function moveCorner(ring: readonly LngLat[], index: number, point: LngLat): LngLat[] {
  return ring.map((p, i) => (i === index ? point : p));
}

/** Keeps a dragged point inside the map box and out of the attribution strip. */
export function clampToMap(cam: Viewport, p: Pt): Pt {
  const maxY = Math.max(0, cam.height - MAP_ATTRIBUTION_SAFE_PX);
  return {
    x: Math.min(cam.width, Math.max(0, p.x)),
    y: Math.min(maxY, Math.max(0, p.y)),
  };
}

/** Keyboard move: shifts a corner by `dx,dy` screen pixels. */
export function nudgeCorner(
  ring: readonly LngLat[],
  index: number,
  dx: number,
  dy: number,
  cam: Camera,
): LngLat[] {
  const cur = project(cam, ring[index]);
  return moveCorner(ring, index, unproject(cam, clampToMap(cam, { x: cur.x + dx, y: cur.y + dy })));
}

export function exceedsSlop(from: Pt, to: Pt, slop: number = MOVE_SLOP_PX): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > slop;
}

export const LOUPE_SIZE_PX = 112;
/** Magnification: each step is 2x, so +2 shows the point at 4x. */
export const LOUPE_ZOOM_DELTA = 2;
const LOUPE_MAX_ZOOM = 21;
const LOUPE_MARGIN_PX = 8;
const LOUPE_FINGER_CLEARANCE_PX = 28;

export function loupeZoom(zoom: number): number {
  return Math.min(LOUPE_MAX_ZOOM, zoom + LOUPE_ZOOM_DELTA);
}

/**
 * Centre of the loupe for a finger at `finger`. It prefers sitting above the
 * finger (so the hand does not hide it), then to the left/right, then below,
 * and is always clamped inside the map box minus the attribution strip, so it
 * can never cover the Google logo (bottom-left) or copyright (bottom-right).
 * The returned circle also never contains the finger when the box is large
 * enough for that; otherwise the position farthest from the finger is used.
 */
export function loupePosition(
  finger: Pt,
  view: Viewport,
  size: number = LOUPE_SIZE_PX,
  safeBottom: number = MAP_ATTRIBUTION_SAFE_PX,
): Pt {
  const r = size / 2;
  const minX = LOUPE_MARGIN_PX + r;
  const maxX = Math.max(minX, view.width - LOUPE_MARGIN_PX - r);
  const minY = LOUPE_MARGIN_PX + r;
  const maxY = Math.max(minY, view.height - safeBottom - LOUPE_MARGIN_PX - r);
  const clamp = (p: Pt): Pt => ({
    x: Math.min(maxX, Math.max(minX, p.x)),
    y: Math.min(maxY, Math.max(minY, p.y)),
  });
  // Centre-to-finger distance that leaves the finger (and its 44px handle)
  // clear of the loupe edge.
  const gap = r + LOUPE_FINGER_CLEARANCE_PX;
  const need = gap;
  const candidates = [
    { x: finger.x, y: finger.y - gap },
    { x: finger.x - gap, y: finger.y - r },
    { x: finger.x + gap, y: finger.y - r },
    { x: finger.x, y: finger.y + gap },
    { x: finger.x - gap, y: finger.y },
    { x: finger.x + gap, y: finger.y },
  ].map(clamp);
  let best = candidates[0];
  let bestD = -1;
  for (const c of candidates) {
    const d = Math.hypot(c.x - finger.x, c.y - finger.y);
    if (d >= need) return c;
    if (d > bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}
