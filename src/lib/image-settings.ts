/**
 * Pure helpers for editing an image garden in Settings (no I/O, no React, no
 * Google). The server stays the authority (`updateGardenBoundary`,
 * `updateGardenBackground` re-validate everything); these only let the form
 * say "no" early and send the right payload.
 */
import type { ImagePlan } from "@/lib/plan/image-garden";
import { lngLatToPixel, ringInsideImage, type ImageSize, type PixelPoint } from "@/lib/image-plan";
import type { LngLat } from "@/lib/geo";

/** An image garden's stored picture, as Settings needs it. `src` is null if the URL failed the origin check. */
export interface StoredImage extends ImagePlan {
  /** Blob key; derived from the URL when the row predates the column. */
  pathname: string | null;
}

/**
 * The blob key of a stored URL: the row's own value, else the URL's path
 * (`validateBackground` requires the two to agree anyway). Null if neither.
 */
export function backgroundPathnameOf(
  src: string | null,
  stored: string | null | undefined,
): string | null {
  if (stored) return stored;
  if (!src) return null;
  try {
    const p = decodeURIComponent(new URL(src).pathname).replace(/^\//, "");
    return p === "" ? null : p;
  } catch {
    return null;
  }
}

/** Typed scale input prefilled with the current picture width, so "change scale" starts where it is. */
export function currentWidthText(size: ImageSize, mpp: number): string {
  // 6 significant digits keep the scale to within ~1e-5 and read as a normal number.
  return String(Number((size.widthPx * mpp).toPrecision(6)));
}

/** Relative scale change below which a save would be a no-op (typed width loses digits). */
export const SCALE_UNCHANGED_EPSILON = 1e-4;

export function scaleChanged(currentMpp: number, nextMpp: number): boolean {
  return Math.abs(nextMpp - currentMpp) / currentMpp > SCALE_UNCHANGED_EPSILON;
}

/** The stored outline (open lng/lat ring) in pixels of the stored picture. */
export function storedRingPx(ring: readonly LngLat[], size: ImageSize, mpp: number): PixelPoint[] {
  return ring.map((p) => lngLatToPixel(p, size, mpp));
}

/** Order-sensitive equality of two pixel rings; the unsaved-changes check. */
export function sameRingPx(
  a: readonly PixelPoint[] | null,
  b: readonly PixelPoint[] | null,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
}

/**
 * Whether the stored outline still lies inside a picture of `size` at `mpp`
 * (metres stay put, the picture re-centres). Objects are checked by the
 * server, which alone sees them under the garden lock.
 */
export function outlineFitsNewFrame(
  ring: readonly LngLat[],
  size: ImageSize,
  mpp: number,
): boolean {
  return ringInsideImage(ring, size, mpp).ok;
}

/** Wire format of `updateGardenBackground`. */
export function backgroundPayload(
  file: { url: string; pathname: string },
  size: ImageSize,
  mPerPx: number,
) {
  return {
    background: {
      url: file.url,
      pathname: file.pathname,
      widthPx: size.widthPx,
      heightPx: size.heightPx,
      mPerPx,
    },
  };
}
