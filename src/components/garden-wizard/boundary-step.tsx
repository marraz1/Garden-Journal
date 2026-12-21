"use client";

import { ArrowLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { Button } from "@/components/ui/button";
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
 * Metrics and the self-intersection check are step 1b's next story; this
 * component only exposes the ring through `boundary` / `onBoundaryChange`.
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
                onRingChange={onBoundaryChange}
                onStatusChange={setScene}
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
            disabled={mapUnavailable || !boundary}
          >
            {t("next")}
          </Button>
        </div>
      </div>
    </div>
  );
}
