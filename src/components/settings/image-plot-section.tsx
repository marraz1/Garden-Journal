"use client";

import { ImageUpIcon, PencilIcon, RulerIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import type { LngLat } from "@/lib/geo";
import { storedRingPx, type StoredImage } from "@/lib/image-settings";
import { assessImageOutline } from "@/lib/image-wizard/outline";
import { ImageBackgroundSheet } from "./image-background-sheet";
import { ImageOutlineSheet } from "./image-outline-sheet";

type Editing = "outline" | "scale" | "replace" | null;

/**
 * "Plot" section of Settings for image gardens: the picture with the outline
 * drawn on it, area, perimeter, corners and address, and for owners the entries
 * to edit the outline, the scale and the picture. Everyone with access sees the
 * summary; the server enforces `manageGarden` on every write regardless of what
 * is rendered. Rotation does not apply to a picture.
 */
export function ImagePlotSection({
  gardenId,
  userId,
  ring,
  areaM2,
  address,
  image,
  canManage,
}: {
  gardenId: string;
  /** Needed only to build the upload path of a replacement; the server re-derives identity. */
  userId: string;
  /** The stored outline, or null when the stored boundary cannot be read. */
  ring: LngLat[] | null;
  /** Stored, server-computed area (m²), or null if missing. */
  areaM2: number | null;
  address: string | null;
  image: StoredImage;
  canManage: boolean;
}) {
  const t = useTranslations("gardenSettings");
  const locale = useLocale();
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const lastTrigger = useRef<HTMLButtonElement | null>(null);
  const previewRef = useRef<SVGSVGElement | null>(null);

  const size = useMemo(
    () => ({ widthPx: image.widthPx, heightPx: image.heightPx }),
    [image.widthPx, image.heightPx],
  );
  const ringPx = useMemo(
    () => (ring ? storedRingPx(ring, size, image.mpp) : []),
    [ring, size, image.mpp],
  );
  const assessment = useMemo(
    () => (ring ? assessImageOutline(ringPx, size, image.mpp) : null),
    [ring, ringPx, size, image.mpp],
  );
  const metrics =
    assessment?.status === "ok"
      ? formatMetrics({ ...assessment, areaM2: areaM2 ?? assessment.areaM2 }, locale)
      : null;
  const points = ringPx.map((p) => `${p[0]},${p[1]}`).join(" ");
  const strokeW = Math.max(size.widthPx, size.heightPx) / 150;

  function open(kind: Exclude<Editing, null>, button: HTMLButtonElement) {
    lastTrigger.current = button;
    setEditing(kind);
  }

  function close(saved: boolean) {
    setEditing(null);
    if (saved) router.refresh();
    // Return focus to where the user came from. After a save, focusing the button
    // alone leaves the page scrolled down with the new picture under the sticky
    // header, so bring the preview back into view instead.
    requestAnimationFrame(() => {
      lastTrigger.current?.focus({ preventScroll: saved });
      if (saved) previewRef.current?.scrollIntoView({ block: "start" });
    });
  }

  // A stored URL that fails the origin check is never loaded; replacing it is still possible.
  const editable = image.src !== null;

  return (
    <section aria-labelledby="plot-title" className="flex max-w-md flex-col gap-4">
      <h2 id="plot-title" className="text-xl font-semibold">
        {t("plotTitle")}
      </h2>

      <svg
        ref={previewRef}
        viewBox={`0 0 ${size.widthPx} ${size.heightPx}`}
        role="img"
        aria-label={t("imagePreviewLabel")}
        className="w-full scroll-mt-20 rounded-2xl border border-border/70 bg-muted"
      >
        {image.src && <image href={image.src} width={size.widthPx} height={size.heightPx} />}
        {ring && (
          <polygon
            points={points}
            className="fill-primary/25 stroke-primary"
            strokeWidth={strokeW}
            strokeLinejoin="round"
          />
        )}
      </svg>

      {!ring && (
        <p role="note" className="text-base text-muted-foreground">
          {t("outlineUnreadable")}
        </p>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-base">
        <dt className="text-muted-foreground">{t("area")}</dt>
        <dd className="font-medium">
          {metrics ? t("areaValue", { m2: metrics.areaM2, ares: metrics.ares }) : t("unknown")}
        </dd>
        <dt className="text-muted-foreground">{t("perimeter")}</dt>
        <dd className="font-medium">
          {metrics ? t("perimeterValue", { m: metrics.perimeterM }) : t("unknown")}
        </dd>
        <dt className="text-muted-foreground">{t("corners")}</dt>
        <dd className="font-medium">{metrics ? metrics.corners : t("unknown")}</dd>
        <dt className="text-muted-foreground">{t("address")}</dt>
        <dd className="font-medium break-words">{address || t("addressNone")}</dd>
      </dl>

      {canManage ? (
        <div className="flex flex-col items-start gap-2">
          {editable ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={(e) => open("outline", e.currentTarget)}
              >
                <PencilIcon className="size-4" aria-hidden />
                {ring ? t("editOutline") : t("drawOutline")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={(e) => open("scale", e.currentTarget)}
              >
                <RulerIcon className="size-4" aria-hidden />
                {t("changeScale")}
              </Button>
            </>
          ) : (
            <p role="alert" className="text-base text-muted-foreground">
              {t("pictureUnavailable")}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="touch"
            onClick={(e) => open("replace", e.currentTarget)}
          >
            <ImageUpIcon className="size-4" aria-hidden />
            {t("replacePicture")}
          </Button>
        </div>
      ) : (
        <p className="text-base text-muted-foreground">{t("readOnlyNote")}</p>
      )}

      {canManage && editing === "outline" && image.src && (
        <ImageOutlineSheet
          gardenId={gardenId}
          image={image}
          src={image.src}
          ring={ring}
          onClose={close}
        />
      )}
      {canManage && (editing === "scale" || editing === "replace") && (
        <ImageBackgroundSheet
          gardenId={gardenId}
          userId={userId}
          image={image}
          src={image.src}
          ring={ring}
          replace={editing === "replace"}
          onClose={close}
        />
      )}
    </section>
  );
}
