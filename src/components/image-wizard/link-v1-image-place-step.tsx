"use client";

import { ArrowLeftIcon, MinusIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState, type PointerEvent } from "react";
import { toast } from "sonner";
import { linkV1PlanToImage } from "@/actions/garden-image";
import { ImageViewport } from "@/components/plan/image-viewport";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import { PlacementOverlay } from "@/components/migrate/placement-overlay";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { uploadBackgroundImage } from "@/lib/background-upload";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { ringPxToLngLat } from "@/lib/image-wizard/outline";
import {
  bedsFitPicture,
  initialPlacement,
  submitLink,
  type LinkDeps,
} from "@/lib/image-wizard/link";
import {
  scaleOf,
  sizeOf,
  type ImageWizardState,
  type UploadedImage,
} from "@/lib/image-wizard/state";
import type { ImageCamera } from "@/lib/plan/image-camera";
import {
  blockSizeM,
  CELL_M_MAX,
  CELL_M_MIN,
  CELL_M_STEP,
  clampCell,
  ROTATION_MAX_DEG,
  ROTATION_MIN_DEG,
  type GridBed,
  type GridDims,
  type Placement,
} from "@/lib/v1-migration";
import { useCameraTick } from "./use-camera-tick";
import { WizardNav } from "./wizard-nav";

const PLAN_PATH = "/plan";

/** `errors.*` keys shown as they are; anything else becomes `generic`. */
const SHOWN_ERRORS = new Set([
  "alreadyLinked",
  "linkInvalid",
  "objectOutsideImage",
  "ringOutsideImage",
  "boundaryInvalid",
  "boundaryTooSmall",
  "boundaryTooLarge",
  "backgroundUrlInvalid",
  "backgroundScaleInvalid",
  "signInRequired",
  "notFound",
  "forbidden",
  "generic",
]);

/**
 * Wizard step 4 of the V1-on-a-picture link flow: the old grid sits on the
 * picture as one translucent block that can be dragged, rotated and resized
 * (cell size in metres), reusing `PlacementOverlay` and the same transform the
 * server uses. Nothing is written until Save; the picture is uploaded then and
 * one `linkV1PlanToImage` call converts every bed.
 */
