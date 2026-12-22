/**
 * Scale entry of the image wizard: text -> metres per pixel, with exactly the
 * validators the server runs (`image-plan.ts`). Pure.
 */
import {
  frameFromScale,
  frameFromWidth,
  scaleFromReferenceLine,
  type ImageFrame,
  type ImagePlanError,
  type ImageSize,
  type PixelPoint,
} from "@/lib/image-plan";

export type ScaleMode = "line" | "width";

export interface ReferenceLine {
  a: PixelPoint;
  b: PixelPoint;
}

export type ScaleResolution =
  | { ok: true; frame: ImageFrame }
  /** `empty`: nothing typed yet, so the UI shows no error. */
  | { ok: false; error: ImagePlanError; empty: boolean };

/** Nudge step for the line ends, in SCREEN px (shift = big step), like the corner handles. */
export const LINE_KEY_STEP_PX = 4;
export const LINE_KEY_STEP_BIG_PX = 16;

/**
 * Metres typed by a person: "12", "12.5" or "12,5" (decimal comma). Anything
 * else (units, exponent, thousands separators, empty) is NaN, which every
 * validator downstream rejects.
 */
export function parseMetres(text: string): number {
  const t = text.trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

/** Horizontal line across the middle half of the image. */
export function defaultReferenceLine(size: ImageSize): ReferenceLine {
  const v = size.heightPx / 2;
  return { a: [size.widthPx * 0.25, v], b: [size.widthPx * 0.75, v] };
}

export function lineLengthPx(line: ReferenceLine): number {
  return Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]);
}

/**
 * Typed-length fallback for the drag: keep end A and the direction, set the
 * length in image pixels. Null if B would land outside the image or the number
 * is unusable, so the caller keeps the old line.
 */
export function withLineLengthPx(
  line: ReferenceLine,
  lengthPx: number,
  size: ImageSize,
): ReferenceLine | null {
  if (!Number.isFinite(lengthPx) || lengthPx <= 0) return null;
  const cur = lineLengthPx(line);
  const [ux, uy] =
    cur > 0 ? [(line.b[0] - line.a[0]) / cur, (line.b[1] - line.a[1]) / cur] : [1, 0];
  const b: PixelPoint = [line.a[0] + ux * lengthPx, line.a[1] + uy * lengthPx];
  if (b[0] < 0 || b[0] > size.widthPx || b[1] < 0 || b[1] > size.heightPx) return null;
  return { a: line.a, b };
}

/**
 * One scale from either input mode. Both end in `frameFromScale`, the check the
 * server runs on the stored mpp, so what is accepted here is accepted there.
 */
export function resolveScale(input: {
  mode: ScaleMode;
  size: ImageSize;
  line: ReferenceLine | null;
  lengthText: string;
  widthText: string;
}): ScaleResolution {
  const { mode, size } = input;
  if (mode === "width") {
    const empty = input.widthText.trim() === "";
    const frame = frameFromWidth(parseMetres(input.widthText), size);
    return frame.ok ? { ok: true, frame } : { ok: false, error: frame.error, empty };
  }
  const empty = input.lengthText.trim() === "";
  if (!input.line) return { ok: false, error: "referenceInvalid", empty };
  const scale = scaleFromReferenceLine(
    input.line.a,
    input.line.b,
    parseMetres(input.lengthText),
    size,
  );
  if (!scale.ok) return { ok: false, error: scale.error, empty };
  const frame = frameFromScale(scale.mpp, size);
  return frame.ok ? { ok: true, frame } : { ok: false, error: frame.error, empty: false };
}
