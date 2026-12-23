import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG, OBJECT_KINDS, validateObjectInput } from "@/lib/garden-objects";
import { isLocalRingSelfIntersecting } from "@/lib/geo";
import { MIN_RECT_SIDE_M, MAX_SIZE_M, cm } from "@/lib/plan/object-gestures";
import type { PlanObject } from "@/lib/plan/object-layer";
import {
  COORD_LIMIT_M,
  MAX_GEOMETRY_POINTS,
  MIN_POLYGON_AREA_M2,
  MIN_SIZE_M,
  polygonArea,
  singleLine,
  type Geometry,
} from "@/lib/validation";

/**
 * Pure rules of drawing areas and lines on the plan (V2-19, R4.3, R4.4). The
 * session lives in the client (`use-draw-shape.ts`); everything decidable
 * without React is here, so the server's limits and the editor's cannot drift.
 *
 *  - rect kinds (bed, greenhouse): start as a rectangle, corners dragged or
 *    sides set in metres
 *  - polygon kinds (patch, building, water, other): corners placed by tapping
 *  - line kinds (path, hedge): points placed by tapping
 *
 * The derived lawn is never drawable: it is not user-creatable in the catalog.
 */

export type DrawClass = "rect" | "polygon" | "line";
type XY = [number, number];
type Rect = Extract<Geometry, { type: "rect" }>;

export const MAX_NAME_LENGTH = 120;
/** A tap closer than this to the previous point is a double tap, not a new corner. */
export const MIN_POINT_GAP_M = 0.05;
export const RECT_STEP_M = 0.5;
/** A fresh rectangle is at least this wide on screen, so its corner handles do not overlap. */
const MIN_RECT_SCREEN_PX = 120;

const DEFAULT_RECT_M: Partial<Record<ObjectKind, readonly [w: number, h: number]>> = {
  bed: [2, 1],
  greenhouse: [6, 3],
};
const FALLBACK_RECT_M = [2, 1] as const;

/** How the kind is drawn, or null when it cannot be (point kinds, the derived lawn). */
export function drawClassOf(kind: unknown): DrawClass | null {
  if (typeof kind !== "string" || !Object.hasOwn(OBJECT_CATALOG, kind)) return null;
  const def = OBJECT_CATALOG[kind as ObjectKind] as {
    userCreatable: boolean;
    geometry: readonly string[];
    marking: string;
  };
  if (!def.userCreatable) return null;
  if (def.geometry.includes("rect")) return "rect";
  if (def.geometry.includes("line")) return "line";
  // `other` is a point first (quick mark); its area form is reached from the draw type bar.
  if (def.geometry.includes("polygon") && def.marking !== "tap") return "polygon";
  return null;
}

export const isDrawKind = (kind: unknown): kind is ObjectKind => drawClassOf(kind) !== null;

/** Kinds drawn the same way as `kind`, in catalog order: the draw bar's type switch. */
export function drawKindsLike(kind: ObjectKind): ObjectKind[] {
  const cls = drawClassOf(kind);
  return cls ? OBJECT_KINDS.filter((k) => drawClassOf(k) === cls) : [];
}

export interface DrawDraft {
  cls: DrawClass;
  /** Rect class only. */
  rect: Rect | null;
  /** Polygon and line classes: corners / points in placement order (open ring). */
  points: XY[];
  name: string;
  /** The user changed something: only then does leaving mid-draw save it. */
  dirty: boolean;
}

/** Where an image garden's new rectangle may start (local metres, centred on the picture). */
export interface StartFit {
  /** Half extents of the picture. */
  picture?: { halfW: number; halfH: number };
  /** The part of the picture on screen and clear of the bottom sheet. */
  visible?: { minX: number; maxX: number; minY: number; maxY: number };
}

/** Smallest measured band (px) worth trusting: anything thinner means the rects were not real. */
const MIN_BAND_PX = 40;

/**
 * The part of the layer (px from its top) clear of the draw chrome: below the
 * lowest of the top bar / hint, above the bottom sheet, each with `margin` so
 * the rectangle's handles stay clear too. Null when a measurement is missing,
 * outside the layer or leaves no usable band (e.g. layout not done yet), so the
 * caller falls back to its estimate.
 */
export function measuredBand(
  layerH: number,
  topBottoms: readonly number[],
  sheetTop: number | null,
  margin: number,
  /** A sheet docked to the right: the band ends at its bottom and `right` is its left edge. */
  dock?: { left: number; top: number; bottom: number } | null,
): { top: number; bottom: number; right?: number } | null {
  if (!(layerH > 0) || topBottoms.length === 0 || sheetTop === null) return null;
  if (![...topBottoms, sheetTop].every(Number.isFinite)) return null;
  const top = (dock ? dock.top : Math.max(...topBottoms)) + margin;
  const bottom = (dock ? dock.bottom : sheetTop) - margin;
  if (top < 0 || bottom > layerH || bottom - top < MIN_BAND_PX) return null;
  if (dock) {
    const right = dock.left - margin;
    return right < MIN_BAND_PX ? null : { top, bottom, right };
  }
  return { top, bottom };
}

