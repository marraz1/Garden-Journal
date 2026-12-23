/**
 * Outline maths of the image wizard. Pure: no React, no Maps.
 *
 * The outline is stored in IMAGE PIXELS, not metres or lng/lat. Going back to
 * the scale step and changing the scale then keeps every corner on the same
 * feature of the picture; the lng/lat ring the editor and the server need is
 * derived with the current scale (`pixelToLngLat` at {@link IMAGE_GARDEN_ORIGIN}).
 */
import {
  computeBoundary,
  MAX_BOUNDARY_AREA_M2,
  MAX_BOUNDARY_VERTICES,
} from "@/lib/garden-boundary";
import { validateBoundary, type LngLat } from "@/lib/geo";
import {
  IMAGE_GARDEN_ORIGIN,
  lngLatToPixel,
  pixelToLngLat,
  ringInsideImage,
  type ImageSize,
  type PixelPoint,
} from "@/lib/image-plan";

export const MAX_CORNERS = MAX_BOUNDARY_VERTICES;
/** The server's area cap in hectares, for the "too large" hint. */
export const MAX_AREA_HA = MAX_BOUNDARY_AREA_M2 / 10_000;

export type OutlineError =
  | "boundaryInvalid"
  | "boundaryTooSmall"
  | "boundaryTooLarge"
  | "boundaryTooFar"
  | "ringOutsideImage";

/** Outline colour for an error: too small is not a crossing, so it keeps the normal tone. */
export function outlineTone(error: OutlineError | null): "default" | "invalid" {
  return error && error !== "boundaryTooSmall" ? "invalid" : "default";
}

export type OutlineAssessment =
  | { status: "none" }
  | { status: "error"; error: OutlineError }
  | {
      status: "ok";
      areaM2: number;
      perimeterM: number;
      corners: number;
      /** True when no further corner may be added. */
      atLimit: boolean;
    };

export const ringPxToLngLat = (
  ring: readonly PixelPoint[],
  size: ImageSize,
  mpp: number,
): LngLat[] => ring.map((p) => pixelToLngLat(p, size, mpp));

export const lngLatToRingPx = (
  ring: readonly LngLat[],
  size: ImageSize,
  mpp: number,
): PixelPoint[] => ring.map((p) => lngLatToPixel(p, size, mpp));

/** Keeps a pixel inside the image rectangle. Non-finite input collapses to the centre. */
export function clampPixel(p: PixelPoint, size: ImageSize): PixelPoint {
  const c = (v: number, max: number) =>
    Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : max / 2;
  return [c(p[0], size.widthPx), c(p[1], size.heightPx)];
}

/**
 * Starting outline: a rectangle centred in the picture, about a quarter of its
 * area. It is resized to be valid whenever a valid outline can exist: at least
 * {@link SEED_MIN_AREA_M2} (the server minimum is 1 m2, with margin) and at
 * most half the 1000 ha cap, never larger than the picture itself. If the
 * whole picture is below the 1 m2 minimum no valid outline exists; the full
 * frame is returned and the step then shows "too small" (no throw).
 */
export const SEED_MIN_AREA_M2 = 2;

export function seedRingPx(size: ImageSize, mpp: number): PixelPoint[] {
  const cx = size.widthPx / 2;
  const cy = size.heightPx / 2;
  const frameM2 = size.widthPx * size.heightPx * mpp * mpp;
  let k = 1; // 1 = half the width and height (a quarter of the area)
  if (Number.isFinite(frameM2) && frameM2 > 0) {
    const target = Math.min(
      Math.max(frameM2 / 4, SEED_MIN_AREA_M2),
      MAX_BOUNDARY_AREA_M2 / 2,
      frameM2,
    );
    k = Math.sqrt(target / (frameM2 / 4)); // at most 2 = the full frame
  }
  const hw = (size.widthPx / 4) * k;
  const hh = (size.heightPx / 4) * k;
  return [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
}

/**
 * Single source of truth for "may the user continue with this outline". It
 * runs the same `computeBoundary` (fixed image origin) and `ringInsideImage`
 * the server action runs, in the same order, so the verdict shown is the
 * verdict `createGardenFromImage` will reach. Perimeter comes from the same
 * `validateBoundary` call `computeBoundary` makes.
 */
export function assessImageOutline(
  ringPx: readonly PixelPoint[] | null,
  size: ImageSize,
  mpp: number,
): OutlineAssessment {
  if (!ringPx || ringPx.length === 0) return { status: "none" };
  if (ringPx.length > MAX_CORNERS) return { status: "error", error: "boundaryInvalid" };
  const ring = ringPxToLngLat(ringPx, size, mpp);
  const computed = computeBoundary(
    { type: "Polygon", coordinates: [ring.map((p) => [p[0], p[1]] as [number, number])] },
    IMAGE_GARDEN_ORIGIN,
  );
  if (!computed.ok) return { status: "error", error: computed.error };
  if (!ringInsideImage(ring, size, mpp).ok) return { status: "error", error: "ringOutsideImage" };
  const metrics = validateBoundary(ring, IMAGE_GARDEN_ORIGIN);
  if (!metrics.ok) return { status: "error", error: "boundaryInvalid" };
  return {
    status: "ok",
    areaM2: metrics.areaM2,
    perimeterM: metrics.perimeterM,
    corners: metrics.corners,
    atLimit: metrics.corners >= MAX_CORNERS,
  };
}
