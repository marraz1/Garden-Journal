/**
 * Pure logic behind the Home overview (V2-29): object counts, lawn area, the
 * vector mini map of the whole plot, and the "harvest soon" list that merges
 * dated plants with the seasonal windows of trees and shrubs. No I/O; the
 * query layer feeds it. "Today" is always passed in (Europe/Vilnius), never
 * read from the device clock.
 */
import { OBJECT_KINDS } from "@/lib/garden-objects";
import { ringArea } from "@/lib/lawn";
import { shapeClass, sortForRender, type PlanObject } from "@/lib/plan/object-layer";
import { shapePaths, type SketchPath } from "@/lib/object-page";
import type { ObjectKind } from "@/db/schema";

/* ------------------------------- summary -------------------------------- */

export interface ObjectSummary {
  /** Per kind, lawn excluded (it is derived, shown as an area instead). */
  counts: Partial<Record<ObjectKind, number>>;
  /** Objects the user placed (everything but the derived lawn). */
  total: number;
  /** Net lawn area in whole m², or null when there is no lawn. */
  lawnAreaM2: number | null;
}

export function summarizeObjects(objects: readonly Pick<PlanObject, "kind" | "geometry">[]) {
  const counts: ObjectSummary["counts"] = {};
  let total = 0;
  let lawn = 0;
  let hasLawn = false;
  for (const o of objects) {
    if (o.kind === "lawn") {
      if (o.geometry.type === "multipolygon") {
        hasLawn = true;
        for (const p of o.geometry.polygons) {
          lawn += ringArea(p.outer) - p.holes.reduce((s, h) => s + ringArea(h), 0);
        }
      }
      continue;
    }
    counts[o.kind] = (counts[o.kind] ?? 0) + 1;
    total += 1;
  }
  const rounded = Math.round(lawn);
  return {
    counts,
    total,
    lawnAreaM2: hasLawn && rounded > 0 ? rounded : null,
  } satisfies ObjectSummary;
}

/** Kinds that have a count, in catalog order, so the line reads the same every time. */
export function countedKinds(counts: ObjectSummary["counts"]): ObjectKind[] {
  return OBJECT_KINDS.filter((k) => (counts[k] ?? 0) > 0);
}

/* ------------------------------- mini map ------------------------------- */

type XY = readonly [number, number];
export type OverviewItem = {
  kind: ObjectKind;
  paths: SketchPath[];
  circle: { cx: number; cy: number; r: number } | null;
};
export type OverviewSketch = {
  viewBox: string;
  boundary: SketchPath;
  items: OverviewItem[];
  /** Stroke width unit scaled to the view, so thin lines stay visible. */
  unit: number;
};

/** Drawing every object is bounded: a preview needs no more. */
export const MAX_SKETCH_OBJECTS = 300;
const MIN_SPAN_M = 6;
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Keeps at most MAX_SKETCH_OBJECTS of the render-ordered objects without
 * emptying a whole class: each shape class (lawn, area, line, point) is
 * guaranteed a quarter of the budget, the rest goes to the earliest classes
 * in paint order. Within a class the list is biggest-area-first, so the
 * smallest areas are dropped first. Input order is preserved.
 */
function capForSketch(sorted: PlanObject[]): PlanObject[] {
  if (sorted.length <= MAX_SKETCH_OBJECTS) return sorted;
  const classes = ["lawn", "area", "line", "point"] as const;
  const byClass = new Map(classes.map((c) => [c, sorted.filter((o) => shapeClass(o) === c)]));
  const floor = Math.floor(MAX_SKETCH_OBJECTS / classes.length);
  const quota = new Map<string, number>();
  let left = MAX_SKETCH_OBJECTS;
  for (const c of classes) {
    const q = Math.min(byClass.get(c)!.length, floor);
    quota.set(c, q);
    left -= q;
  }
  for (const c of classes) {
    const extra = Math.min(left, byClass.get(c)!.length - quota.get(c)!);
    quota.set(c, quota.get(c)! + extra);
    left -= extra;
  }
  const kept = new Set<PlanObject>();
  for (const c of classes)
    byClass
      .get(c)!
      .slice(0, quota.get(c)!)
      .forEach((o) => kept.add(o));
  return sorted.filter((o) => kept.has(o));
}