/**
 * One axis of the start centre: the rectangle (`size` long) must lie inside the
 * picture and, when possible, inside the visible span too. The picture wins
 * when the two cannot both hold (Save would be refused otherwise).
 */
export function fitAxis(
  c: number,
  size: number,
  half: number,
  visible?: readonly [number, number],
): number {
  const room = Math.max(0, half - size / 2);
  let v = c;
  if (visible) {
    const lo = visible[0] + size / 2;
    const hi = visible[1] - size / 2;
    // A span narrower than the shape: aim at its middle.
    v = lo <= hi ? clamp(v, lo, hi) : (visible[0] + visible[1]) / 2;
  }
  return clamp(v, -room, room);
}

/**
 * A new draft. `centre` is where a rectangle starts; `pxPerM` (when known)
 * scales the default size up so the rectangle is comfortably handleable at
 * low zoom.
 */
export function newDraft(
  kind: ObjectKind,
  centre: readonly [number, number],
  pxPerM?: number,
  fit?: StartFit,
): DrawDraft | null {
  const cls = drawClassOf(kind);
  if (!cls) return null;
  let rect: Rect | null = null;
  if (cls === "rect") {
    const [w0, h0] = DEFAULT_RECT_M[kind] ?? FALLBACK_RECT_M;
    const grow =
      pxPerM && pxPerM > 0 && Number.isFinite(pxPerM)
        ? Math.max(1, MIN_RECT_SCREEN_PX / (w0 * pxPerM))
        : 1;
    const half = (COORD_LIMIT_M - 1) as number;
    let w = clampSide(Math.round(w0 * grow * 2) / 2);
    let h = clampSide(Math.round(h0 * grow * 2) / 2);
    let x = clamp(centre[0], -half, half);
    let y = clamp(centre[1], -half, half);
    if (fit?.picture) {
      // An image garden refuses anything that leaves the picture: start inside it.
      // Rounded INWARD: nearest-cm rounding can cross the edge by 5 mm, past the server's 1 mm slack.
      w = Math.max(MIN_RECT_SIDE_M, floorCm(Math.min(w, 2 * fit.picture.halfW)));
      h = Math.max(MIN_RECT_SIDE_M, floorCm(Math.min(h, 2 * fit.picture.halfH)));
      x = towardZeroCm(
        fitAxis(x, w, fit.picture.halfW, fit.visible && [fit.visible.minX, fit.visible.maxX]),
      );
      y = towardZeroCm(
        fitAxis(y, h, fit.picture.halfH, fit.visible && [fit.visible.minY, fit.visible.maxY]),
      );
      rect = { type: "rect", x, y, w, h, rot: 0 };
    } else {
      rect = { type: "rect", x: cm(x), y: cm(y), w, h, rot: 0 };
    }
  }
  return { cls, rect, points: [], name: "", dirty: false };
}

/** Down to a whole centimetre (the epsilon keeps 2.3 from becoming 2.29). */
const floorCm = (n: number) => Math.floor(n * 100 + 1e-9) / 100;
const towardZeroCm = (n: number) => Math.sign(n) * floorCm(Math.abs(n));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const clampSide = (n: number) => cm(clamp(n, MIN_RECT_SIDE_M, MAX_SIZE_M));

/** A rect geometry from a handle drag. Anything that is not a rect is ignored. */
export function withRect(draft: DrawDraft, rect: Geometry, dirty = true): DrawDraft {
  if (draft.cls !== "rect" || rect.type !== "rect") return draft;
  return { ...draft, rect, dirty: draft.dirty || dirty };
}

export type RectSide = "w" | "h";

/** Sets one side in metres, clamped to what the plan can edit; NaN is ignored. */
export function setRectSide(draft: DrawDraft, side: RectSide, metres: number): DrawDraft {
  if (draft.cls !== "rect" || !draft.rect || !Number.isFinite(metres)) return draft;
  return { ...draft, rect: { ...draft.rect, [side]: clampSide(metres) }, dirty: true };
}

export function stepRectSide(draft: DrawDraft, side: RectSide, direction: 1 | -1): DrawDraft {
  if (draft.cls !== "rect" || !draft.rect) return draft;
  return setRectSide(draft, side, draft.rect[side] + direction * RECT_STEP_M);
}

export type PlaceRefusal = "notDrawn" | "outOfRange" | "tooClose" | "tooMany";

/** Adds a corner or point. A refused tap says why; the draft is untouched. */
export function addPoint(
  draft: DrawDraft,
  x: number,
  y: number,
): { draft: DrawDraft; refused?: undefined } | { draft: DrawDraft; refused: PlaceRefusal } {
  if (draft.cls === "rect") return { draft, refused: "notDrawn" };
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { draft, refused: "outOfRange" };
  if (Math.abs(x) > COORD_LIMIT_M || Math.abs(y) > COORD_LIMIT_M) {
    return { draft, refused: "outOfRange" };
  }
  if (draft.points.length >= MAX_GEOMETRY_POINTS) return { draft, refused: "tooMany" };
  // Against the first point as well: tapping the start again is not a new corner.
  const ends = [draft.points[0], draft.points.at(-1)];
  if (ends.some((p) => p && Math.hypot(p[0] - x, p[1] - y) < MIN_POINT_GAP_M)) {
    return { draft, refused: "tooClose" };
  }
  return { draft: { ...draft, points: [...draft.points, [cm(x), cm(y)]], dirty: true } };
}

