import imageCompression from "browser-image-compression";
import { MAX_IMAGE_SIDE_PX, MIN_IMAGE_SIDE_PX } from "@/lib/image-plan";
import { BACKGROUND_MAX_BYTES } from "@/lib/blob-upload";

export interface PreparedImage {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

const MAX_DIMENSION = 1600;
const MAX_SIZE_MB = 1.2;

/**
 * Shrinks a photo in the browser before it is uploaded. Field conditions mean a
 * slow connection, and a 6 MB phone photo is not worth sending as-is.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const compressed = await imageCompression(file, {
    maxWidthOrHeight: MAX_DIMENSION,
    maxSizeMB: MAX_SIZE_MB,
    useWebWorker: true,
    fileType: "image/jpeg",
    initialQuality: 0.82,
  });

  const previewUrl = URL.createObjectURL(compressed);
  const { width, height } = await readDimensions(previewUrl);

  return { file: compressed, previewUrl, width, height };
}

function readDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    // A failed probe should not block the upload; fall back to unknown size.
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = url;
  });
}

const BG_MAX_DIMENSION = 2400;
const BG_TARGET_MB = 3;
const BG_QUALITY = 0.85;

/** Input types we attempt to decode. HEIC/HEIF only decode in some browsers. */
const BG_INPUT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

export type BackgroundImageErrorCode = "imageUnreadable" | "imageTooSmall" | "imageTooLarge";

/** Typed failure; `code` is a key under `errors.*` in the message catalogs. */
export class BackgroundImageError extends Error {
  constructor(readonly code: BackgroundImageErrorCode) {
    super(code);
    this.name = "BackgroundImageError";
  }
}

export interface PreparedBackground {
  file: File;
  previewUrl: string;
  widthPx: number;
  heightPx: number;
}

/** Whether we even try to decode this file (empty `type` is not trusted). */
export function isSupportedBackgroundInput(file: Pick<File, "type">): boolean {
  return BG_INPUT_TYPES.includes(file.type.toLowerCase());
}

/**
 * Output type. Transparent screenshots/sketches (PNG) go to WebP so alpha is not
 * flattened to black by JPEG; everything else is JPEG, which every browser's
 * canvas can encode (Safari silently falls back to PNG for WebP, handled below).
 */
export function backgroundOutputType(inputType: string): "image/jpeg" | "image/webp" {
  return inputType.toLowerCase() === "image/png" ? "image/webp" : "image/jpeg";
}

/**
 * Checks the REAL post-compression pixels (never the pre-compression ones).
 * 0x0 / NaN means the browser could not decode it; sides must be within the
 * image-plan limits so the later scale maths accepts the result.
 */
export function checkBackgroundSize(
  widthPx: number,
  heightPx: number,
): BackgroundImageErrorCode | null {
  for (const side of [widthPx, heightPx]) {
    if (!Number.isInteger(side) || side <= 0) return "imageUnreadable";
  }
  for (const side of [widthPx, heightPx]) {
    if (side < MIN_IMAGE_SIDE_PX) return "imageTooSmall";
    if (side > MAX_IMAGE_SIDE_PX) return "imageUnreadable";
  }
  return null;
}

/**
 * Prepares a user photo/sketch/screenshot as a plan background: max side
 * 2400 px, aiming for <= 3 MB (hard cap {@link BACKGROUND_MAX_BYTES}, the route limit).
 *
 * EXIF GPS: browser-image-compression always redraws the pixels onto a canvas
 * and re-encodes them; a canvas export carries no metadata. `preserveExif` is
 * set to false explicitly (also the library default) so a future upgrade or
 * default change cannot silently re-attach EXIF.
 *
 * EXIF orientation: the library reads the orientation tag itself and rotates
 * the canvas accordingly (`exifOrientation` defaults to the file's tag), and
 * the tag is dropped from the output, so the pixels are stored upright. The
 * dimensions are measured from the output, so they are the upright ones.
 * Vitest cannot decode images, so this is verified manually with a real
 * portrait phone photo (see the story's manual check).
 *
 * Known limitation: a PNG with transparency is encoded as WebP to keep alpha,
 * but on a browser whose canvas cannot encode WebP (older Safari) the retry is
 * JPEG and the transparency is flattened (background colour, not alpha).
 *
 * @throws {BackgroundImageError} unreadable/unsupported input (incl. HEIC the
 * browser cannot decode), a tiny image, or a result that is still too heavy.
 */
export async function prepareBackgroundImage(file: File): Promise<PreparedBackground> {
  if (!isSupportedBackgroundInput(file)) throw new BackgroundImageError("imageUnreadable");

  const wanted = backgroundOutputType(file.type);
  let compressed = await compress(file, wanted);
  if (compressed.type !== wanted) {
    // Browser fell back to another encoder (e.g. Safari + WebP -> PNG).
    compressed = await compress(file, "image/jpeg");
  }
  if (compressed.type !== "image/jpeg" && compressed.type !== "image/webp") {
    throw new BackgroundImageError("imageUnreadable");
  }
  if (compressed.size > BACKGROUND_MAX_BYTES) throw new BackgroundImageError("imageTooLarge");

  const previewUrl = URL.createObjectURL(compressed);
  const { width, height } = await readDimensions(previewUrl);
  const bad = checkBackgroundSize(width, height);
  if (bad) {
    URL.revokeObjectURL(previewUrl);
    throw new BackgroundImageError(bad);
  }

  return { file: compressed, previewUrl, widthPx: width, heightPx: height };
}

async function compress(file: File, fileType: string): Promise<File> {
  try {
    return await imageCompression(file, {
      maxWidthOrHeight: BG_MAX_DIMENSION,
      maxSizeMB: BG_TARGET_MB,
      useWebWorker: true,
      fileType,
      initialQuality: BG_QUALITY,
      preserveExif: false,
    });
  } catch {
    throw new BackgroundImageError("imageUnreadable");
  }
}
