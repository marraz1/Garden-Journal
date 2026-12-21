/**
 * Behaviour of the plan's own map controls (+/-, "My location"). Pure over a
 * minimal structural map type so it is unit-testable without Google Maps.
 */
export const CONTROL_MIN_ZOOM = 1;
export const CONTROL_MAX_ZOOM = 21;
/** Close enough to see where you stand relative to beds and trees. */
export const LOCATE_ZOOM = 19;

export interface ControllableMap {
  getZoom(): number | undefined;
  setZoom(zoom: number): void;
  panTo(position: { lat: number; lng: number }): void;
}

/** Zooms by whole levels, clamped; returns the new zoom, or null when the map has no zoom yet. */
export function zoomBy(map: ControllableMap, delta: number): number | null {
  const current = map.getZoom();
  if (current === undefined || !Number.isFinite(current)) return null;
  const next = Math.min(CONTROL_MAX_ZOOM, Math.max(CONTROL_MIN_ZOOM, Math.round(current) + delta));
  if (next !== current) map.setZoom(next);
  return next;
}

export type LocateError = "unsupported" | "denied" | "unavailable" | "timeout";
export type LocateResult =
  { ok: true; position: { lat: number; lng: number } } | { ok: false; error: LocateError };

type GeolocationLike = Pick<Geolocation, "getCurrentPosition">;

/** One-shot position lookup. Never rejects: failures come back as `{ ok: false }`. */
export function locate(geo: GeolocationLike | undefined | null): Promise<LocateResult> {
  if (!geo) return Promise.resolve({ ok: false, error: "unsupported" });
  return new Promise((resolve) => {
    try {
      geo.getCurrentPosition(
        (p) => resolve({ ok: true, position: { lat: p.coords.latitude, lng: p.coords.longitude } }),
        (e) =>
          resolve({
            ok: false,
            error: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable",
          }),
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      );
    } catch {
      resolve({ ok: false, error: "unsupported" });
    }
  });
}

/** Centers on the position, zooming in only if the user is further out than LOCATE_ZOOM. */
export function flyToPosition(map: ControllableMap, position: { lat: number; lng: number }): void {
  map.panTo(position);
  const z = map.getZoom();
  if (z === undefined || z < LOCATE_ZOOM) map.setZoom(LOCATE_ZOOM);
}
