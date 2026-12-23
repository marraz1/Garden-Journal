/**
 * Pure (no I/O) validation shared by the image-garden server actions
 * (`src/actions/garden-image.ts`), so it is unit-testable without a database.
 *
 * Wire format decisions:
 * - The boundary arrives as a GeoJSON ring in synthetic lng/lat (what
 *   `pixelToLngLat` produces against `IMAGE_GARDEN_ORIGIN`), the same shape the
 *   map flow and `updateGardenBoundary` already use. The server never trusts a
 *   client area; it recomputes everything from the ring.
 * - The background is `{url, pathname, widthPx, heightPx, mPerPx}`. The frame
 *   is recomputed with `frameFromScale`; the client's derived sizes are not read.
 */
import { z } from "zod";
import { backgroundPathPrefix, isBackgroundPathAllowed } from "@/lib/blob-upload";
import { boundarySchema, createGardenFromMapSchema } from "@/lib/garden-boundary";
import { rectToRing } from "@/lib/lawn";
import {
  frameFromScale,
  IMAGE_BOUNDS_TOLERANCE_M,
  normalizeBackgroundUrl,
  type ImageFrame,
} from "@/lib/image-plan";
import type { LngLat } from "@/lib/geo";
import { linkV1PlanSchema } from "@/lib/v1-migration";
import type { Geometry } from "@/lib/validation";

export const BACKGROUND_URL_MAX = 2048;
export const BACKGROUND_PATHNAME_MAX = 512;

export const backgroundInputSchema = z.object({
  url: z.string().max(BACKGROUND_URL_MAX),
  pathname: z.string().max(BACKGROUND_PATHNAME_MAX),
  widthPx: z.number(),
  heightPx: z.number(),
  mPerPx: z.number(),
});
export type BackgroundInput = z.infer<typeof backgroundInputSchema>;

/** Name/address/boundary exactly as the map flow, plus the background. */
export const createGardenFromImageSchema = createGardenFromMapSchema.extend({
  boundary: boundarySchema,
  background: backgroundInputSchema,
});

/**
 * Linking a V1 grid plan onto a picture: the V1 placement (cell size, rotation,
 * offset in metres from the picture centre) and the plot outline, plus the
 * picture. Same shape as the map link, so the same transform applies.
 */
export const linkV1PlanToImageSchema = linkV1PlanSchema.extend({
  background: backgroundInputSchema,
});

export const updateGardenBackgroundSchema = z.object({ background: backgroundInputSchema });

/** What gets persisted for a validated background. */
export type ValidBackground = {
  url: string;
  pathname: string;
  widthPx: number;
  heightPx: number;
  mPerPx: number;
  frame: ImageFrame;
};

export type BackgroundError = "backgroundUrlInvalid" | "backgroundScaleInvalid";

/**
 * Host of the configured Blob store, derived from `BLOB_READ_WRITE_TOKEN`
 * (`vercel_blob_rw_<storeId>_<secret>` -> `<storeid>.public.blob.vercel-storage.com`).
 * Null when the token is absent or not in that shape (tests, local dev).
 */
export function expectedBlobHost(token: string | undefined): string | null {
  const m = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(token ?? "");
  return m ? `${m[1].toLowerCase()}.public.blob.vercel-storage.com` : null;
}

export const discardPendingBackgroundSchema = z.object({
  url: z.string().max(BACKGROUND_URL_MAX),
  pathname: z.string().max(BACKGROUND_PATHNAME_MAX),
});

/**
 * True only for a file this user's own upload route could have produced:
 * under `backgrounds/<userId>/`, on the configured store (when known), with the
 * URL's own path equal to the pathname. Used before deleting a never-saved
 * upload, so a client can only ever discard its own pending files.
 */
export function isOwnBackgroundFile(
  input: { url: string; pathname: string },
  userId: string,
  storeHost: string | null,
): boolean {
  const url = normalizeBackgroundUrl(input.url, backgroundPathPrefix(userId));
  if (!url) return false;
  const parsed = new URL(url);
  if (storeHost && parsed.hostname !== storeHost) return false;
  return (
    isBackgroundPathAllowed(input.pathname, userId) &&
    decodeURIComponent(parsed.pathname) === `/${input.pathname}`
  );
}

/**
 * Validates a client-supplied background for `userId`.
 *
 * Ownership: the path prefix `backgrounds/<userId>/` proves the file was
 * uploaded through OUR upload route for this user (the route mints tokens only
 * for that prefix). It does not prove the store: any Vercel store host passes
 * the generic host check. When the store host is known (`storeHost`, from the
 * server's own token) the URL must be on it; when it is not, only the prefix is
 * enforced, so tests and local dev still work.
 */