export function LinkV1ImagePlaceStep({
  gardenId,
  state,
  userId,
  grid,
  beds,
  onUploaded,
  onBack,
  deps,
}: {
  gardenId: string;
  state: ImageWizardState;
  userId: string;
  grid: GridDims;
  beds: GridBed[];
  onUploaded: (uploaded: UploadedImage | null) => void;
  onBack: () => void;
  /** Override for tests; defaults to the real Blob upload and server action. */
  deps?: LinkDeps;
}) {
  const t = useTranslations("migrate");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");
  const tr = useTranslations("imageWizard.review");
  const locale = useLocale();
  const router = useRouter();
  usePageScrollLock();

  const scale = scaleOf(state);
  const [placement, setPlacement] = useState<Placement | null>(() => initialPlacement(state, grid));
  // What the cell-size field shows while typing; null = follow `placement`.
  const [cellDraft, setCellDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const ring = useMemo(
    () =>
      scale?.ok && state.ringPx && state.image
        ? ringPxToLngLat(state.ringPx, sizeOf(state.image), scale.frame.mpp)
        : null,
    [scale, state.ringPx, state.image],
  );

  const fits = placement ? bedsFitPicture(state, beds, grid, placement) : false;
  const draftValue = cellDraft === null ? null : Number(cellDraft);
  const draftInvalid =
    cellDraft !== null &&
    (cellDraft.trim() === "" ||
      !Number.isFinite(draftValue) ||
      draftValue! < CELL_M_MIN ||
      draftValue! > CELL_M_MAX);
  const canSave = !saving && !draftInvalid && fits && placement !== null;

  const onOverlayChange = useCallback((next: Placement) => {
    setCellDraft(null);
    setServerError(null);
    setPlacement(next);
  }, []);

  if (!state.image || !scale?.ok || !ring || !placement) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
        <p role="alert" className="text-base text-destructive">
          {tr("incomplete")}
        </p>
        <Button type="button" variant="outline" className="h-11 text-base" onClick={onBack}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          {tc("back")}
        </Button>
      </section>
    );
  }
  const image = state.image;
  const mpp = scale.frame.mpp;

  const num = (n: number, digits = 1) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
  const size = blockSizeM(grid, placement.cellM);

  function setCell(next: number) {
    setCellDraft(null);
    setServerError(null);
    setPlacement((p) => (p ? { ...p, cellM: clampCell(next) } : p));
  }

  function onCellInput(raw: string) {
    setCellDraft(raw);
    setServerError(null);
    const n = Number(raw);
    if (raw.trim() !== "" && Number.isFinite(n) && n >= CELL_M_MIN && n <= CELL_M_MAX) {
      setPlacement((p) => (p ? { ...p, cellM: Math.round(n * 100) / 100 } : p));
    }
  }

  async function save() {
    // Ref, not state: a second tap in the same frame must not send twice.
    if (savingRef.current || !canSave || !placement) return;
    savingRef.current = true;
    setSaving(true);
    setServerError(null);
    const result = await submitLink(
      state,
      placement,
      userId,
      deps ?? {
        upload: (prepared, opts) => uploadBackgroundImage(prepared, opts),
        link: (input) => linkV1PlanToImage(gardenId, input),
        onUploaded,
      },
    );
    if (result.ok) {
      toast.success(t("linkedImage"));
      // Stay locked: the user is leaving, a second tap must not link again.
      router.replace(PLAN_PATH);
      router.refresh();
      return;
    }
    // The stored file was refused: forget it so the retry uploads a fresh one.
    if (result.error === "backgroundUrlInvalid") onUploaded(null);
    setServerError(result.error);
    savingRef.current = false;
    setSaving(false);
  }

  const errorText =
    serverError === null
      ? null
      : serverError === "wizardIncomplete"
        ? tr("incomplete")
        : serverError === "uploadFailed"
          ? tr("uploadFailed")
          : tErr((SHOWN_ERRORS.has(serverError) ? serverError : "generic") as "generic");

  const fieldClass =
    "h-11 w-20 rounded-xl border border-input bg-background px-2 text-center text-base tabular-nums";
  const stepClass =
    "flex size-11 shrink-0 items-center justify-center rounded-xl border border-input bg-background";

  return (
    <div className="flex h-[calc(100dvh-10rem)] min-h-0 flex-col gap-3 landscape-short:flex-row">
      <div className="relative min-h-24 flex-1 overflow-hidden rounded-3xl bg-muted">
        <ImageViewport
          src={image.previewUrl}
          widthPx={image.widthPx}
          heightPx={image.heightPx}
          mpp={mpp}
        >
          {(camera) => (
            <PlaceLayer
              camera={camera}
              ring={ring}
              grid={grid}
              beds={beds}
              placement={placement}
              label={t("imageOverlayLabel")}
              onChange={onOverlayChange}
            />
          )}
        </ImageViewport>
      </div>

      <div
        data-testid="place-panel"
        className="flex max-h-[65%] flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl short:p-3 landscape-short:max-h-none landscape-short:w-[22rem] landscape-short:max-w-[50%] landscape-short:shrink-0"
      >
        {/* Only this part scrolls; Back/Save stay pinned below it. */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <div className="short:hidden">
            <WizardNav step="review" />
          </div>
          <h2 className="text-lg font-semibold">{t("placeTitle")}</h2>

          {/* Wraps: at 320 px the label would otherwise be squeezed to three lines. */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <label htmlFor="v1-cell-size" className="text-base font-medium">
              {t("cellSize")}
            </label>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                className={stepClass}
                aria-label={t("cellSmaller")}
                onClick={() => setCell(placement.cellM - CELL_M_STEP)}
                disabled={placement.cellM <= CELL_M_MIN || saving}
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
                disabled={saving}
                onChange={(e) => onCellInput(e.target.value)}
                onBlur={() => setCellDraft(null)}
              />
              <button
                type="button"
                className={stepClass}
                aria-label={t("cellLarger")}
                onClick={() => setCell(placement.cellM + CELL_M_STEP)}
                disabled={placement.cellM >= CELL_M_MAX || saving}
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

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <label htmlFor="v1-rotation" className="text-base font-medium">
              {t("rotation")}
            </label>
            <div className="flex min-w-40 flex-1 items-center justify-end gap-3">
              <input
                id="v1-rotation"
                type="range"
                min={ROTATION_MIN_DEG}
                max={ROTATION_MAX_DEG}
                step={1}
                className="h-11 max-w-48 min-w-0 flex-1 accent-primary"
                value={placement.rotationDeg}
                aria-valuetext={`${num(placement.rotationDeg, 0)}°`}
                disabled={saving}
                onChange={(e) => {
                  setServerError(null);
                  setPlacement((p) => (p ? { ...p, rotationDeg: Number(e.target.value) } : p));
                }}
              />
              <span className="w-14 text-right text-base tabular-nums" aria-hidden>
                {num(placement.rotationDeg, 0)}°
              </span>
            </div>
          </div>

          <p className="text-base text-muted-foreground">{t("placeHint")}</p>

          <p className="text-base text-muted-foreground">
            {t("summary", { w: num(size.w), h: num(size.h), count: beds.length })}
          </p>

          {!fits && (
            <p role="alert" className="text-base font-medium text-destructive">
              {tErr("objectOutsideImage")}
            </p>
          )}
          {errorText && (
            <div
              role="alert"
              className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
            >
              {errorText}
            </div>
          )}
        </div>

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

function PlaceLayer({
  camera,
  ring,
  grid,
  beds,
  placement,
  label,
  onChange,
}: {
  camera: ImageCamera;
  ring: ReturnType<typeof ringPxToLngLat>;
  grid: GridDims;
  beds: GridBed[];
  placement: Placement;
  label: string;
  onChange: (next: Placement) => void;
}) {
  useCameraTick(camera);
  const center = camera.getCenter();
  const zoom = camera.getZoom();
  if (!center || zoom === undefined) return null;

  // Only the block and its handles take pointer events (the rest is
  // click-through), so anything that reaches here is a block gesture and must
  // not also pan the picture underneath.
  const shield = (e: PointerEvent<HTMLDivElement>) => e.stopPropagation();

  return (
    <div className="pointer-events-none absolute inset-0" onPointerDown={shield}>
      <PlacementOverlay
        camera={{ center, zoom }}
        origin={IMAGE_GARDEN_ORIGIN}
        ring={ring}
        grid={grid}
        beds={beds}
        placement={placement}
        onChange={onChange}
        label={label}
      />
    </div>
  );
}
