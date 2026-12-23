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
  /** Calls `cb` whenever centre, zoom, heading or bounds change. Returns an unsubscribe. */
  onMove(cb: () => void): () => void;
  /** Calls `cb` with the tapped position for taps on the background. Returns an unsubscribe. */
  onClick(cb: (position: PlanLatLng) => void): () => void;
}
