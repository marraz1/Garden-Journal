"use client";

import { Undo2Icon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState, type PointerEvent, type ReactNode } from "react";
import { BoundaryEditor } from "@/components/boundary/boundary-editor";
import { ImageViewport } from "@/components/plan/image-viewport";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { Button } from "@/components/ui/button";
import { LOUPE_ZOOM_DELTA } from "@/lib/boundary/screen";
import { formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import { lngLatToPixel, type PixelPoint } from "@/lib/image-plan";
import { formatWhole } from "@/lib/image-wizard/format";
import {
  assessImageOutline,
  lngLatToRingPx,
  MAX_AREA_HA,
  MAX_CORNERS,
  outlineTone,
  ringPxToLngLat,
  type OutlineAssessment,
} from "@/lib/image-wizard/outline";
import type { LngLat } from "@/lib/geo";
import type { ImageCamera } from "@/lib/plan/image-camera";
import type { PreparedBackground } from "@/lib/images";
import { cn } from "@/lib/utils";
import { ImageLoupe } from "./image-loupe";
import { useCameraTick } from "./use-camera-tick";
import { useThrottled } from "./use-throttled";
import { WIZARD_MAP, WIZARD_PANEL, WIZARD_ROOT, WIZARD_SCROLLER } from "./wizard-layout";
import { WizardActions, WizardNav } from "./wizard-nav";

const ANNOUNCE_MS = 1000;
const noop = () => {};

/**
 * Wizard step 3: outline the plot on the picture, reusing `BoundaryEditor`
 * unchanged. The editor speaks lng/lat at a camera centre and zoom; the image
 * camera already exposes exactly that (synthetic coordinates at lat/lng 0/0),
 * so the editor projects onto the picture without knowing it is not a map. The
 * loupe is a magnified CSS crop of the same picture.
 *
 * The outline is stored in image pixels and clamped to the picture, and judged
 * by the server's own validators (`assessImageOutline`), so what is shown here
 * is what `createGardenFromImage` will decide.
 */
export function OutlineStep({
  image,
  mpp,
  ringPx,
  onRing,
  onBack,
  onNext,
  className,
  nav,
  notice,
  footer,
}: {
  /** Only what is drawn: Settings passes the stored picture, which has no `File`. */
  image: Pick<PreparedBackground, "previewUrl" | "widthPx" | "heightPx">;
  mpp: number;
  ringPx: PixelPoint[] | null;
  onRing: (ring: PixelPoint[]) => void;
  onBack?: () => void;
  onNext?: () => void;
  /** Overrides the wizard's fixed height (Settings fills its own dialog). */
  className?: string;
  /** Replaces the "Step 3 of 4" header. */
  nav?: ReactNode;
  /** Extra message in the scrolling part, after the outline's own errors. */
  notice?: ReactNode;
  /** Replaces the Back/Next row; stays pinned below the scrolling part. */
  footer?: ReactNode;
}) {
  const t = useTranslations("imageWizard.outline");
  const tErr = useTranslations("errors");
  const tm = useTranslations("boundaryMetrics");
  const locale = useLocale();
  usePageScrollLock();

  const size = useMemo(
    () => ({ widthPx: image.widthPx, heightPx: image.heightPx }),
    [image.widthPx, image.heightPx],
  );
  const assessment = useMemo(() => assessImageOutline(ringPx, size, mpp), [ringPx, size, mpp]);
  const ok = assessment.status === "ok";
  const announced = useThrottled(assessment, ANNOUNCE_MS);

  // Last valid outline, so a crossing can be undone in one tap.
  const [lastValid, setLastValid] = useState<PixelPoint[] | null>(ok ? ringPx : null);
  const handleRing = useCallback(
    (ring: PixelPoint[]) => {
      if (assessImageOutline(ring, size, mpp).status === "ok") setLastValid(ring);
      onRing(ring);
    },
    [onRing, size, mpp],
  );

  const error = assessment.status === "error" ? assessment.error : null;

  return (
    <div className={cn(WIZARD_ROOT, className)}>
      <div className={WIZARD_MAP}>
        <ImageViewport
          src={image.previewUrl}
          widthPx={image.widthPx}
          heightPx={image.heightPx}
          mpp={mpp}
        >
          {(camera) => (
            <OutlineLayer
              camera={camera}
              src={image.previewUrl}
              ringPx={ringPx}
              mpp={mpp}
              tone={outlineTone(error)}
              onRing={handleRing}
            />
          )}
        </ImageViewport>
      </div>

      <div data-testid="outline-panel" className={WIZARD_PANEL}>
        {/* Only this part scrolls; Back/Next stay pinned below it. */}
        <div className={WIZARD_SCROLLER}>
          {nav === undefined ? (
            <div className="short:hidden">
              <WizardNav step="outline" />
            </div>
          ) : (
            nav
          )}
          <p className="text-base text-muted-foreground">{t("hint")}</p>
          <OutlineMetrics assessment={assessment} announced={announced} locale={locale} />
          {error && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
            >
              <div className="flex items-start justify-between gap-3">
                <span>{tErr(error)}</span>
                {lastValid && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0 text-base"
                    onClick={() => onRing(lastValid)}
                  >
                    <Undo2Icon className="size-4" aria-hidden />
                    {tm("undo")}
                  </Button>
                )}
              </div>
              {error === "boundaryTooLarge" && (
                <span className="font-normal">
                  {t("tooLargeHint", { max: formatWhole(MAX_AREA_HA, locale) })}
                </span>
              )}
            </div>
          )}
          {notice}
        </div>
        {footer ?? <WizardActions onBack={onBack} onNext={onNext ?? noop} nextDisabled={!ok} />}
      </div>
    </div>
  );
}