/**
 * Whole-plot sketch fitted to the boundary (local metres; y is flipped for
 * SVG). Null when there is no usable boundary: the caller then shows no map.
 * Lawn paints first, then areas, lines, points (`sortForRender`).
 */
export function buildOverviewSketch(input: {
  boundary: readonly XY[] | null;
  objects: readonly PlanObject[];
}): OverviewSketch | null {
  const ring = input.boundary;
  if (!ring || ring.length < 3) return null;
  if (!ring.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;

  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => -p[1]);
  const minX0 = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY0 = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX0, MIN_SPAN_M);
  const spanY = Math.max(maxY - minY0, MIN_SPAN_M);
  const pad = Math.max(spanX, spanY) * 0.06;
  const minX = (minX0 + maxX) / 2 - spanX / 2 - pad;
  const minY = (minY0 + maxY) / 2 - spanY / 2 - pad;

  const d =
    ring.map((p, i) => `${i === 0 ? "M" : "L"}${round(p[0])} ${round(-p[1])}`).join("") + "Z";

  const items = capForSketch(sortForRender(input.objects)).map((o) => ({
    kind: o.kind,
    ...shapePaths(o.geometry),
  }));

  return {
    viewBox: `${round(minX)} ${round(minY)} ${round(spanX + pad * 2)} ${round(spanY + pad * 2)}`,
    boundary: { d },
    items,
    unit: round(Math.max(spanX, spanY) / 100),
  };
}

/* ----------------------------- harvest soon ----------------------------- */

/** How far ahead a tree/shrub season counts as "soon". */
export const HARVEST_SOON_DAYS = 120;
// Dated plants carry no horizon on purpose: the user entered an exact day, so
// the nearest ones are shown whatever the distance (the list is capped at 4).
// Only the catalog month windows of trees and shrubs need a cut-off, because
// "next season" is always some month away.

export interface HarvestItem {
  id: string;
  /** Null when nothing names it; the UI shows the kind label. */
  name: string | null;
  kind: ObjectKind | null;
  /** `yyyy-MM-dd`: the exact day (plants) or the first day of the season (trees, shrubs). */
  sortDate: string;
  /** "day": show the date. "month": show the season's month only. */
  precision: "day" | "month";
  /** 1-12; the month to name for `month` precision. */
  month: number;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * When the next harvest season of a tree/shrub starts, from its catalog
 * month window. In season now -> today. Null when it is further away than
 * {@link HARVEST_SOON_DAYS} or the window is invalid. Handles windows that
 * wrap the new year (11 -> 2).
 */
export function seasonStart(
  window: { from: number; to: number },
  today: string,
): { sortDate: string; month: number } | null {
  const { from, to } = window;
  const valid = (m: number) => Number.isInteger(m) && m >= 1 && m <= 12;
  if (!valid(from) || !valid(to)) return null;
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const inSeason = from <= to ? month >= from && month <= to : month >= from || month <= to;
  if (inSeason) return { sortDate: today, month };

  const startYear = from > month ? year : year + 1;
  const sortDate = `${startYear}-${pad2(from)}-01`;
  const days =
    (Date.UTC(startYear, from - 1, 1) - Date.UTC(year, month - 1, Number(today.slice(8, 10)))) /
    86_400_000;
  return days <= HARVEST_SOON_DAYS ? { sortDate, month: from } : null;
}

/** Soonest first; ties by name so the order is stable between renders. */
export function mergeHarvests(items: readonly HarvestItem[], limit = 4): HarvestItem[] {
  return [...items]
    .sort(
      (a, b) =>
        a.sortDate.localeCompare(b.sortDate) ||
        (a.name ?? "").localeCompare(b.name ?? "") ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit);
}
