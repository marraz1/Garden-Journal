"use client";

import { ArrowLeftIcon, Undo2Icon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { Button } from "@/components/ui/button";
import {
  assessBoundary,
  formatMetrics,
  MAX_CORNERS,
  type BoundaryAssessment,
} from "@/lib/garden-wizard/boundary-metrics";
import type { WizardView } from "@/lib/garden-wizard/locate";
import type { LngLat } from "@/lib/geo";
import { cameraForRing } from "@/lib/maps/camera";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import { readMapsConfigFromEnv, type MapsConfig } from "@/lib/maps/config";
import { resolveMapStatus, type MapStatusState } from "@/lib/maps/status";
import { SceneBoundary } from "./locate-step";

// The only reference to Maps code; not downloaded unless a key exists.
const BoundaryScene = lazy(() => import("./boundary-scene"));

/**
 * Wizard step 1b (R1.2, R1.3): outline the plot on the satellite map. The ring
 * lives in the wizard state, so Back keeps it. The map box ends above the
 * action card, so nothing of ours sits on Google's logo or copyright (R1.8).
 * It shows live area / perimeter / corner count (R1.4) and blocks Next with an
 * explanation while the outline crosses itself or is too small (R1.5). The
 * reducer enforces the same rule, so the disabled button is not the only gate.
 */
export function BoundaryStep({
  view,
  boundary,
  onBoundaryChange,
  onBack,
  onNext,
  config: configProp,
}: {
  /** Camera of step 1a, used when there is no boundary yet. */
  view: WizardView;
  boundary: LngLat[] | null;
  onBoundaryChange: (ring: LngLat[]) => void;
  onBack: () => void;
  onNext: () => void;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  config?: MapsConfig | null;
}) {
  const t = useTranslations("gardenWizard");
  const tErr = useTranslations("errors");
  const tm = useTranslations("boundaryMetrics");
  const locale = useLocale();
  usePageScrollLock();
  const envConfig = useMemo(() => readMapsConfigFromEnv(), []);
  const config = configProp === undefined ? envConfig : configProp;
  const [scene, setScene] = useState<MapStatusState | null>(null);
  const [crashed, setCrashed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // Fixed once the map box is measured: a returning user sees the boundary they
  // drew, framed to the real box (not an assumed phone size) so no corner is off-screen.
  const [initialView, setInitialView] = useState<WizardView | null>(null);
  useLayoutEffect(() => {
    if (initialView) return;
    const r = boxRef.current?.getBoundingClientRect();
    const viewport =
      r && r.width > 0 && r.height > 0
        ? { width: r.width, height: Math.max(1, r.height - MAP_ATTRIBUTION_SAFE_PX) }
        : undefined;
    setInitialView((boundary && cameraForRing(boundary, viewport)) || view);
  }, [initialView, boundary, view]);

  const mapState: MapStatusState = !config
    ? resolveMapStatus({ hasKey: false, online: true, apiStatus: "NOT_LOADED" })
    : crashed
      ? { status: "unavailable", reason: "load-failed" }
      : (scene ?? { status: "loading" });
  const mapUnavailable = mapState.status === "unavailable";

  // Recomputed on every edit (cheap for <= 200 corners); gating uses this
  // immediate value, only the screen-reader announcement is throttled.
  const assessment = useMemo(() => assessBoundary(boundary), [boundary]);
  const ok = assessment.status === "ok";
  const invalidTone = assessment.status === "invalid" || assessment.status === "tooSmall";
  const announced = useThrottled(assessment, ANNOUNCE_MS);

  // Last shape that was valid, so a crossing can be undone in one tap.
  const [lastValid, setLastValid] = useState<LngLat[] | null>(ok ? boundary : null);
  const handleRingChange = useCallback(
    (ring: LngLat[]) => {
      if (assessBoundary(ring).status === "ok") setLastValid(ring);
      onBoundaryChange(ring);
    },
    [onBoundaryChange],
  );

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-[30rem] flex-col gap-3">
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden rounded-3xl bg-muted">
        {config && initialView && !mapUnavailable && (
          <SceneBoundary onError={() => setCrashed(true)}>
            <Suspense fallback={null}>
              <BoundaryScene
                config={config}
                initialView={initialView}
                ring={boundary}
                onRingChange={handleRingChange}
                onStatusChange={setScene}
                tone={invalidTone ? "invalid" : "default"}
                maxCorners={MAX_CORNERS}
              />
            </Suspense>
          </SceneBoundary>
        )}
        {config && mapState.status === "loading" && (
          <div className="absolute inset-0 animate-pulse bg-muted" aria-hidden />
        )}
        {mapUnavailable && (
          <div
            role="alert"
            className="absolute inset-x-3 top-3 z-20 rounded-2xl border border-border/70 glass p-3 text-base font-medium"
          >
            {tErr("mapUnavailable")}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <span className="text-base text-muted-foreground">{t("stepOf", { n: 1, total: 2 })}</span>
          <div className="grid w-16 grid-cols-2 gap-1" aria-hidden>
            <span className="h-1 rounded-full bg-primary" />
            <span className="h-1 rounded-full bg-border" />
          </div>
        </div>
        <p className="text-base text-muted-foreground">{t("boundaryHint")}</p>
        <MetricsLine
          assessment={assessment}
          announced={announced}
          locale={locale}
          tm={tm}
          limitText={tm("cornerLimit", { max: MAX_CORNERS })}
        />
        {(assessment.status === "invalid" || assessment.status === "tooSmall") && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
          >
            <span>
              {tErr(assessment.status === "invalid" ? "boundaryInvalid" : "boundaryTooSmall")}
            </span>
            {lastValid && (
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0 text-base"
                onClick={() => onBoundaryChange(lastValid)}
              >
                <Undo2Icon className="size-4" aria-hidden />
                {tm("undo")}
              </Button>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 text-base"
            onClick={onBack}
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            {t("back")}
          </Button>
          <Button
            type="button"
            className="h-11 flex-1 text-base"
            onClick={onNext}
            disabled={mapUnavailable || !ok}
          >
            {t("next")}
          </Button>
        </div>
      </div>
    </div>
  );
}

const ANNOUNCE_MS = 1000;

/** Trailing throttle: follows `value`, but at most once per `ms` (plus a final catch-up). */
export function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const wait = Math.max(0, last.current + ms - Date.now());
    const id = setTimeout(() => {
      last.current = Date.now();
      setShown(value);
    }, wait);
    return () => clearTimeout(id);
  }, [value, ms]);
  return shown;
}

export function MetricsLine({
  assessment,
  announced,
  locale,
  tm,
  limitText,
}: {
  assessment: BoundaryAssessment;
  announced: BoundaryAssessment;
  locale: string;
  tm: ReturnType<typeof useTranslations<"boundaryMetrics">>;
  limitText: string;
}) {
  const text = (a: BoundaryAssessment) => {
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
    <div className="flex flex-col gap-0.5">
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
        <p className="text-base text-muted-foreground">{limitText}</p>
      )}
      {/* Throttled, so a drag does not flood screen readers. */}
      <p className="sr-only" role="status" aria-live="polite">
        {spoken ? `${spoken.area}. ${spoken.detail}` : ""}
      </p>
    </div>
  );
}
