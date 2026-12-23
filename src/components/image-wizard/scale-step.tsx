"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { ImageViewport } from "@/components/plan/image-viewport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePageScrollLock } from "@/components/plan/use-page-scroll-lock";
import {
  MAX_REAL_WIDTH_M,
  MIN_REAL_WIDTH_M,
  MIN_REFERENCE_LINE_PX,
  type ImagePlanError,
} from "@/lib/image-plan";
import { formatCentimetres, formatMetres, formatWhole } from "@/lib/image-wizard/format";
import {
  lineLengthPx,
  parseMetres,
  withLineLengthPx,
  type ReferenceLine,
  type ScaleMode,
  type ScaleResolution,
} from "@/lib/image-wizard/scale";
import type { PreparedBackground } from "@/lib/images";
import { cn } from "@/lib/utils";
import { ReferenceLineOverlay } from "./reference-line";
import { WizardActions, WizardNav } from "./wizard-nav";

/**
 * The picture is shown at an arbitrary provisional scale here (1 px = 1 m):
 * the camera only needs some positive scale to fit and zoom, and every
 * measurement on this step is in image pixels.
 */
const PROVISIONAL_MPP = 1;
const noop = () => {};

/** Message values for every `scaleErrors.*` string, so none can be missing a placeholder. */
const ERROR_VALUES = {
  minPx: MIN_REFERENCE_LINE_PX,
  min: MIN_REAL_WIDTH_M,
  max: MAX_REAL_WIDTH_M,
};

/**
 * Wizard step 2: tell us how big the picture is. Two ways to one number
 * (metres per pixel): a measuring line of known length (default), or the real
 * width of the whole picture with the height derived. Both validate with the
 * server's functions (`resolveScale`).
 */
