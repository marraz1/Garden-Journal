/**
 * Pure maths for an uploaded-image garden background (no I/O, no framework).
 *
 * The image centre is the garden origin. Image pixel `(u, v)` (v grows
 * downward) maps to local metres as `x = (u - W/2) * mpp`, `y = (H/2 - v) * mpp`,
 * so image up is plan north. A fixed synthetic origin ({@link IMAGE_GARDEN_ORIGIN},
 * lat/lng 0/0) lets the existing geometry (`geo.ts`, `garden-boundary.ts`,
 * `lawn-sync.ts`) work unchanged: `toLocal`/`toLngLat` are reused, not copied.
 * `mpp` means metres per pixel.
 *
 * Error codes are typed strings that later map to `errors.*` keys.
 */
import { toLngLat, toLocal, type GeoOrigin, type LngLat, type LocalPoint } from "@/lib/geo";

/** Fixed origin of every image garden; at the equator the projection is isotropic. */
export const IMAGE_GARDEN_ORIGIN: GeoOrigin = { lat: 0, lng: 0 };

export const MIN_MPP = 0.001;
export const MAX_MPP = 20;
export const MIN_REAL_WIDTH_M = 1;
export const MAX_REAL_WIDTH_M = 5000;
export const MIN_IMAGE_SIDE_PX = 64;
export const MAX_IMAGE_SIDE_PX = 6000;
/** Shortest usable reference line, in image pixels. */
export const MIN_REFERENCE_LINE_PX = 20;
/**
 * Slack (metres) when testing "inside the image". Rings arrive as lng/lat and
 * round-trip through `toLocal`; float noise is ~1e-9 m, so 1 mm absorbs it
 * without admitting any visibly outside vertex.
 */
export const IMAGE_BOUNDS_TOLERANCE_M = 1e-3;

export type ImageSize = { widthPx: number; heightPx: number };
/** Pixel position; `[u, v]` with the origin at the image's top-left corner. */
export type PixelPoint = readonly [u: number, v: number];

export type ImagePlanError =
  | "imageSizeInvalid"
  | "referenceInvalid"
  | "referenceTooShort"
  | "referenceOutsideImage"
  | "lengthInvalid"
  | "widthInvalid"
  | "scaleOutOfRange"
  | "ringInvalid"
  | "ringOutsideImage"
  | "urlInvalid";

export type ImageScale = { ok: true; mpp: number } | { ok: false; error: ImagePlanError };
export type ImageFrame = {
  ok: true;
  mpp: number;
  widthM: number;
  heightM: number;
};

const isFinitePositive = (n: number) => Number.isFinite(n) && n > 0;

/** `null` if the pixel dimensions are integers within 64..6000. */
function sizeError(size: ImageSize): "imageSizeInvalid" | null {
  for (const side of [size.widthPx, size.heightPx]) {
    if (!Number.isInteger(side) || side < MIN_IMAGE_SIDE_PX || side > MAX_IMAGE_SIDE_PX) {
      return "imageSizeInvalid";
    }
  }
  return null;
}

function mppError(mpp: number): "scaleOutOfRange" | null {
  return Number.isFinite(mpp) && mpp >= MIN_MPP && mpp <= MAX_MPP ? null : "scaleOutOfRange";
}

/** Pixel -> local metres from the image centre (`x` east, `y` north). */
export function pixelToLocal(p: PixelPoint, size: ImageSize, mpp: number): LocalPoint {
  return [(p[0] - size.widthPx / 2) * mpp, (size.heightPx / 2 - p[1]) * mpp];
}

/** Local metres -> pixel. Exact inverse of {@link pixelToLocal}. */
export function localToPixel(p: LocalPoint, size: ImageSize, mpp: number): PixelPoint {
  return [p[0] / mpp + size.widthPx / 2, size.heightPx / 2 - p[1] / mpp];
}

/** Pixel -> synthetic lng/lat, for feeding the existing geo code. */
export function pixelToLngLat(p: PixelPoint, size: ImageSize, mpp: number): LngLat {
  return toLngLat(pixelToLocal(p, size, mpp), IMAGE_GARDEN_ORIGIN);
}

/** Synthetic lng/lat -> pixel. */
export function lngLatToPixel(p: LngLat, size: ImageSize, mpp: number): PixelPoint {
  return localToPixel(toLocal(p, IMAGE_GARDEN_ORIGIN), size, mpp);
}

