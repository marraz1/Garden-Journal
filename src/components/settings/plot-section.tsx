"use client";

import { PencilIcon, RotateCcwIcon, RotateCwIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { updatePlanRotation } from "@/actions/garden-settings";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { BEARING_STEP_DEG, rotateBearing } from "@/lib/garden-settings";
import { assessBoundary, formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import { plotPreview } from "@/lib/garden-wizard/plot-preview";
import type { GeoOrigin, LngLat } from "@/lib/geo";
import type { MapsConfig } from "@/lib/maps/config";
import { BoundaryEditSheet } from "./boundary-edit-sheet";

/**
 * "Plot" section of Settings for V2 gardens: static preview (no Maps load),
 * area, perimeter, corners, address, rotation, and for owners the entry to
 * the boundary editor. Everyone with access sees the summary; the server
 * enforces `manageGarden` on every write regardless of what is rendered.
 */
export function PlotSection({
  gardenId,
  ring,
  areaM2,
  address,
  origin,
  bearingDeg,
  canManage,
  mapsConfig,
}: {
  gardenId: string;
  ring: LngLat[];
  /** Stored, server-computed area (m²), or null if missing. */
  areaM2: number | null;
  address: string | null;
  origin: GeoOrigin | null;
  bearingDeg: number;
  canManage: boolean;
  /** Test override for the editor's map config. */
  mapsConfig?: MapsConfig | null;
}) {
  const t = useTranslations("gardenSettings");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [heading, setHeading] = useState(bearingDeg);
  const rotating = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);

  const preview = useMemo(() => plotPreview(ring), [ring]);
  const assessment = useMemo(() => assessBoundary(ring), [ring]);
  const metrics =
    assessment.status === "ok"
      ? formatMetrics({ ...assessment, areaM2: areaM2 ?? assessment.areaM2 }, locale)
      : null;

  function rotate(next: number) {
    // Ref guard: two quick taps must not interleave two saves.
    if (rotating.current) return;
    rotating.current = true;
    const previous = heading;
    setHeading(next);
    startTransition(async () => {
      try {
        const result = await updatePlanRotation(gardenId, { bearingDeg: next });
        if (!result.ok) {
          setHeading(previous);
          toast.error(tErr(result.error));
          return;
        }
        toast.success(t("saved"));
        router.refresh();
      } catch {
        setHeading(previous);
        toast.error(tErr("generic"));
      } finally {
        rotating.current = false;
      }
    });
  }

  function closeEditor(saved: boolean) {
    setEditing(false);
    if (saved) router.refresh();
    // Return focus to where the user came from.
    requestAnimationFrame(() => editButton.current?.focus());
  }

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
        <>
          <Button
            ref={editButton}
            type="button"
            variant="outline"
            size="touch"
            className="self-start"
            onClick={() => setEditing(true)}
          >
            <PencilIcon className="size-4" aria-hidden />
            {t("editBoundary")}
          </Button>

          <div className="flex flex-col gap-2">
            <p className="text-base font-medium">{t("rotateTitle")}</p>
            <p className="text-base text-muted-foreground">{t("rotateHint")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={pending}
                onClick={() => rotate(rotateBearing(heading, -BEARING_STEP_DEG))}
              >
                <RotateCcwIcon className="size-4" aria-hidden />
                {t("rotateLeft")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={pending}
                onClick={() => rotate(rotateBearing(heading, BEARING_STEP_DEG))}
              >
                <RotateCwIcon className="size-4" aria-hidden />
                {t("rotateRight")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="touch"
                disabled={pending || heading === 0}
                onClick={() => rotate(0)}
              >
                {t("rotateReset")}
              </Button>
            </div>
            <p className="text-base text-muted-foreground" role="status">
              {t("rotateCurrent", { deg: Math.round(heading) })}
            </p>
          </div>
        </>
      ) : (
        <p className="text-base text-muted-foreground">{t("readOnlyNote")}</p>
      )}

      {editing && canManage && (
        <BoundaryEditSheet
          gardenId={gardenId}
          initialRing={ring}
          origin={origin}
          onClose={closeEditor}
          config={mapsConfig}
        />
      )}
    </section>
  );
}
