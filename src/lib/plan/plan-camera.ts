import type { ControllableMap } from "@/lib/maps/controls";

export interface PlanLatLng {
  lat: number;
  lng: number;
}

/**
 * What the plan layers need from whatever sits underneath them (the image
 * viewport). Structural, so a test can pass a plain object. Zoom is in
 * Web Mercator zoom levels; the object layer derives its
 * transform from centre, zoom and heading alone.
 */
export interface PlanCamera extends ControllableMap {
  /** Undefined until the camera has a position. */
  getCenter(): PlanLatLng | undefined;
  getHeading(): number | undefined;
  /**
   * Optional. Counts moves made on purpose (by the user or by a caller), not resizes. A layer that
   * moved the camera itself reads it before and after to learn whether anyone else has since.
   */
  getInteractionCount?(): number;
  /**
   * Optional. Tells the camera a draw draft is open: it may then let the view centre leave the
   * picture a little, so handles near the picture's edge can be panned out from under the chrome.
   * `free` is the part of the viewport (px) the chrome leaves free; the picture then stays visible there.
   */
  setDraftOpen?(
    open: boolean,
    free?: { top?: number; bottom?: number; right?: number } | null,
  ): void;
  /**
   * Optional. Pans by a screen-pixel delta (content follows the finger). The object layer forwards
   * drags that start on a point object here, because those never reach the viewport's own handlers.
   */
  dragBy?(dx: number, dy: number): void;
  /** Optional. Two-finger zoom/pan between two pairs of screen points; forwarded like `dragBy`. */
  pinch?(
    prev: readonly [{ x: number; y: number }, { x: number; y: number }],
    next: readonly [{ x: number; y: number }, { x: number; y: number }],
  ): void;
  /** Calls `cb` whenever centre, zoom, heading or bounds change. Returns an unsubscribe. */
  onMove(cb: () => void): () => void;
  /** Calls `cb` with the tapped position for taps on the background. Returns an unsubscribe. */
  onClick(cb: (position: PlanLatLng) => void): () => void;
}
