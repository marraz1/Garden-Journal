/**
 * Camera move that keeps a selected object, with its move and resize handles, clear of the peek
 * card and the map buttons (#241). On a 320x568 phone the card covers the lower half of the plan,
 * and in short landscape the card and the buttons stand on the right: a bed there has its corner
 * handles underneath, out of reach. The card cannot shrink further, so the camera moves instead.
 * Pure: it only turns rectangles measured by the caller into the free span for `revealRect`.
 */
import { rectCorner } from "./object-gestures";
import {
  revealRect,
  DOCK_GUTTER_PX,
  minSpanPx,
  type RevealInput,
  type RevealTarget,
} from "./draw-reveal";
import { pointRadius } from "./object-layer";
import type { ObjectKind } from "@/db/schema";
import type { Geometry } from "@/lib/validation";

/** Header bottom to assume when it cannot be measured (the app header is 64 px plus a safe area). */
export const REVEAL_TOP_PX = 72;
/** Gap left between the free area and the card or the buttons. */
const GAP_PX = 8;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Centre-and-size box (local metres, axis aligned) around the geometry and its handles. */
export function geometryRect(
  kind: ObjectKind,
  g: Geometry,
): { x: number; y: number; w: number; h: number } | null {
  let pts: [number, number][] = [];
  if (g.type === "point") {
    const r = pointRadius(kind, g);
    pts = [
      [g.x - r, g.y - r],
      [g.x + r, g.y + r],
    ];
  } else if (g.type === "rect") {
    pts = [0, 1, 2, 3].map((i) => rectCorner(g, i));
  } else if (g.type === "polygon" || g.type === "line") {
    pts = g.points.map((p) => [p[0], p[1]]);
  } else {
    return null; // derived lawn: no handles, nothing to reveal
  }
  if (!pts.length || pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    // A line along an axis has no extent on the other: keep it positive for the camera maths.
    w: Math.max(maxX - minX, 0.01),
    h: Math.max(maxY - minY, 0.01),
  };
}

/** Bottoms (page px) of the chrome over the top of the plan; null when it is not on screen. */
export interface TopChrome {
  /** The app header. */
  header: number | null;
  /** The plan's view switch / filter chips row. */
  toolbar: number | null;
}

export interface FreeSpan {
  top: number;
  bottom: number;
  right?: number;
}

/**
 * The part of the layer (px from its top-left) the selection may use, best first. Candidates are
 * tried in order and the first with room for a shape and its handles wins, so a crowded phone
 * degrades from "clear of everything" to "clear of the card and the buttons" instead of nothing:
 *  - bottom sheet: below the buttons and toolbar; else left of the buttons (they are a row at the
 *    right edge in portrait); else full width under the header only;
 *  - side card: left of it (and of the buttons when they were moved left of it), under the
 *    toolbar, else under the header only.
 * Null when the layer or card cannot be measured.
 */
export function freeSpansForCard(
  layer: Box,
  card: Box,
  controls: Box | null,
  chrome: TopChrome,
  /** The object (metres) and px per metre: a small one fits a thinner span (#249). */
  objectPx?: { w: number; h: number },
  scale = 1,
): FreeSpan[] | null {
  const w = layer.right - layer.left;
  const h = layer.bottom - layer.top;
  if (!(w > 0) || !(h > 0)) return null;
  const rel = (b: Box): Box => ({
    left: b.left - layer.left,
    right: b.right - layer.left,
    top: b.top - layer.top,
    bottom: b.bottom - layer.top,
  });
  const c = rel(card);
  if (![c.left, c.right, c.top, c.bottom].every(Number.isFinite)) return null;
  const k = controls ? rel(controls) : null;
  const kOk = k !== null && [k.left, k.right, k.top, k.bottom].every(Number.isFinite);
  const bottomOf = (v: number | null) => (v !== null && Number.isFinite(v) ? v - layer.top : null);
  const headerBottom = bottomOf(chrome.header) ?? REVEAL_TOP_PX;
  const toolbarBottom = Math.max(headerBottom, bottomOf(chrome.toolbar) ?? 0);

  // Tiers, best first; spans of one tier are equally good alternatives (see `revealSelection`).
  let tiers: FreeSpan[][];
  if (c.left <= w * 0.25) {
    // A sheet spans the layer's width; anything narrower stands on a side.
    const bottom = c.top - GAP_PX;
    tiers = kOk
      ? [
          [
            { top: Math.max(toolbarBottom, k.bottom) + GAP_PX, bottom },
            { top: toolbarBottom, bottom, right: k.left - GAP_PX },
          ],
          [{ top: headerBottom, bottom, right: k.left - GAP_PX }],
          [{ top: headerBottom, bottom }],
        ]
      : [[{ top: toolbarBottom, bottom }], [{ top: headerBottom, bottom }]];
  } else {
    let right = c.left - GAP_PX;
    if (kOk && k.left < c.left) right = Math.min(right, k.left - GAP_PX);
    right = Math.max(right, DOCK_GUTTER_PX);
    tiers = [[{ top: toolbarBottom, bottom: h, right }], [{ top: headerBottom, bottom: h, right }]];
  }
  const need = minSpanPx(objectPx ?? { w: Infinity, h: Infinity }, scale);
  const fits = (sp: FreeSpan) =>
    sp.bottom - sp.top >= need.v && (sp.right === undefined || sp.right >= need.h);
  // The first tier with room; none: hand the last, least demanding span on (the camera declines).
  const tier = tiers.map((t) => t.filter(fits)).find((t) => t.length > 0);
  return tier ?? [tiers[tiers.length - 1][0]];
}

export type SelectionRevealInput = Omit<RevealInput, "rect" | "span"> & {
  kind: ObjectKind;
  geometry: Geometry;
  layer: Box;
  card: Box;
  controls: Box | null;
  chrome: TopChrome;
};

/** A reveal target and the free span it was aimed at (the camera clamps with that same span). */
export interface SelectionReveal {
  target: RevealTarget;
  span: FreeSpan;
}

/**
 * The camera state that puts the selection in the free span, or null when it already is. While an
 * object is selected the camera is relaxed like a draft is (#249): the centre may pass the picture
 * edge, or must stay inside it, so the picture keeps 64 px in the free area. Without that, a bed
 * at the picture's edge cannot be brought out from under the card.
 */
export function revealSelectionWithSpan(input: SelectionRevealInput): SelectionReveal | null {
  const rect = geometryRect(input.kind, input.geometry);
  const spans = freeSpansForCard(
    input.layer,
    input.card,
    input.controls,
    input.chrome,
    rect ?? undefined,
    input.scale,
  );
  if (!rect || !spans) return null;
  // Already inside any usable span (revealRect answers null) means nothing is covered: do not
  // move it just to reach a better one. Otherwise take the first, the best placement.
  let first: SelectionReveal | null = null;
  for (const span of spans) {
    const target = revealRect({
      viewport: input.viewport,
      centre: input.centre,
      scale: input.scale,
      zoom: input.zoom,
      zoomRange: input.zoomRange,
      picture: input.picture,
      rect,
      span,
      draftOpen: true,
    });
    if (!target) return null;
    first ??= { target, span };
  }
  return first;
}

/** The camera state that puts the selection in the free span, or null when it already is. */
export function revealSelection(input: SelectionRevealInput): RevealTarget | null {
  return revealSelectionWithSpan(input)?.target ?? null;
}