/**
 * Metres-per-pixel from a drawn reference line of known real length.
 *
 * Caller contract: this checks only the mpp range (`mppError`), NOT the frame
 * cap (no side of the picture may exceed `MAX_FRAME_SIDE_M`). Anything that
 * stores or uses the result MUST pass `scale.mpp` through `frameFromScale`
 * (as `resolveScale` does and the server does on the stored mpp) and use the
 * frame it returns. Kept as two steps so a line check can be unit-tested apart
 * from the picture size; the only production caller is `resolveScale`.
 */
export function scaleFromReferenceLine(
  a: PixelPoint,
  b: PixelPoint,
  lengthM: number,
  size: ImageSize,
): ImageScale {
  const bad = sizeError(size);
  if (bad) return { ok: false, error: bad };
  if (![...a, ...b].every(Number.isFinite)) return { ok: false, error: "referenceInvalid" };
  if (!isFinitePositive(lengthM)) return { ok: false, error: "lengthInvalid" };
  const inside = (p: PixelPoint) =>
    p[0] >= 0 && p[0] <= size.widthPx && p[1] >= 0 && p[1] <= size.heightPx;
  if (!inside(a) || !inside(b)) return { ok: false, error: "referenceOutsideImage" };
  const px = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (px < MIN_REFERENCE_LINE_PX) return { ok: false, error: "referenceTooShort" };
  const mpp = lengthM / px;
  const range = mppError(mpp);
  return range ? { ok: false, error: range } : { ok: true, mpp };
}

/**
 * Largest real side of any frame (width AND height), metres. Equals the real
 * width cap. Why: `boundaryLimitError` (garden-boundary.ts) rejects ring
 * centres more than 5 km from the origin. With both sides <= 5000 m every
 * point of the frame is at most hypot(2500, 2500) ~ 3536 m from the centre, so
 * the distance limit can never trigger for an image garden. The 1000 ha AREA
 * limit can still be exceeded by a ring traced around all of a 5 km frame
 * (25e6 m2); that surfaces as `boundaryTooLarge` from `computeBoundary`.
 */
export const MAX_FRAME_SIDE_M = MAX_REAL_WIDTH_M;

type FrameResult = ImageFrame | { ok: false; error: ImagePlanError };

function buildFrame(mpp: number, size: ImageSize): FrameResult {
  const widthM = size.widthPx * mpp;
  const heightM = size.heightPx * mpp;
  if (widthM > MAX_FRAME_SIDE_M || heightM > MAX_FRAME_SIDE_M) {
    return { ok: false, error: "scaleOutOfRange" };
  }
  return { ok: true, mpp, widthM, heightM };
}

/**
 * Width mode: the real width of the whole image is known; the aspect ratio is
 * locked, so the same mpp applies to the height. The derived height must also
 * be <= {@link MAX_FRAME_SIDE_M} (`scaleOutOfRange` otherwise).
 */
export function frameFromWidth(realWidthM: number, size: ImageSize): FrameResult {
  const bad = sizeError(size);
  if (bad) return { ok: false, error: bad };
  if (
    !Number.isFinite(realWidthM) ||
    realWidthM < MIN_REAL_WIDTH_M ||
    realWidthM > MAX_REAL_WIDTH_M
  ) {
    return { ok: false, error: "widthInvalid" };
  }
  const mpp = realWidthM / size.widthPx;
  const range = mppError(mpp);
  if (range) return { ok: false, error: range };
  const frame = buildFrame(mpp, size);
  // Keep the caller's exact width rather than mpp * widthPx float noise.
  return frame.ok ? { ...frame, widthM: realWidthM } : frame;
}

/**
 * Real-world extent of an image at a known scale (also validates the scale).
 * Width and height must both be <= {@link MAX_FRAME_SIDE_M}.
 */
export function frameFromScale(mpp: number, size: ImageSize): FrameResult {
  const bad = sizeError(size) ?? mppError(mpp);
  if (bad) return { ok: false, error: bad };
  return buildFrame(mpp, size);
}