export function ScaleStep({
  image,
  mode,
  line,
  lengthText,
  widthText,
  scale,
  onMode,
  onLine,
  onLength,
  onWidth,
  onBack,
  onNext,
  className,
  nav,
  hideTitle = false,
  notice,
  footer,
}: {
  /** Only what is drawn: Settings passes the stored picture, which has no `File`. */
  image: Pick<PreparedBackground, "previewUrl" | "widthPx" | "heightPx">;
  mode: ScaleMode;
  line: ReferenceLine | null;
  lengthText: string;
  widthText: string;
  scale: ScaleResolution;
  onMode: (mode: ScaleMode) => void;
  onLine: (line: ReferenceLine) => void;
  onLength: (text: string) => void;
  onWidth: (text: string) => void;
  onBack?: () => void;
  onNext?: () => void;
  /** Overrides the wizard's fixed height (Settings fills its own dialog). */
  className?: string;
  /** Replaces the "Step 2 of 4" header. */
  nav?: ReactNode;
  /** Drops the "How big is the picture?" heading (Settings already shows its own title). */
  hideTitle?: boolean;
  /** Extra message in the scrolling part, after the scale's own errors. */
  notice?: ReactNode;
  /** Replaces the Back/Next row; stays pinned below the scrolling part. */
  footer?: ReactNode;
}) {
  const t = useTranslations("imageWizard.scale");
  const tErr = useTranslations("imageWizard.scaleErrors");
  const locale = useLocale();
  const ids = useId();
  usePageScrollLock();
  const [pxDraft, setPxDraft] = useState<string | null>(null);
  const [pxBad, setPxBad] = useState(false);

  const size = { widthPx: image.widthPx, heightPx: image.heightPx };
  const typed = mode === "line" ? lengthText : widthText;
  const error: ImagePlanError | null = !scale.ok && !scale.empty ? scale.error : null;
  const inputId = `${ids}-${mode}`;
  const errId = `${ids}-err`;
  const widthNum = parseMetres(widthText);
  const derivedHeight =
    mode === "width" && Number.isFinite(widthNum) && widthNum > 0
      ? (widthNum * image.heightPx) / image.widthPx
      : null;

  function onPx(text: string) {
    setPxDraft(text);
    const next = line ? withLineLengthPx(line, parseMetres(text), size) : null;
    if (next) {
      setPxBad(false);
      onLine(next);
    } else {
      setPxBad(true);
    }
  }

  return (
    <div
      className={cn(
        // Fits exactly between the top bar and the tab bar (no fixed minimum, which
        // pushed Back/Next under the bar on short phones); sideways it is two columns.
        "flex h-[calc(100dvh-10rem)] min-h-0 flex-col gap-3 landscape-short:flex-row",
        className,
      )}
    >
      <div className="relative min-h-24 flex-1 overflow-hidden rounded-3xl bg-muted">
        <ImageViewport
          src={image.previewUrl}
          widthPx={image.widthPx}
          heightPx={image.heightPx}
          mpp={PROVISIONAL_MPP}
        >
          {(camera) =>
            mode === "line" && line ? (
              <ReferenceLineOverlay
                camera={camera}
                src={image.previewUrl}
                line={line}
                onChange={onLine}
              />
            ) : null
          }
        </ImageViewport>
      </div>

      <div
        data-testid="scale-panel"
        className="flex max-h-[65%] flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl short:p-3 landscape-short:max-h-none landscape-short:w-[22rem] landscape-short:max-w-[50%] landscape-short:shrink-0"
      >
        {/* Only this part scrolls; Back/Next stay pinned below it. */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          {nav === undefined ? (
            <div className="short:hidden">
              <WizardNav step="scale" />
            </div>
          ) : (
            nav
          )}
          {!hideTitle && <h1 className="text-xl font-semibold short:sr-only">{t("title")}</h1>}

          <div role="group" aria-label={t("modeLabel")} className="grid grid-cols-2 gap-2">
            {(["line", "width"] as const).map((m) => (
              <Button
                key={m}
                type="button"
                variant={mode === m ? "default" : "outline"}
                aria-pressed={mode === m}
                className="h-auto min-h-11 text-base whitespace-normal"
                onClick={() => onMode(m)}
              >
                {m === "line" ? t("modeLine") : t("modeWidth")}
              </Button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={inputId} className="text-base">
              {mode === "line" ? t("lengthLabel") : t("widthLabel")}
            </Label>
            <Input
              id={inputId}
              value={typed}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errId : undefined}
              onChange={(e) =>
                mode === "line" ? onLength(e.target.value) : onWidth(e.target.value)
              }
              className="h-11 text-base"
            />
            <p className="text-base text-muted-foreground">
              {mode === "line" ? t("lengthHint") : t("widthHint")}
            </p>
          </div>
          {/* After the input, so the field is the first thing in reach on short screens. */}
          {mode === "line" && <p className="text-base text-muted-foreground">{t("lineHint")}</p>}

          {mode === "line" && line && (
            <details className="text-base">
              <summary className="flex min-h-11 cursor-pointer items-center rounded-lg text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                {t("pxDetails")}
              </summary>
              <div className="flex flex-col gap-1.5 pt-1">
                <Label htmlFor={`${ids}-px`} className="text-base">
                  {t("pxLabel")}
                </Label>
                <Input
                  id={`${ids}-px`}
                  value={pxDraft ?? String(Math.round(lineLengthPx(line)))}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={pxBad ? true : undefined}
                  onChange={(e) => onPx(e.target.value)}
                  onBlur={() => {
                    setPxDraft(null);
                    setPxBad(false);
                  }}
                  className="h-11 text-base"
                />
                <p className="text-base text-muted-foreground">{t("pxHint")}</p>
                {pxBad && (
                  <p role="alert" className="text-base font-medium text-destructive">
                    {t("pxInvalid")}
                  </p>
                )}
              </div>
            </details>
          )}
          {mode === "line" && line && (
            <p className="text-base text-muted-foreground">
              {t("lineSummary", { px: formatWhole(lineLengthPx(line), locale) })}
            </p>
          )}

          {derivedHeight !== null && (
            <p className="text-base text-muted-foreground" data-testid="derived-height">
              {t("derivedHeight", { height: formatMetres(derivedHeight, locale) })}
            </p>
          )}

          <div role="status" aria-live="polite" className="flex flex-col gap-1">
            {scale.ok ? (
              <p className="text-base font-semibold" data-testid="scale-result">
                {t("result", {
                  width: formatMetres(scale.frame.widthM, locale),
                  height: formatMetres(scale.frame.heightM, locale),
                  cm: formatCentimetres(scale.frame.mpp, locale),
                })}
              </p>
            ) : (
              scale.empty && <p className="text-base text-muted-foreground">{t("resultPending")}</p>
            )}
          </div>
          {error && (
            <p
              id={errId}
              role="alert"
              className={cn(
                "rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive",
              )}
            >
              {tErr(error, ERROR_VALUES)}
            </p>
          )}
          {notice}
        </div>
        {footer ?? (
          <WizardActions onBack={onBack} onNext={onNext ?? noop} nextDisabled={!scale.ok} />
        )}
      </div>
    </div>
  );
}