function OutlineLayer({
  camera,
  src,
  ringPx,
  mpp,
  tone,
  onRing,
}: {
  camera: ImageCamera;
  src: string;
  ringPx: PixelPoint[] | null;
  mpp: number;
  tone: "default" | "invalid";
  onRing: (ring: PixelPoint[]) => void;
}) {
  useCameraTick(camera);
  const { size } = camera.spec;
  const ring = useMemo(
    () => (ringPx ? ringPxToLngLat(ringPx, size, mpp) : null),
    [ringPx, size, mpp],
  );
  const onChange = useCallback(
    (next: LngLat[]) => onRing(lngLatToRingPx(next, size, mpp)),
    [onRing, size, mpp],
  );

  const center = camera.getCenter();
  const zoom = camera.getZoom();
  if (!center || zoom === undefined) return null;

  // A press on a corner must edit the outline, not pan the picture underneath.
  const shield = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest?.("[data-handle]")) e.stopPropagation();
  };

  return (
    <div className="pointer-events-none absolute inset-0" onPointerDown={shield}>
      <BoundaryEditor
        ring={ring}
        onChange={onChange}
        camera={{ center, zoom }}
        tone={tone}
        maxCorners={MAX_CORNERS}
        renderLoupe={(p) => (
          <ImageLoupe
            src={src}
            widthPx={size.widthPx}
            heightPx={size.heightPx}
            mpp={mpp}
            center={lngLatToPixel([p.center.lng, p.center.lat], size, mpp)}
            // The editor's own zoom is capped for map tiles (21); the picture has no tile limit.
            zoom={zoom + LOUPE_ZOOM_DELTA}
            size={p.size}
          />
        )}
      />
    </div>
  );
}

function OutlineMetrics({
  assessment,
  announced,
  locale,
}: {
  assessment: OutlineAssessment;
  announced: OutlineAssessment;
  locale: string;
}) {
  const tm = useTranslations("boundaryMetrics");
  const text = (a: OutlineAssessment) => {
    if (a.status !== "ok") return null;
    const f = formatMetrics(a, locale);
    return {
      area: tm("area", { m2: f.areaM2, ares: f.ares }),
      detail: tm("detail", { perimeter: f.perimeterM, count: f.corners }),
    };
  };
  const live = text(assessment);
  const spoken = text(announced);
  return (
    <div className="flex flex-col gap-0.5" data-testid="outline-metrics">
      {live ? (
        <>
          <p className="text-lg font-semibold" aria-hidden>
            {live.area}
          </p>
          <p className="text-base text-muted-foreground" aria-hidden>
            {live.detail}
          </p>
        </>
      ) : (
        <p className="text-base text-muted-foreground" aria-hidden>
          {tm("pending")}
        </p>
      )}
      {assessment.status === "ok" && assessment.atLimit && (
        <p className="text-base text-muted-foreground">{tm("cornerLimit", { max: MAX_CORNERS })}</p>
      )}
      {/* Throttled, so a drag does not flood screen readers. */}
      <p className="sr-only" role="status" aria-live="polite">
        {spoken ? `${spoken.area}. ${spoken.detail}` : ""}
      </p>
    </div>
  );
}
