"use client";

import { imageMatrixCss } from "@/lib/plan/image-camera";
import { loupeMatrix } from "@/lib/image-wizard/loupe";
import type { PixelPoint } from "@/lib/image-plan";

/**
 * Magnified crop of the same image, for the circular loupe. The picture is
 * already in the browser, so a CSS transform is enough: no second map, no
 * request. Fills its (clipped) parent.
 */
export function ImageLoupe({
  src,
  widthPx,
  heightPx,
  mpp,
  center,
  zoom,
  size,
}: {
  src: string;
  widthPx: number;
  heightPx: number;
  mpp: number;
  /** Image pixel under the finger. */
  center: PixelPoint;
  /** Camera zoom to draw at (the view's zoom plus the magnification). */
  zoom: number;
  size: number;
}) {
  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="image-loupe">
      {/* eslint-disable-next-line @next/next/no-img-element -- see ImageBackground */}
      <img
        src={src}
        alt=""
        draggable={false}
        className="pointer-events-none absolute top-0 left-0 max-w-none select-none"
        style={{
          width: widthPx,
          height: heightPx,
          transformOrigin: "0 0",
          transform: imageMatrixCss(loupeMatrix(center, zoom, size, mpp)),
        }}
      />
    </div>
  );
}