export function validateBackground(
  input: BackgroundInput,
  userId: string,
  storeHost: string | null,
): { ok: true; background: ValidBackground } | { ok: false; error: BackgroundError } {
  const url = normalizeBackgroundUrl(input.url, backgroundPathPrefix(userId));
  if (!url) return { ok: false, error: "backgroundUrlInvalid" };
  const parsed = new URL(url);
  if (storeHost && parsed.hostname !== storeHost) {
    return { ok: false, error: "backgroundUrlInvalid" };
  }
  // The stored pathname is the blob key used for deletion; it must be the URL's own path.
  if (
    !isBackgroundPathAllowed(input.pathname, userId) ||
    decodeURIComponent(parsed.pathname) !== `/${input.pathname}`
  ) {
    return { ok: false, error: "backgroundUrlInvalid" };
  }
  const frame = frameFromScale(input.mPerPx, { widthPx: input.widthPx, heightPx: input.heightPx });
  if (!frame.ok) return { ok: false, error: "backgroundScaleInvalid" };
  return {
    ok: true,
    background: {
      url,
      pathname: input.pathname,
      widthPx: input.widthPx,
      heightPx: input.heightPx,
      mPerPx: input.mPerPx,
      frame,
    },
  };
}

type Extent = { minX: number; maxX: number; minY: number; maxY: number };

/** Axis-aligned extent in local metres (thickness of points/lines included). */
export function geometryExtent(g: Geometry): Extent | null {
  if (g === null || typeof g !== "object") return null;
  const pts: [number, number][] = [];
  let pad = 0;
  switch (g.type) {
    case "point":
      pts.push([g.x, g.y]);
      pad = g.r ?? 0;
      break;
    case "rect":
      for (const p of rectToRing(g)) pts.push([p[0], p[1]]);
      break;
    case "polygon":
      for (const p of g.points) pts.push([p[0], p[1]]);
      break;
    case "line":
      for (const p of g.points) pts.push([p[0], p[1]]);
      pad = (g.width ?? 0) / 2;
      break;
    case "multipolygon":
      for (const poly of g.polygons) for (const p of poly.outer) pts.push([p[0], p[1]]);
      break;
  }
  if (pts.length === 0 || !pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) {
    return null;
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    minX: Math.min(...xs) - pad,
    maxX: Math.max(...xs) + pad,
    minY: Math.min(...ys) - pad,
    maxY: Math.max(...ys) + pad,
  };
}

/**
 * True if every geometry lies inside the frame centred on the origin. A
 * geometry that cannot be measured counts as not fitting (fail closed).
 */
export function geometriesFitFrame(geometries: readonly unknown[], frame: ImageFrame): boolean {
  const halfW = frame.widthM / 2 + IMAGE_BOUNDS_TOLERANCE_M;
  const halfH = frame.heightM / 2 + IMAGE_BOUNDS_TOLERANCE_M;
  return geometries.every((raw) => {
    const e = geometryExtent(raw as Geometry);
    return (
      e !== null &&
      [e.minX, e.maxX, e.minY, e.maxY].every(Number.isFinite) &&
      e.minX >= -halfW &&
      e.maxX <= halfW &&
      e.minY >= -halfH &&
      e.maxY <= halfH
    );
  });
}

/** Stored/normalised GeoJSON ring (`number[][]`) as typed lng/lat vertices. */
export function toLngLatRing(ring: readonly number[][] | undefined): LngLat[] {
  return (ring ?? []).map((p) => [p[0], p[1]] as const);
}

/**
 * The image frame of a garden row, or null for map and V1 gardens (any
 * background column unset) and for a stored scale that no longer validates.
 * Object writes call this under the garden lock to know whether to enforce the
 * frame.
 */
export function imageFrameOf(
  row:
    | {
        backgroundWidthPx?: number | null;
        backgroundHeightPx?: number | null;
        backgroundMPerPx?: number | null;
      }
    | null
    | undefined,
): ImageFrame | null {
  const w = row?.backgroundWidthPx;
  const h = row?.backgroundHeightPx;
  const mpp = row?.backgroundMPerPx;
  if (w == null || h == null || mpp == null) return null;
  const frame = frameFromScale(mpp, { widthPx: w, heightPx: h });
  return frame.ok ? frame : null;
}
