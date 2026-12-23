import { backgroundPathPrefix } from "@/lib/blob-upload";
import { geometryExtent } from "@/lib/garden-image";
import { toLngLat, toLocal, type GeoOrigin } from "@/lib/geo";
import { IMAGE_GARDEN_ORIGIN, normalizeBackgroundUrl } from "@/lib/image-plan";
import { CAMERA_FALLBACK_ZOOM, cameraForRing } from "@/lib/maps/camera";
import { resolvePlanCamera, type PlanGardenGeo } from "@/lib/plan/camera";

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
 * The image plan of a garden, or null for former map and V1 gardens (`background_url`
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

/** The garden columns the plan surface needs: the picture columns plus the boundary and origin. */
export type PlanSurfaceColumns = ImageGardenColumns & PlanGardenGeo;

/**
 * What the V2 plan (and the object picker) draws objects on. Every V2 garden
 * is drawn by the image viewport. A garden with a picture shows it; a garden
 * that was created on the old satellite map has no picture, so it gets a blank
 * frame (`blank`) around its boundary and the viewport draws no background.
 * Its boundary, objects and everything hanging off them are untouched.
 */
export interface PlanSurface {
  image: ImagePlan;
  /** No picture: the viewport shows the plain plan (`backgroundHidden`). */
  blank: boolean;
  /** Initial view, in the synthetic 0/0 frame the image camera speaks. */
  center: { lat: number; lng: number };
  zoom: number;
}

const BLANK_FRAME_PX = 2000;
/** The blank frame reaches this much further than the outermost boundary corner. */
const BLANK_FRAME_MARGIN = 1.5;
const BLANK_FRAME_PAD_M = 20;
const BLANK_FRAME_MIN_HALF_M = 40;
const BLANK_FRAME_MAX_HALF_M = 10_000;

/**
 * Furthest distance from the origin (metres) any stored object reaches, so the
 * blank frame of a former map garden also covers objects drawn outside the
 * outline. Geometries that cannot be measured are ignored; the result is
 * always finite and >= 0.
 */
export function objectsReachM(geometries: readonly unknown[]): number {
  let reach = 0;
  for (const g of geometries) {
    let e: ReturnType<typeof geometryExtent>;
    try {
      e = geometryExtent(g as Parameters<typeof geometryExtent>[0]);
    } catch {
      // Malformed stored geometry must not take the plan page down.
      continue;
    }
    if (!e) continue;
    for (const v of [e.minX, e.maxX, e.minY, e.maxY]) {
      if (Number.isFinite(v)) reach = Math.max(reach, Math.abs(v));
    }
  }
  return reach;
}

/** True when the plan shows the V2 surface, i.e. the garden is not a V1 grid garden. */
export function hasPlanSurface(garden: PlanSurfaceColumns): boolean {
  return resolvePlanSurface(garden) !== null;
}

/**
 * Plan surface of a V2 garden, or null for a V1 garden (no boundary), which
 * keeps the grid plan.
 *
 * A garden WITH a picture (`resolveImagePlan`) is unchanged. Any other garden
 * with a boundary is a former map garden: its ring is re-expressed from its own
 * origin into the synthetic origin (local metres are unchanged, so every stored
 * object keeps its place) and the blank frame is sized to contain the ring with
 * room to pan. `objectReachM` (see `objectsReachM`) widens the frame so
 * far-out objects stay reachable; it only matters for the blank frame and is
 * clamped like the ring. A garden whose picture columns are incomplete lands here too
 * (its boundary is already in the synthetic frame), so it still opens.
 */
export function resolvePlanSurface(
  garden: PlanSurfaceColumns,
  objectReachM = 0,
): PlanSurface | null {
  if (!garden.boundary) return null;
  const image = resolveImagePlan(garden);
  if (image) {
    const camera = resolvePlanCamera(garden);
    return camera ? { image, blank: false, center: camera.center, zoom: camera.zoom } : null;
  }

  const outer = garden.boundary.coordinates?.[0];
  const ring: [number, number][] = Array.isArray(outer)
    ? outer
        .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map((p) => [p[0], p[1]])
    : [];
  const hasOrigin =
    garden.originLat !== null &&
    garden.originLng !== null &&
    Number.isFinite(garden.originLat) &&
    Number.isFinite(garden.originLng);
  // A picture-less garden stored a real origin; a half-written image garden is already synthetic.
  const from: GeoOrigin =
    garden.backgroundUrl != null || !hasOrigin
      ? IMAGE_PLAN_ORIGIN
      : { lat: garden.originLat as number, lng: garden.originLng as number };
  const local = ring.map((p) => toLocal(p, from));
  const synthetic = local.map((p) => toLngLat(p, IMAGE_PLAN_ORIGIN));
  const view = cameraForRing(synthetic) ?? {
    center: { lat: IMAGE_PLAN_ORIGIN.lat, lng: IMAGE_PLAN_ORIGIN.lng },
    zoom: CAMERA_FALLBACK_ZOOM,
  };

  const ringReach = local.reduce((m, [x, y]) => Math.max(m, Math.abs(x), Math.abs(y)), 0);
  const reach = Math.max(
    Number.isFinite(ringReach) ? ringReach : 0,
    Number.isFinite(objectReachM) && objectReachM > 0 ? objectReachM : 0,
  );
  const half = Math.min(
    BLANK_FRAME_MAX_HALF_M,
    Math.max(BLANK_FRAME_MIN_HALF_M, reach * BLANK_FRAME_MARGIN + BLANK_FRAME_PAD_M),
  );
  return {
    image: {
      src: null,
      widthPx: BLANK_FRAME_PX,
      heightPx: BLANK_FRAME_PX,
      mpp: (2 * half) / BLANK_FRAME_PX,
    },
    blank: true,
    center: view.center,
    zoom: view.zoom,
  };
}
