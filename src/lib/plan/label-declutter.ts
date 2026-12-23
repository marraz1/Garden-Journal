/**
 * Name labels are screen-sized (16px), so on a zoomed-out plan they pile on top
 * of each other. Below `DECLUTTER_BELOW_PX_PER_M` the labels are laid out
 * greedily, most important first, and any label whose box would overlap one
 * already placed is hidden. At or above it nothing is hidden. Pure, so it is
 * unit-tested without a DOM.
 */
import { localToScreen, type ObjectTransform } from "@/lib/plan/object-layer";

/** Pixels per metre at which every label fits comfortably; no decluttering above it. */
export const DECLUTTER_BELOW_PX_PER_M = 24;
const LABEL_HEIGHT_PX = 22;
const CHAR_WIDTH_PX = 9;
/** Matches the `max-w-48` cap on the rendered label. */
const MAX_LABEL_WIDTH_PX = 192;
/** Distance of a point's label below its anchor (see `NameText`). */
const BELOW_OFFSET_PX = 26;

export interface LabelCandidate {
  id: string;
  /** Local metres. */
  x: number;
  y: number;
  name: string;
  /** Points put their label under the icon; shapes centre it on the anchor. */
  below: boolean;
  /** Larger wins a contested spot (the object's footprint in m²). */
  priority: number;
}

interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

function boxOf(c: LabelCandidate, tr: ObjectTransform): Box {
  const { x, y } = localToScreen(tr, c.x, c.y);
  const w = Math.min(MAX_LABEL_WIDTH_PX, c.name.length * CHAR_WIDTH_PX);
  const top = c.below ? y + BELOW_OFFSET_PX : y - LABEL_HEIGHT_PX / 2;
  return { l: x - w / 2, r: x + w / 2, t: top, b: top + LABEL_HEIGHT_PX };
}

const overlaps = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

/** The ids whose labels should be shown; `null` means "show all" (zoomed in enough). */
export function visibleLabelIds(
  candidates: readonly LabelCandidate[],
  tr: ObjectTransform,
): Set<string> | null {
  if (tr.s >= DECLUTTER_BELOW_PX_PER_M) return null;
  const ordered = [...candidates].sort(
    (p, q) => q.priority - p.priority || p.id.localeCompare(q.id),
  );
  const placed: Box[] = [];
  const shown = new Set<string>();
  for (const c of ordered) {
    const box = boxOf(c, tr);
    if (placed.some((p) => overlaps(p, box))) continue;
    placed.push(box);
    shown.add(c.id);
  }
  return shown;
}
