"use client";

import { ArrowLeftIcon, MinusIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { linkV1Plan } from "@/actions/migrate";
import { SceneBoundary } from "@/components/garden-wizard/locate-step";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { originFromRing } from "@/lib/garden-boundary";
import { boundaryPayload } from "@/lib/garden-settings";
import type { WizardView } from "@/lib/garden-wizard/locate";
import { toLocal, type GeoOrigin, type LngLat } from "@/lib/geo";
import { cameraForRing } from "@/lib/maps/camera";
import { readMapsConfigFromEnv, type MapsConfig } from "@/lib/maps/config";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import { resolveMapStatus, type MapStatusState } from "@/lib/maps/status";
import {
  blockSizeM,
  CELL_M_MAX,
  CELL_M_MIN,
  CELL_M_STEP,
  clampCell,
  defaultPlacement,
  ROTATION_MAX_DEG,
  ROTATION_MIN_DEG,
  type GridBed,
  type GridDims,
  type Placement,
} from "@/lib/v1-migration";

// The only reference to Maps code; not downloaded unless a key exists.
const PlaceScene = lazy(() => import("./place-scene"));

/**
 * Wizard step 2 of the V1 link flow (R7.2): the old grid sits on the map as
 * one translucent block that can be dragged, rotated and resized (cell size in
 * metres). Nothing is written until Save; one `linkV1Plan` call then converts
 * every bed. The map box ends above the card so Google's logo and copyright
 * stay clear (R1.8).
 */
export function PlaceStep({
  gardenId,
  ring,
  existingOrigin,
  grid,
  beds,
  onBack,
  config: configProp,
}: {
  gardenId: string;
  /** The outline drawn in step 1 (open ring). */
  ring: LngLat[];
  /** The garden's stored origin, if it has one (V1 gardens normally do not). */
  existingOrigin: GeoOrigin | null;
  grid: GridDims;
  beds: GridBed[];
  onBack: () => void;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  config?: MapsConfig | null;
}) {
  const t = useTranslations("migrate");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  usePageScrollLock();

  const envConfig = useMemo(() => readMapsConfigFromEnv(), []);
  const config = configProp === undefined ? envConfig : configProp;
  const [scene, setScene] = useState<MapStatusState | null>(null);
  const [crashed, setCrashed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Must equal what the server derives, or the offset would land elsewhere:
  // it keeps a stored origin and otherwise uses the outline's centre.
  const origin = useMemo(() => existingOrigin ?? originFromRing(ring), [existingOrigin, ring]);
  const [placement, setPlacement] = useState<Placement>(() =>
    defaultPlacement(
      ring.map((p) => toLocal(p, existingOrigin ?? originFromRing(ring))),
      grid,
    ),
  );
  // What the cell-size field shows while typing; null = follow `placement`.
  const [cellDraft, setCellDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const [initialView, setInitialView] = useState<WizardView | null>(null);
  useLayoutEffect(() => {
    if (initialView) return;
    const r = boxRef.current?.getBoundingClientRect();
    const viewport =
      r && r.width > 0 && r.height > 0
        ? { width: r.width, height: Math.max(1, r.height - MAP_ATTRIBUTION_SAFE_PX) }
        : undefined;
    const view = cameraForRing(ring, viewport);
    if (view) setInitialView(view);
  }, [initialView, ring]);

  const mapState: MapStatusState = !config
    ? resolveMapStatus({ hasKey: false, online: true, apiStatus: "NOT_LOADED" })
    : crashed
      ? { status: "unavailable", reason: "load-failed" }
      : (scene ?? { status: "loading" });
  const mapUnavailable = mapState.status === "unavailable";

  const draftValue = cellDraft === null ? null : Number(cellDraft);
  const draftInvalid =
    cellDraft !== null &&
    (cellDraft.trim() === "" ||
      !Number.isFinite(draftValue) ||
      draftValue! < CELL_M_MIN ||
      draftValue! > CELL_M_MAX);
  const canSave = !saving && !mapUnavailable && !draftInvalid;

  const num = (n: number, digits = 1) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
  const size = blockSizeM(grid, placement.cellM);

  function setCell(next: number) {
    setCellDraft(null);
    setServerError(null);
    setPlacement((p) => ({ ...p, cellM: clampCell(next) }));
  }

  function onCellInput(raw: string) {
    setCellDraft(raw);
    setServerError(null);
    const n = Number(raw);
    // Applies live while the typed value is usable; otherwise Save is held back.
    if (raw.trim() !== "" && Number.isFinite(n) && n >= CELL_M_MIN && n <= CELL_M_MAX) {
      setPlacement((p) => ({ ...p, cellM: Math.round(n * 100) / 100 }));
    }
  }

  async function save() {
    // Ref, not state: a second tap in the same frame must not send twice.
    if (savingRef.current || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    setServerError(null);
    try {
      const result = await linkV1Plan(gardenId, {
        cellM: placement.cellM,
        rotationDeg: placement.rotationDeg,
        offset: placement.offset,
        boundary: boundaryPayload(ring),
      });
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(t("linked"));
      router.replace("/plan");
      router.refresh();
    } catch {
      setServerError("generic");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const fieldClass =
    "h-11 w-20 rounded-xl border border-input bg-background px-2 text-center text-base tabular-nums";
  const stepClass =
    "flex size-11 shrink-0 items-center justify-center rounded-xl border border-input bg-background";

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-[30rem] flex-col gap-3">
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden rounded-3xl bg-muted">
        {config && initialView && !mapUnavailable && (
          <SceneBoundary onError={() => setCrashed(true)}>
            <Suspense fallback={null}>
              <PlaceScene
                config={config}
                initialView={initialView}
                origin={origin}
                ring={ring}
                grid={grid}
                beds={beds}
                placement={placement}
                onPlacementChange={(next) => {
                  setCellDraft(null);
                  setServerError(null);
                  setPlacement(next);
                }}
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
        <div>
          <h2 className="text-lg font-semibold">{t("placeTitle")}</h2>
          <p className="text-base text-muted-foreground">{t("placeHint")}</p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label htmlFor="v1-cell-size" className="text-base font-medium">
            {t("cellSize")}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={stepClass}
              aria-label={t("cellSmaller")}
              onClick={() => setCell(placement.cellM - CELL_M_STEP)}
              disabled={placement.cellM <= CELL_M_MIN}
            >
              <MinusIcon className="size-4" aria-hidden />
            </button>
            <input
              id="v1-cell-size"
              type="number"
              inputMode="decimal"
              min={CELL_M_MIN}
              max={CELL_M_MAX}
              step={CELL_M_STEP}
              className={fieldClass}
              value={cellDraft ?? String(placement.cellM)}
              aria-invalid={draftInvalid}
              onChange={(e) => onCellInput(e.target.value)}
              onBlur={() => setCellDraft(null)}
            />
            <button
              type="button"
              className={stepClass}
              aria-label={t("cellLarger")}
              onClick={() => setCell(placement.cellM + CELL_M_STEP)}
              disabled={placement.cellM >= CELL_M_MAX}
            >
              <PlusIcon className="size-4" aria-hidden />
            </button>
          </div>
        </div>
        {draftInvalid && (
          <p role="alert" className="text-base font-medium text-destructive">
            {t("cellRange", { min: num(CELL_M_MIN), max: num(CELL_M_MAX) })}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <label htmlFor="v1-rotation" className="text-base font-medium">
            {t("rotation")}
          </label>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
            <input
              id="v1-rotation"
              type="range"
              min={ROTATION_MIN_DEG}
              max={ROTATION_MAX_DEG}
              step={1}
              className="h-11 max-w-48 min-w-0 flex-1 accent-primary"
              value={placement.rotationDeg}
              aria-valuetext={`${num(placement.rotationDeg, 0)}°`}
              onChange={(e) => {
                setServerError(null);
                setPlacement((p) => ({ ...p, rotationDeg: Number(e.target.value) }));
              }}
            />
            <span className="w-14 text-right text-base tabular-nums" aria-hidden>
              {num(placement.rotationDeg, 0)}°
            </span>
          </div>
        </div>

        <p className="text-base text-muted-foreground">
          {t("summary", { w: num(size.w), h: num(size.h), count: beds.length })}
        </p>

        {serverError && (
          <div
            role="alert"
            className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
          >
            {tErr(serverError)}
          </div>
        )}

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 text-base"
            onClick={onBack}
            disabled={saving}
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            {tc("back")}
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
      </div>
    </div>
  );
}
