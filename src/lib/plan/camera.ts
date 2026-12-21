import { cameraForRing, CAMERA_FALLBACK_ZOOM, type CameraView } from "@/lib/maps/camera";

/** The garden columns the plan needs; structural so tests need no database. */
export interface PlanGardenGeo {
  boundary: { type: "Polygon"; coordinates: number[][][] } | null;
  originLat: number | null;
  originLng: number | null;
}

/**
 * Camera for a V2 garden, or null for a V1 garden (`boundary` null), which keeps
 * rendering the old grid plan. The boundary is the V2 marker; a garden whose
 * boundary exists but is unusable falls back to its origin, then to null.
 */
export function resolvePlanCamera(garden: PlanGardenGeo): CameraView | null {
  if (!garden.boundary) return null;
  const ring = garden.boundary.coordinates?.[0];
  if (Array.isArray(ring)) {
    const cam = cameraForRing(ring as [number, number][]);
    if (cam) return cam;
  }
  if (
    garden.originLat !== null &&
    garden.originLng !== null &&
    Number.isFinite(garden.originLat) &&
    Number.isFinite(garden.originLng)
  ) {
    return {
      center: { lat: garden.originLat, lng: garden.originLng },
      zoom: CAMERA_FALLBACK_ZOOM,
    };
  }
  return null;
}
