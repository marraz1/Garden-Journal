import { backgroundPathPrefix } from "@/lib/blob-upload";
import { IMAGE_GARDEN_ORIGIN, normalizeBackgroundUrl } from "@/lib/image-plan";

/** The garden columns an image plan needs; structural so tests need no database. */
export interface ImageGardenColumns {
  ownerId: string;
  backgroundUrl: string | null;
  backgroundWidthPx: number | null;
  backgroundHeightPx: number | null;
  backgroundMPerPx: number | null;
}

/** What the plan page and the object picker hand to the image viewport. */
export interface ImagePlan {
  /** The `normalizeBackgroundUrl` result; null when the stored URL fails it (the viewport then shows its failure state). */
  src: string | null;
  widthPx: number;
  heightPx: number;
  /** Metres per image pixel. */
  mpp: number;
}

/**
 * The image plan of a garden, or null for map and V1 gardens (`background_url`
 * unset). An image garden is exactly one with a stored URL, so a map garden can
 * never be routed here.
 *
 * The file was uploaded by the garden's owner under `backgrounds/<ownerId>/`
 * (create and replace are owner-only), so that is the prefix the URL must have,
 * whoever is looking at the plan. A URL that fails the check is never passed on
 * raw: `src` is null instead.
 */
export function resolveImagePlan(garden: ImageGardenColumns): ImagePlan | null {
  if (garden.backgroundUrl == null) return null;
  const {
    backgroundWidthPx: widthPx,
    backgroundHeightPx: heightPx,
    backgroundMPerPx: mpp,
  } = garden;
  if (widthPx == null || heightPx == null || mpp == null) return null;
  return {
    src: normalizeBackgroundUrl(garden.backgroundUrl, backgroundPathPrefix(garden.ownerId)),
    widthPx,
    heightPx,
    mpp,
  };
}

/** Image gardens always use the synthetic 0/0 origin, whatever a stray row says. */
export const IMAGE_PLAN_ORIGIN = IMAGE_GARDEN_ORIGIN;
