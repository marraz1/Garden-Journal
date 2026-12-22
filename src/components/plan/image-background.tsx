"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { imageMatrixCss, type ImageCamera } from "@/lib/plan/image-camera";
import { MapVeil } from "./map-veil";

/**
 * The uploaded image plus its veil, positioned by the camera's matrix. The
 * `<img>` is decorative (the plan objects carry the meaning), drawn at its
 * natural pixel size and scaled by one CSS matrix written straight to the
 * element on every camera change, so a drag never re-renders React and always
 * moves in lock-step with the object layer (same camera, same scale relation).
 *
 * A plain `<img>`, not next/image: the content is a user upload that must be
 * drawn at its exact pixels under a transform, not resized by the optimiser.
 */
export function ImageBackground({
  camera,
  src,
  veil,
  hidden = false,
}: {
  camera: ImageCamera;
  /** Already-normalised URL (`normalizeBackgroundUrl`); null = it failed to normalise, show the failure state. */
  src: string | null;
  /** Veil strength 0..100 (`resolveVeil(...).explicit`); undefined = theme default. */
  veil?: number;
  /**
   * Hides the image and its veil but keeps them mounted, so the loaded bitmap
   * and the camera survive a background toggle.
   */
  hidden?: boolean;
}) {
  const t = useTranslations("planShell");
  const img = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  const showFailure = !hidden && (failed || src === null);
  const { widthPx, heightPx } = camera.spec.size;

  useLayoutEffect(() => {
    const el = img.current;
    if (!el) return;
    const apply = () => {
      const m = camera.getMatrix();
      el.style.visibility = m ? "visible" : "hidden";
      if (m) el.style.transform = imageMatrixCss(m);
    };
    apply();
    return camera.onMove(apply);
  }, [camera, src]);

  return (
    <>
      {src !== null && (
        // eslint-disable-next-line @next/next/no-img-element -- see component doc
        <img
          ref={img}
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          onError={() => setFailed(true)}
          onLoad={() => setFailed(false)}
          data-testid="image-background"
          className="pointer-events-none absolute top-0 left-0 z-0 max-w-none select-none"
          style={{
            width: widthPx,
            height: heightPx,
            transformOrigin: "0 0",
            visibility: "hidden",
            display: hidden ? "none" : undefined,
          }}
        />
      )}
      {!hidden && <MapVeil opacity={veil} attributionSafe={false} />}
      {showFailure && (
        <p
          role="alert"
          className="absolute inset-x-4 top-4 z-[2] rounded-[14px] border border-border/70 glass p-3 text-base text-foreground"
        >
          {t("imageFailed")}
        </p>
      )}
    </>
  );
}
