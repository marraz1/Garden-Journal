/**
 * Behaviour of the plan's zoom controls. Pure over a minimal structural camera
 * type so it is unit-testable without a DOM.
 */
export const CONTROL_MIN_ZOOM = 1;
export const CONTROL_MAX_ZOOM = 21;
export interface ControllableMap {
  getZoom(): number | undefined;
  setZoom(zoom: number): void;
  panTo(position: { lat: number; lng: number }): void;
  /**
   * Optional per-camera zoom range that replaces the 1..21 default in {@link zoomBy}.
   * An uploaded-image plan needs it: a 1 m image and a 5 km image sit at zoom
   * levels far outside the default range at the same screen size.
   */
  readonly minZoom?: number;
  readonly maxZoom?: number;
  /**
   * Optional: where an in-flight zoom animation is heading. {@link zoomBy}
   * steps from it so two quick presses are two levels, not one.
   */
  getTargetZoom?(): number | undefined;
}

/** Zooms by whole levels, clamped; returns the new zoom, or null when the map has no zoom yet. */
export function zoomBy(map: ControllableMap, delta: number): number | null {
  const current = map.getTargetZoom?.() ?? map.getZoom();
  if (current === undefined || !Number.isFinite(current)) return null;
  const lo = map.minZoom ?? CONTROL_MIN_ZOOM;
  const hi = map.maxZoom ?? CONTROL_MAX_ZOOM;
  const next = Math.min(hi, Math.max(lo, Math.round(current) + delta));
  if (next !== current) map.setZoom(next);
  return next;
}