/**
 * Accepts a lng/lat ring only if every vertex lies inside the image rectangle
 * (edges included, with {@link IMAGE_BOUNDS_TOLERANCE_M} slack). A convex
 * rectangle contains the polygon iff it contains all vertices.
 *
 * Run this AFTER `validateBoundary` (geo.ts): that check owns shape rules
 * (self-intersection, minimum area). This one only guards the frame, plus
 * basic input sanity: at least 3 vertices and lat in -90..90 / lng in
 * -180..180 (`toLocal` would otherwise silently wrap an out-of-range lng back
 * into the frame). Violations return `ringInvalid`.
 */
export function ringInsideImage(
  ring: readonly LngLat[],
  size: ImageSize,
  mpp: number,
): { ok: true } | { ok: false; error: ImagePlanError } {
  const bad = sizeError(size) ?? mppError(mpp);
  if (bad) return { ok: false, error: bad };
  if (ring.length < 3) return { ok: false, error: "ringInvalid" };
  for (const [lng, lat] of ring) {
    if (!(lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90)) {
      return { ok: false, error: "ringInvalid" };
    }
  }
  const halfW = (size.widthPx * mpp) / 2 + IMAGE_BOUNDS_TOLERANCE_M;
  const halfH = (size.heightPx * mpp) / 2 + IMAGE_BOUNDS_TOLERANCE_M;
  for (const p of ring) {
    const [x, y] = toLocal(p, IMAGE_GARDEN_ORIGIN);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > halfW || Math.abs(y) > halfH) {
      return { ok: false, error: "ringOutsideImage" };
    }
  }
  return { ok: true };
}

// Assumption: a Blob store host has exactly ONE label before this suffix
// (`<storeId>.public.blob.vercel-storage.com`). That follows the @vercel/blob SDK
// source, it is not a published contract; if Vercel adds sub-labels, relax the
// `label.includes(".")` check below. Which store is ours is decided elsewhere
// (`expectedBlobHost`, IMG-05); this check only bounds the family of hosts.
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";
/** Whitespace and C0/C1 controls (incl. NUL, tab, CR/LF) anywhere in the raw input. */
const BAD_RAW_CHARS = /[\s\u0000-\u001f\u007f-\u009f]/;

/**
 * Strict normalisation of a background URL; returns the string to STORE, or
 * null if rejected. Callers must persist the returned value (it is `u.href`),
 * never the raw input.
 *
 * Rule chosen: the raw input must be byte-equal to `new URL(input).href`, so
 * anything `URL` would silently repair (surrounding whitespace, `https:/host`,
 * `https:host`, ideographic dots, `:443`, uppercase host, dot segments) is
 * rejected instead of accepted in a different form. Additionally rejected:
 * whitespace/control characters, any `%25` (double encoding), non-https,
 * credentials, a port, a host that is not exactly `<one-label>` +
 * `.public.blob.vercel-storage.com` (Blob store hosts are a single label),
 * encoded traversal/backslashes, and a path that does not start with
 * `/` + `requiredPrefix` in its RAW (undecoded) form. `requiredPrefix` looks
 * like `backgrounds/<userId>/`: no leading slash, trailing slash required.
 */
export function normalizeBackgroundUrl(url: string, requiredPrefix: string): string | null {
  // Also covers the empty prefix (it does not end with "/").
  if (requiredPrefix.startsWith("/") || !requiredPrefix.endsWith("/")) return null;
  if (BAD_RAW_CHARS.test(url) || url.includes("%25")) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.href !== url) return null;
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  // A query or fragment would make two URLs name one blob; stored URLs are bare.
  if (u.search || u.hash || url.includes("?") || url.includes("#")) return null;
  const label = u.hostname.slice(0, -BLOB_HOST_SUFFIX.length);
  if (!u.hostname.endsWith(BLOB_HOST_SUFFIX) || label.length === 0 || label.includes(".")) {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  if (BAD_RAW_CHARS.test(path)) return null; // %00, %0a, ...
  if (path.split("/").includes("..") || path.includes("\\")) return null;
  const want = `/${requiredPrefix}`;
  return u.pathname.startsWith(want) && path.startsWith(want) ? u.href : null;
}

/** Boolean form of {@link normalizeBackgroundUrl}. Store the normalised URL, not the input. */
export function isAllowedBackgroundUrl(url: string, requiredPrefix: string): boolean {
  return normalizeBackgroundUrl(url, requiredPrefix) !== null;
}
