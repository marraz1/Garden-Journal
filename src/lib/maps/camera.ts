/**
 * Initial camera for a garden boundary (pure, no Maps API). The plan map is
 * uncontrolled after mount, so this runs once on the server.
 */
export interface CameraView {
  center: { lat: number; lng: number };
  zoom: number;
}

const TILE_PX = 256;
export const CAMERA_MIN_ZOOM = 1;
/** Satellite imagery is usually sharp to 19-20; further in is just blur. */
export const CAMERA_MAX_ZOOM = 20;
/** Used when the boundary has no extent (single point) or is unusable. */
export const CAMERA_FALLBACK_ZOOM = 19;
/**
 * Conservative phone viewport: sizing to the smallest screen means the whole
 * plot is also visible on larger ones (just a little smaller).
 */
export const CAMERA_DEFAULT_VIEWPORT = { width: 390, height: 640 } as const;
/** Share of the viewport the plot may fill; the rest is room for floating controls. */
const FILL = 0.7;

const mercatorY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 * Math.log((1 + s) / (1 - s));
};
const inverseMercatorY = (y: number) =>
  ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

export function cameraForRing(
  ring: readonly (readonly [lng: number, lat: number])[],
  viewport: { width: number; height: number } = CAMERA_DEFAULT_VIEWPORT,
): CameraView | null {
  const pts = ring.filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat));
  if (pts.length === 0) return null;
  const lngs = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  if (Math.abs(maxLat) > 85 || Math.abs(minLat) > 85) return null;

  const yMin = mercatorY(minLat);
  const yMax = mercatorY(maxLat);
  const center = {
    lat: inverseMercatorY((yMin + yMax) / 2),
    lng: (minLng + maxLng) / 2,
  };

  // Share of the whole (square) mercator world the bounds span in each axis.
  const xFrac = (maxLng - minLng) / 360;
  const yFrac = (yMax - yMin) / (2 * Math.PI);
  const zoomFor = (frac: number, px: number) =>
    frac > 0 ? Math.log2((px * FILL) / TILE_PX / frac) : Infinity;
  const raw = Math.min(zoomFor(xFrac, viewport.width), zoomFor(yFrac, viewport.height));
  const zoom = Number.isFinite(raw)
    ? Math.min(CAMERA_MAX_ZOOM, Math.max(CAMERA_MIN_ZOOM, Math.floor(raw)))
    : CAMERA_FALLBACK_ZOOM;
  return { center, zoom };
}
