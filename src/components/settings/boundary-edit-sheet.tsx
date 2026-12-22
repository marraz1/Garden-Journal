"use client";

import { Undo2Icon } from "lucide-react";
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
import { toast } from "sonner";
import { updateGardenBoundary } from "@/actions/gardens";
import { MetricsLine, useThrottled } from "@/components/garden-wizard/boundary-step";
import { SceneBoundary } from "@/components/garden-wizard/locate-step";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { Button } from "@/components/ui/button";
import { boundaryLimitError } from "@/lib/garden-boundary";
import { boundaryPayload, sameRing } from "@/lib/garden-settings";
import { assessBoundary, MAX_CORNERS } from "@/lib/garden-wizard/boundary-metrics";
import type { WizardView } from "@/lib/garden-wizard/locate";
import type { GeoOrigin, LngLat } from "@/lib/geo";
import { cameraForRing } from "@/lib/maps/camera";
import { readMapsConfigFromEnv, type MapsConfig } from "@/lib/maps/config";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import { resolveMapStatus, type MapStatusState } from "@/lib/maps/status";

// The only reference to Maps code; not downloaded unless the sheet opens.
const BoundaryScene = lazy(() => import("@/components/garden-wizard/boundary-scene"));

const ANNOUNCE_MS = 1000;

/**
 * Full-screen "Edit boundary" flow for Settings (V2-30). Reuses the wizard's
 * map scene and `BoundaryEditor`. Nothing is written until Save; Cancel with
 * unsaved changes asks first. The origin is fixed server-side, so the same
 * distance/area limits the action enforces are checked live here.
 */
export function BoundaryEditSheet({
  gardenId,
  initialRing,
  origin,
  onClose,
  config: configProp,
}: {
  gardenId: string;
  initialRing: LngLat[];
  origin: GeoOrigin | null;
  /** `saved` is true after a successful save (the page refreshes itself). */
  onClose: (saved: boolean) => void;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  config?: MapsConfig | null;
}) {
  const t = useTranslations("gardenSettings");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");
  const tm = useTranslations("boundaryMetrics");
  const locale = useLocale();
  usePageScrollLock();

  const envConfig = useMemo(() => readMapsConfigFromEnv(), []);
  const config = configProp === undefined ? envConfig : configProp;
  const [scene, setScene] = useState<MapStatusState | null>(null);
  const [crashed, setCrashed] = useState(false);
  const [ring, setRing] = useState<LngLat[]>(initialRing);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const [initialView, setInitialView] = useState<WizardView | null>(null);
  useLayoutEffect(() => {
    if (initialView) return;
    const r = boxRef.current?.getBoundingClientRect();
    const viewport =
      r && r.width > 0 && r.height > 0
        ? { width: r.width, height: Math.max(1, r.height - MAP_ATTRIBUTION_SAFE_PX) }
        : undefined;
    const view = cameraForRing(initialRing, viewport);
    if (view) setInitialView(view);
  }, [initialView, initialRing]);

  const mapState: MapStatusState = !config
    ? resolveMapStatus({ hasKey: false, online: true, apiStatus: "NOT_LOADED" })
    : crashed
      ? { status: "unavailable", reason: "load-failed" }
      : (scene ?? { status: "loading" });
  const mapUnavailable = mapState.status === "unavailable";

  const assessment = useMemo(() => assessBoundary(ring), [ring]);
  const announced = useThrottled(assessment, ANNOUNCE_MS);
  const limitError =
    assessment.status === "ok" ? boundaryLimitError(ring, assessment.areaM2, origin) : null;
  const geometryError =
    assessment.status === "invalid"
      ? "boundaryInvalid"
      : assessment.status === "tooSmall"
        ? "boundaryTooSmall"
        : limitError;
  const dirty = !sameRing(ring, initialRing);
  const canSave = dirty && assessment.status === "ok" && !limitError && !mapUnavailable && !saving;

  const [lastValid, setLastValid] = useState<LngLat[]>(initialRing);
  const handleRingChange = useCallback((next: LngLat[]) => {
    if (assessBoundary(next).status === "ok") setLastValid(next);
    setServerError(null);
    setRing(next);
  }, []);

  const requestCancel = useCallback(() => {
    if (savingRef.current) return;
    if (sameRing(ring, initialRing)) onClose(false);
    else setConfirmDiscard(true);
  }, [ring, initialRing, onClose]);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  // Focus trap: everything behind the full-screen sheet is inert while it is open
  // (a portal root is its own sibling, so the sheet itself stays interactive).
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const me = dialogRef.current;
    if (!me) return;
    const touched: HTMLElement[] = [];
    let node: HTMLElement | null = me;
    while (node && node !== document.body) {
      for (const sib of Array.from(node.parentElement?.children ?? [])) {
        if (sib !== node && sib instanceof HTMLElement && !sib.inert) {
          sib.inert = true;
          touched.push(sib);
        }
      }
      node = node.parentElement;
    }
    return () => touched.forEach((el) => (el.inert = false));
  }, []);

  async function save() {
    // Ref, not state: a second tap in the same frame must not send twice.
    if (savingRef.current || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    setServerError(null);
    try {
      const result = await updateGardenBoundary(gardenId, boundaryPayload(ring));
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(t("boundarySaved"));
      onClose(true);
    } catch {
      setServerError("generic");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const shownError = serverError ?? geometryError;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-boundary-title"
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-background p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          if (confirmDiscard) setConfirmDiscard(false);
          else requestCancel();
        }
      }}
    >
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden rounded-3xl bg-muted">
        {config && initialView && !mapUnavailable && (
          <SceneBoundary onError={() => setCrashed(true)}>
            <Suspense fallback={null}>
              <BoundaryScene
                config={config}
                initialView={initialView}
                ring={ring}
                onRingChange={handleRingChange}
                onStatusChange={setScene}
                tone={assessment.status === "invalid" ? "invalid" : "default"}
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

      <div className="flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-3xl border border-border/70 bg-card p-4 shadow-xl">
        <h2
          id="edit-boundary-title"
          ref={titleRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {t("editTitle")}
        </h2>
        <p className="text-base text-muted-foreground">{t("editHint")}</p>
        <ul className="list-disc space-y-1 pl-5 text-base text-muted-foreground">
          <li>{t("consequenceLawn")}</li>
          <li>{t("consequenceObjects")}</li>
        </ul>
        <MetricsLine
          assessment={assessment}
          announced={announced}
          locale={locale}
          tm={tm}
          limitText={tm("cornerLimit", { max: MAX_CORNERS })}
        />
        {shownError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
          >
            <span>{tErr(shownError)}</span>
            {assessment.status !== "ok" && !sameRing(lastValid, ring) && (
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0 text-base"
                onClick={() => handleRingChange(lastValid)}
              >
                <Undo2Icon className="size-4" aria-hidden />
                {tm("undo")}
              </Button>
            )}
          </div>
        )}

        {confirmDiscard ? (
          <div role="alertdialog" aria-labelledby="discard-title" className="flex flex-col gap-3">
            <p id="discard-title" className="text-base font-medium">
              {t("discardBody")}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1 text-base"
                onClick={() => setConfirmDiscard(false)}
                autoFocus
              >
                {t("keepEditing")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="h-11 flex-1 text-base"
                onClick={() => onClose(false)}
              >
                {t("discard")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 text-base"
              onClick={requestCancel}
              disabled={saving}
            >
              {tc("cancel")}
            </Button>
            <Button
              type="button"
              className="h-11 flex-1 text-base"
              onClick={save}
              disabled={!canSave}
              aria-busy={saving}
            >
              {saving ? t("saving") : tc("save")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
