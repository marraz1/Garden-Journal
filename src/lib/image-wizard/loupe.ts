import { scaleForZoom, type ImageMatrix } from "@/lib/plan/image-camera";
import type { PixelPoint } from "@/lib/image-plan";

/**
 * Transform for the magnifier: the natural-size `<img>` (transform-origin 0 0)
 * is scaled so image pixel `center` sits in the middle of a `size` px circle at
 * the given camera zoom. Same relation as the main view (`scaleForZoom * mpp`
 * screen px per image px), so the loupe and the view agree on what 4x means.
 */
export function loupeMatrix(
  center: PixelPoint,
  zoom: number,
  size: number,
  mpp: number,
): ImageMatrix {
  const scale = scaleForZoom(zoom) * mpp;
  return { scale, tx: size / 2 - scale * center[0], ty: size / 2 - scale * center[1] };
}

/** Image pixel under a screen point, given the image matrix (`imageMatrix`). */
export function screenToPixel(m: ImageMatrix, x: number, y: number): PixelPoint {
  return [(x - m.tx) / m.scale, (y - m.ty) / m.scale];
}

/** Screen position of an image pixel. */
export function pixelToScreen(m: ImageMatrix, p: PixelPoint): { x: number; y: number } {
  return { x: m.scale * p[0] + m.tx, y: m.scale * p[1] + m.ty };
}
