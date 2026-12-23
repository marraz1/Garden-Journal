"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { assessBoundary, formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import { plotPreview } from "@/lib/garden-wizard/plot-preview";
import type { LngLat } from "@/lib/geo";

/**
 * "Plot" section of Settings for a garden that began on the old satellite map
 * and has no picture: static preview, area, perimeter, corners and address.
 * The outline cannot be edited without a picture to draw it on, so owners get a
 * note instead of the editor; everything else about the garden keeps working.
 * Everyone with access sees the summary.
 */
export function PlotSection({
  ring,
  areaM2,
  address,
  canManage,
}: {
  ring: LngLat[];
  /** Stored, server-computed area (m²), or null if missing. */
  areaM2: number | null;
  address: string | null;
  canManage: boolean;
}) {
  const t = useTranslations("gardenSettings");
  const locale = useLocale();

  const preview = useMemo(() => plotPreview(ring), [ring]);
  const assessment = useMemo(() => assessBoundary(ring), [ring]);
  const metrics =
    assessment.status === "ok"
      ? formatMetrics({ ...assessment, areaM2: areaM2 ?? assessment.areaM2 }, locale)
      : null;

  return (
    <section aria-labelledby="plot-title" className="flex max-w-md flex-col gap-4">
      <h2 id="plot-title" className="text-xl font-semibold">
        {t("plotTitle")}
      </h2>

      {preview && (
        <svg
          viewBox={`0 0 ${preview.width} ${preview.height}`}
          role="img"
          aria-label={t("previewLabel")}
          className="w-full rounded-2xl border border-border/70 bg-muted"
        >
          <polygon
            points={preview.points}
            className="fill-primary/25 stroke-primary"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </svg>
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
        <section
          aria-labelledby="no-picture-title"
          className="flex flex-col gap-1 rounded-3xl border border-primary/30 bg-primary/10 p-4"
        >
          <h3 id="no-picture-title" className="text-lg font-semibold">
            {t("noPictureTitle")}
          </h3>
          <p className="text-base text-muted-foreground">{t("noPictureBody")}</p>
        </section>
      ) : (
        <p className="text-base text-muted-foreground">{t("readOnlyNote")}</p>
      )}
    </section>
  );
}
