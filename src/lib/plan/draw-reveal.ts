/**
 * Camera move that brings a new shape's rectangle, with its corner handles,
 * into the part of the plan the draw chrome leaves free (#211).
 *
 * Moving only the rectangle is not enough: it has to stay inside the picture
 * (Save is refused otherwise), and a wide or tiny picture can sit mostly
 * behind the bottom sheet, or the visible band can be unmeasurable (landscape).
 * The camera is free to move, so it is moved instead. Pure: no DOM, no camera.
 */

import { centreBoundsAtScale } from "@/lib/plan/image-camera";

/** A corner handle's touch zone is 44 px square, centred on the corner: this far past it. */
export const HANDLE_REACH_PX = 22;
/** Zooming out never shrinks the rectangle's shorter side below one handle zone. */
export const MIN_SIDE_PX = 44;
/** Free span used when no chrome could be measured: the same estimate the start position uses. */
export const ESTIMATE_TOP = 0.2;
export const ESTIMATE_BOTTOM = 0.5;
/** A shift smaller than this (px, screen) is not worth an animation. */
const EPS_PX = 0.5;

export interface Span {
  top: number;
  bottom: number;
  /** Right edge of the free area (px from the layer's left); the layer's width when absent. */
  right?: number;
}

/**
 * The draw chrome (bar, hint, sheet) stacked in a column on the right (short landscape): its left
 * edge, top (the bar's) and bottom (the sheet's), px in the layer. The map is the rest.
 */
/** The map buttons sit just left of the column; their 44 px and a gap are not free map either. */
export const DOCK_GUTTER_PX = 56;

export interface Dock {
  left: number;
  top: number;
  bottom: number;
}

/**
 * The sheet's rect (px from the layer's top-left) as a right-hand dock, or null when it spans the
 * layer (the bottom sheet of a portrait phone). The free area is then left of the sheet, so the
 * sheet's top no longer limits it from below (#217).
 */
export function sheetDock(
  layer: { width: number; height: number },
  sheet: { left: number; right: number; bottom: number },
  columnTop: number,
): Dock | null {
  const nums = [layer.width, layer.height, sheet.left, sheet.right, sheet.bottom, columnTop];
  if (!nums.every(Number.isFinite) || !(layer.width > 0)) return null;
  // Only a column on the right edge, in its right half, is a dock; a full-width sheet starts at 0.
  if (sheet.left < layer.width / 2 || sheet.right < layer.width - 1) return null;
  if (sheet.bottom < 0 || sheet.bottom > layer.height || columnTop < 0 || columnTop >= sheet.bottom)
    return null;
  return { left: sheet.left - DOCK_GUTTER_PX, top: columnTop, bottom: sheet.bottom };
}

/**
 * The layer rows (px from its top) between the lowest of the top chrome and
 * the bottom sheet, with no margin. Unlike `measuredBand` it may be thin or
 * even inverted (a short landscape viewport): the camera still wants to know.
 * Null only when a measurement is missing or not a position inside the layer.
 */
export function chromeSpan(
  layerH: number,
  topBottoms: readonly number[],
  sheetTop: number | null,
  dock?: Dock | null,
): Span | null {
  if (!(layerH > 0) || topBottoms.length === 0 || sheetTop === null) return null;
  if (![...topBottoms, sheetTop].every(Number.isFinite)) return null;
  const top = Math.max(...topBottoms);
  if (top < 0 || top > layerH || sheetTop < 0 || sheetTop > layerH) return null;
  // Docked: the bar, hint and sheet are beside the free area, not above or under it.
  if (dock) return { top: dock.top, bottom: dock.bottom, right: dock.left };
  return { top, bottom: sheetTop };
}

/**
 * Least free height / width (px) a rectangle with its handle reach can be revealed in. A shape
 * that is already small on screen needs only its own size plus the reach, not a full minimum
 * shape (#249: a 9 px bed fits a 75 px band); a larger one is zoomed out to the minimum, so 88 px.
 */
export function minSpanPx(rect: { w: number; h: number }, scale: number): { v: number; h: number } {
  const floor = MIN_SIDE_PX + 2 * HANDLE_REACH_PX;
  return {
    v: Math.min(floor, rect.h * scale + 2 * HANDLE_REACH_PX),
    h: Math.min(floor, rect.w * scale + 2 * HANDLE_REACH_PX),
  };
}

export interface RevealInput {
  /** The plan layer, px. */
  viewport: { width: number; height: number };
  /** Camera centre in local metres, screen px per metre, and the zoom that scale belongs to. */
  centre: readonly [number, number];
  scale: number;
  zoom: number;
  zoomRange: { min: number; max: number };
  /** The rectangle (local metres, centre + size, not rotated: a fresh draft never is). */
  rect: { x: number; y: number; w: number; h: number };
  /** Free span of the layer, or null to use the estimate. */
  span: Span | null;
  /** The picture's half extents: the camera centre cannot leave it. */
  picture?: { halfW: number; halfH: number };
  /**
   * A draft is open: the centre may leave the picture as far as the camera allows then
   * ({@link centreBoundsAtScale}), so handles near its edge can be brought clear of the chrome.
   * Absent or false: the strict picture bounds.
   */
  draftOpen?: boolean;
}

