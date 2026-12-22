/** Pure gesture helpers for the image viewport (no DOM), unit-tested. */

/** Finger/pointer travel before a press becomes a drag. */
export const DRAG_SLOP_PX = 6;
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_DIST_PX = 32;
export const PAN_STEP_PX = 64;
export const PAN_STEP_BIG_PX = 256;

export interface TapRecord {
  t: number;
  x: number;
  y: number;
}

export function isDoubleTap(prev: TapRecord | null, next: TapRecord): boolean {
  return (
    prev !== null &&
    next.t - prev.t >= 0 &&
    next.t - prev.t <= DOUBLE_TAP_MS &&
    Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_TAP_DIST_PX
  );
}

export function exceedsSlop(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > DRAG_SLOP_PX;
}

/**
 * Zoom levels for one wheel event. Pixel-mode wheels give ~100 per notch (about
 * a quarter level); line/page modes are scaled up first. Trackpad pinch
 * (`ctrlKey`) sends small deltas, so it gets a larger factor. Clamped so one
 * event never jumps more than 0.75 levels.
 */
export function wheelZoomDelta(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
  if (!Number.isFinite(deltaY)) return 0;
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const delta = -px * (ctrlKey ? 0.01 : 0.0025);
  return Math.min(0.75, Math.max(-0.75, delta));
}

export type KeyCommand =
  { type: "pan"; dx: number; dy: number } | { type: "zoom"; delta: 1 | -1 } | { type: "fit" };

/** Keyboard map: arrows pan the view (Shift = big step), +/- zoom, 0 fits. Other keys are not ours. */
export function keyCommand(key: string, shift: boolean): KeyCommand | null {
  const step = shift ? PAN_STEP_BIG_PX : PAN_STEP_PX;
  switch (key) {
    case "ArrowLeft":
      return { type: "pan", dx: -step, dy: 0 };
    case "ArrowRight":
      return { type: "pan", dx: step, dy: 0 };
    case "ArrowUp":
      return { type: "pan", dx: 0, dy: -step };
    case "ArrowDown":
      return { type: "pan", dx: 0, dy: step };
    case "+":
    case "=":
      return { type: "zoom", delta: 1 };
    case "-":
    case "_":
      return { type: "zoom", delta: -1 };
    case "0":
      return { type: "fit" };
    default:
      return null;
  }
}
