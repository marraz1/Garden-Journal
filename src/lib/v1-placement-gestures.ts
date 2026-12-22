/**
 * Pure gesture maths for the "place the old plan on the map" overlay (V2-31).
 * Screen points are box pixels (y down); the overlay converts them to local
 * metres before calling `moveOffset`. No React, no Maps, so it is unit-tested.
 */
import type { LocalPoint } from "@/lib/geo";
import { clampCell, normalizeRotation, type Placement } from "@/lib/v1-migration";

export interface ScreenPt {
  x: number;
  y: number;
}

/** Local-metre offsets are kept to a centimetre: finer is noise for a drag. */
const cm = (v: number) => Math.round(v * 100) / 100;

/** Dragging the block: the offset follows the pointer by the same local delta. */
export function moveOffset(
  start: Placement,
  downLocal: LocalPoint,
  nowLocal: LocalPoint,
): Placement["offset"] {
  return {
    x: cm(start.offset.x + nowLocal[0] - downLocal[0]),
    y: cm(start.offset.y + nowLocal[1] - downLocal[1]),
  };
}

/** Counter-clockwise angle (degrees, y-up) of the vector centre -> point on a y-down screen. */
function screenAngleDeg(centre: ScreenPt, p: ScreenPt): number {
  return (Math.atan2(-(p.y - centre.y), p.x - centre.x) * 180) / Math.PI;
}

/**
 * Rotating by the handle: the block turns by the angle the pointer swept
 * around the block centre. Whole degrees, wrapped to (-180, 180].
 */
export function rotationAfterDrag(
  startDeg: number,
  centre: ScreenPt,
  down: ScreenPt,
  now: ScreenPt,
): number {
  const delta = screenAngleDeg(centre, now) - screenAngleDeg(centre, down);
  return Math.round(normalizeRotation(startDeg + delta));
}

/**
 * Resizing by the corner handle: the cell size scales with the pointer's
 * distance from the block centre. Returns the start size when the gesture
 * began on the centre (no meaningful ratio).
 */
export function cellAfterDrag(
  startCellM: number,
  centre: ScreenPt,
  down: ScreenPt,
  now: ScreenPt,
): number {
  const d0 = Math.hypot(down.x - centre.x, down.y - centre.y);
  if (d0 < 1) return startCellM;
  const d1 = Math.hypot(now.x - centre.x, now.y - centre.y);
  return clampCell((startCellM * d1) / d0);
}

/** Keyboard nudge: arrows move the block 0.5 m, with Shift 5 m. Up is north. */
export function nudgeOffset(
  offset: Placement["offset"],
  key: string,
  shift: boolean,
): Placement["offset"] | null {
  const step = shift ? 5 : 0.5;
  switch (key) {
    case "ArrowLeft":
      return { x: cm(offset.x - step), y: offset.y };
    case "ArrowRight":
      return { x: cm(offset.x + step), y: offset.y };
    case "ArrowUp":
      return { x: offset.x, y: cm(offset.y + step) };
    case "ArrowDown":
      return { x: offset.x, y: cm(offset.y - step) };
    default:
      return null;
  }
}