export interface RevealTarget {
  cx: number;
  cy: number;
  zoom: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Shift along one axis that puts [lo, hi] inside [from, to]; centres it when it does not fit. */
function shiftInto(lo: number, hi: number, from: number, to: number): number {
  if (hi - lo > to - from) return (from + to) / 2 - (lo + hi) / 2;
  if (lo < from) return from - lo;
  if (hi > to) return to - hi;
  return 0;
}

/**
 * The camera state that shows the whole rectangle plus its handle reach inside
 * the free span, or null when it already does (or the input is unusable).
 *
 * Order of preference: pan only; if the rectangle and its handles are taller
 * or wider than the free area, zoom out (never in) just enough, but not past
 * the camera's own limit nor below {@link MIN_SIDE_PX} for the shorter side;
 * if it still does not fit, centre it in the free area. The centre stays
 * inside the picture, as the camera itself requires, so a rectangle at the
 * picture's edge may stay short of the ideal position: the limit of the
 * camera, not of this function.
 */
export function revealRect(input: RevealInput): RevealTarget | null {
  const { viewport: vp, centre, scale, zoom, zoomRange, rect, picture } = input;
  const nums = [vp.width, vp.height, scale, zoom, rect.x, rect.y, rect.w, rect.h, ...centre];
  if (!nums.every(Number.isFinite) || vp.width <= 0 || vp.height <= 0 || scale <= 0) return null;
  if (rect.w <= 0 || rect.h <= 0) return null;
  const span = input.span ?? {
    top: vp.height * ESTIMATE_TOP,
    bottom: vp.height * ESTIMATE_BOTTOM,
  };
  const reach = HANDLE_REACH_PX;
  const right = span.right !== undefined && span.right < vp.width ? span.right : vp.width;
  // One handle zone either side of a minimum-size rectangle: below this no position is workable
  // (short landscape, where the sheet starts above the end of the hint), and guessing one would
  // only move the handles under the chrome. Leave the camera where it is.
  const need = minSpanPx(rect, scale);
  if (span.bottom - span.top < need.v || (span.right !== undefined && right < need.h)) return null;

  // Zoom out only when the rectangle with its handles is bigger than the free area. The handle
  // reach is fixed in px, so the largest scale that fits is solved for, not scaled.
  let s = scale;
  const fitScale = Math.min(
    (span.bottom - span.top - 2 * reach) / rect.h,
    (right - 2 * reach) / rect.w,
  );
  if (fitScale < scale) {
    const floor = MIN_SIDE_PX / Math.min(rect.w, rect.h);
    s = Math.min(scale, Math.max(fitScale, floor));
  }
  let nextZoom = zoom + Math.log2(s / scale);
  nextZoom = clamp(nextZoom, Math.min(zoomRange.min, zoom), Math.max(zoomRange.max, zoom));
  s = scale * 2 ** (nextZoom - zoom);

  // Where the rectangle sits at the new scale, zooming about the layer centre.
  const sx = vp.width / 2 + s * (rect.x - centre[0]);
  const sy = vp.height / 2 - s * (rect.y - centre[1]);
  const halfW = (rect.w * s) / 2 + reach;
  const halfH = (rect.h * s) / 2 + reach;
  const dx = shiftInto(sx - halfW, sx + halfW, 0, right);
  const dy = shiftInto(sy - halfH, sy + halfH, span.top, span.bottom);

  let cx = centre[0] - dx / s;
  let cy = centre[1] + dy / s;
  if (picture) {
    const b = centreBoundsAtScale(picture.halfW * 2, picture.halfH * 2, s, {
      vp,
      draftOpen: input.draftOpen === true,
      free: input.span,
    });
    cx = clamp(cx, b.minX, b.maxX);
    cy = clamp(cy, b.minY, b.maxY);
  }
  const moved = Math.hypot((cx - centre[0]) * s, (cy - centre[1]) * s) >= EPS_PX;
  if (!moved && Math.abs(nextZoom - zoom) < 1e-6) return null;

  // Never end worse than we started: the picture clamp, the zoom limit or an unlucky span can
  // make the best reachable state still cover more than the current one.
  const overflow = (scl: number, ox: number, oy: number) => {
    const x = vp.width / 2 + scl * (rect.x - ox);
    const y = vp.height / 2 - scl * (rect.y - oy);
    const hw = (rect.w * scl) / 2 + reach;
    const hh = (rect.h * scl) / 2 + reach;
    return (
      Math.max(0, -(x - hw)) +
      Math.max(0, x + hw - right) +
      Math.max(0, span.top - (y - hh)) +
      Math.max(0, y + hh - span.bottom)
    );
  };
  if (overflow(s, cx, cy) > overflow(scale, centre[0], centre[1]) + 1e-6) return null;
  return { cx, cy, zoom: nextZoom };
}