export function removeLastPoint(draft: DrawDraft): DrawDraft {
  if (draft.points.length === 0) return draft;
  return { ...draft, points: draft.points.slice(0, -1), dirty: true };
}

/** Single-line, trimmed, bounded: what the server accepts for a name. */
export function cleanName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").slice(0, MAX_NAME_LENGTH);
}

export function withName(draft: DrawDraft, name: string): DrawDraft {
  return { ...draft, name: cleanName(name), dirty: true };
}

/** Why a draft cannot be saved yet (`needMore` is progress, not a mistake). */
export type DrawIssue =
  | { type: "needMore"; remaining: number }
  | { type: "tooSmall" }
  /** Every corner on one line: no area, and not a crossing either. */
  | { type: "collinear" }
  | { type: "selfIntersecting" }
  | { type: "invalid" };

export const minPoints = (cls: DrawClass) => (cls === "polygon" ? 3 : 2);

/** True when every corner lies on one line, within 1 mm. */
function allCollinear(pts: readonly XY[]): boolean {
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

export function lineLengthM(points: readonly XY[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

/**
 * Geometry as it would be stored, or null while it is not valid. Also runs the
 * server's own per-kind validation, so what the editor accepts the action accepts.
 */
export function draftGeometry(kind: ObjectKind, draft: DrawDraft): Geometry | null {
  if (drawClassOf(kind) !== draft.cls) return null;
  let g: Geometry | null = null;
  if (draft.cls === "rect") g = draft.rect;
  else if (draft.cls === "polygon") {
    if (draft.points.length < 3) return null;
    if (isLocalRingSelfIntersecting(draft.points)) return null;
    g = { type: "polygon", points: draft.points };
  } else if (draft.points.length >= 2) {
    g = { type: "line", points: draft.points };
  }
  if (!g) return null;
  return validateObjectInput(kind, g).success ? g : null;
}

export function drawIssue(kind: ObjectKind, draft: DrawDraft): DrawIssue | null {
  if (draft.cls !== "rect") {
    const need = minPoints(draft.cls) - draft.points.length;
    if (need > 0) return { type: "needMore", remaining: need };
    if (draft.cls === "polygon") {
      if (allCollinear(draft.points)) return { type: "collinear" };
      if (isLocalRingSelfIntersecting(draft.points)) return { type: "selfIntersecting" };
      if (polygonArea(draft.points) < MIN_POLYGON_AREA_M2) return { type: "tooSmall" };
    } else if (lineLengthM(draft.points) < MIN_SIZE_M) {
      return { type: "tooSmall" };
    }
  }
  return draftGeometry(kind, draft) ? null : { type: "invalid" };
}

export type DrawMetrics =
  { type: "area"; m2: number; corners?: number } | { type: "length"; m: number; points: number };

/** What the live counter shows: area for area kinds, length for lines. */
export function drawMetrics(draft: DrawDraft): DrawMetrics {
  if (draft.cls === "line") {
    return {
      type: "length",
      m: Math.round(lineLengthM(draft.points) * 10) / 10,
      points: draft.points.length,
    };
  }
  if (draft.cls === "rect" && draft.rect) {
    return { type: "area", m2: Math.round(draft.rect.w * draft.rect.h * 10) / 10 };
  }
  const area = draft.points.length >= 3 ? polygonArea(draft.points) : 0;
  return { type: "area", m2: Math.round(area * 10) / 10, corners: draft.points.length };
}

/** The `createObject` input, or null while the draft is not savable. */
export function toCreateInput(kind: ObjectKind, draft: DrawDraft) {
  const geometry = draftGeometry(kind, draft);
  if (!geometry) return null;
  const name = draft.name.trim();
  if (name && !singleLine(name)) return null;
  return { kind, geometry, name: name || null };
}

/** The draft as a plan object, so the object layer draws it like any other shape. */
export function draftAsObject(
  kind: ObjectKind,
  draft: DrawDraft,
  id = "draw-draft",
): PlanObject | null {
  let geometry: Geometry | null = null;
  if (draft.cls === "rect") geometry = draft.rect;
  else if (draft.cls === "line" && draft.points.length >= 2) {
    geometry = { type: "line", points: draft.points };
  } else if (draft.cls === "polygon") {
    // Two corners are not an area yet: show them as the line they will become.
    if (draft.points.length >= 3) geometry = { type: "polygon", points: draft.points };
    else if (draft.points.length === 2) geometry = { type: "line", points: draft.points };
  }
  if (!geometry) return null;
  return { id, kind, name: null, family: null, geometry };
}
