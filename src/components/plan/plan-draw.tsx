"use client";

import { useId, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MutableRefObject } from "react";
import { Check, ChevronDown, ChevronUp, Crosshair, Minus, Plus, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ObjectKind } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import {
  MAX_NAME_LENGTH,
  drawKindsLike,
  drawMetrics,
  type DrawDraft,
  type DrawIssue,
  type PlaceRefusal,
  type RectSide,
} from "@/lib/plan/draw";
import { arrowDirection, screenDeltaToLocal } from "@/lib/plan/object-gestures";
import type { ObjectTransform } from "@/lib/plan/object-layer";
import { MAX_GEOMETRY_POINTS } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { LayerAnchor } from "./plan-object-layer";
import type { DrawBusy } from "./use-draw-shape";

/** Where the aim mark sits, as a fraction of the plan height: clear of the bars and the sheet. */
export const AIM_Y = 0.42;

/** Crosshair arrow step in metres; a garden is crossed in tens of them. */
const CROSSHAIR_M = 1;
const CROSSHAIR_BIG_M = 5;

export interface PlanDrawProps {
  kind: ObjectKind;
  draft: DrawDraft;
  busy: DrawBusy;
  /** An `errors.*` key when the last save failed; the drawing is still on screen. */
  error: string | null;
  issue: DrawIssue | null;
  refusal: PlaceRefusal | null;
  /** No map under the layer: the crosshair is the way to place points. */
  crosshair: boolean;
  /** A map is under the layer and points go to the aim mark (fixed on screen). */
  aim: boolean;
  onKind: (kind: ObjectKind) => void;
  onUndo: () => void;
  onCancel: () => void;
  onSave: () => void;
  onName: (name: string) => void;
  onStep: (side: RectSide, direction: 1 | -1) => void;
  onSide: (side: RectSide, metres: number) => void;
  /** Keyboard / button placement: the map centre, or the crosshair without a map. */
  onAddPoint: () => void;
}

/** "2,5" and "2.5" both mean two and a half, ".5" and "2." are half and two; anything else is not a number. */
export function parseMetres(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function SideField({
  label,
  value,
  disabled,
  downLabel,
  upLabel,
  onStep,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  downLabel: string;
  upLabel: string;
  onStep: (direction: 1 | -1) => void;
  onChange: (metres: number) => void;
}) {
  const locale = useLocale();
  const id = useId();
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
  // What the field shows while the user is typing; reset to the stored value on blur or +/-.
  const [text, setText] = useState<string | null>(null);

  return (
    <div className="min-w-0 flex-1">
      <label
        htmlFor={id}
        className="block text-base text-muted-foreground landscape-short:leading-5"
      >
        {label}
      </label>
      <div className="flex items-center gap-1 landscape-short:gap-0">
        <Button
          type="button"
          variant="outline"
          size="icon-touch"
          aria-label={downLabel}
          disabled={disabled}
          onClick={() => {
            setText(null);
            onStep(-1);
          }}
        >
          <Minus aria-hidden />
        </Button>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          value={text ?? fmt(value)}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseMetres(e.target.value);
            if (n !== null) onChange(n);
          }}
          onBlur={() => setText(null)}
          className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-2 text-center text-base tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 landscape-short:px-0.5"
        />
        <Button
          type="button"
          variant="outline"
          size="icon-touch"
          aria-label={upLabel}
          disabled={disabled}
          onClick={() => {
            setText(null);
            onStep(1);
          }}
        >
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/**
 * The draw chrome (R4.3, R4.4, design `v2-plan-DrawArea`): a top bar with the
 * title and Cancel, a hint or the reason Save is not available, and a bottom
 * sheet with the live area or length, the size fields (rectangles), the name
 * and Save. Floating layers, so glass is allowed. Rendered inside the map
 * layer's click-through container: everything interactive is
 * `pointer-events-auto`.
 */
export function PlanDraw({
  kind,
  draft,
  busy,
  error,
  issue,
  refusal,
  crosshair,
  aim,
  onKind,
  onUndo,
  onCancel,
  onSave,
  onName,
  onStep,
  onSide,
  onAddPoint,
}: PlanDrawProps) {
  const t = useTranslations("planDraw");
  const tErr = useTranslations("errors");
  const kinds = useTranslations("objectKinds");
  const nameId = useId();
  const saveId = useId();
  // Short landscape only: the hint, the type picker and the name fold away so the size fields fit (#223).
  const [more, setMore] = useState(false);
  const Icon = OBJECT_CATALOG[kind].icon;
  const saving = busy === "saving";
  const metrics = drawMetrics(draft);
  const similar = drawKindsLike(kind);
  const isRect = draft.cls === "rect";

  const metricText =
    metrics.type === "length"
      ? `${t("totalLength", { m: metrics.m })} · ${t("points", { count: metrics.points })}`
      : metrics.corners === undefined
        ? t("area", { m2: metrics.m2 })
        : `${t("area", { m2: metrics.m2 })} · ${t("corners", { count: metrics.corners })}`;

  // One message at a time under the top bar: a blocking problem beats the hint.
  let problem: string | null = null;
  if (error) {
    problem = `${t("saveFailed")} ${tErr.has(error as "generic") ? tErr(error as "generic") : tErr("generic")}`;
  } else if (issue && issue.type !== "needMore") {
    problem = t(issue.type);
  } else if (refusal) {
    problem = t(refusal, { max: MAX_GEOMETRY_POINTS });
  }
  const progress =
    issue?.type === "needMore"
      ? draft.cls === "polygon"
        ? t("needCorners", { remaining: issue.remaining })
        : t("needPoints", { remaining: issue.remaining })
      : null;
  const hint = isRect ? t("hint.rect") : crosshair ? t("hint.crosshair") : t(`hint.${draft.cls}`);

  return (
    <>
      {aim && !isRect && (
        <span
          aria-hidden
          data-testid="draw-aim"
          className="pointer-events-none absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <Crosshair className="size-8 text-white drop-shadow-[0_0_2px_rgb(0_0_0/0.9)]" />
        </span>
      )}

      {/* Portrait: the bar, hint and sheet float on their own. Short landscape: one column on the
          right, so the map keeps the whole left side and every handle can be reached (#217). */}
      <div
        data-testid="draw-chrome"
        className="pointer-events-none contents landscape-short:absolute landscape-short:top-[4.5rem] landscape-short:right-0 landscape-short:bottom-10 landscape-short:flex landscape-short:w-[min(24rem,50%)] landscape-short:flex-col landscape-short:gap-1 landscape-short:[@media(max-height:20rem)]:pointer-events-auto landscape-short:[@media(max-height:20rem)]:overflow-y-auto"
      >
        <div
          role="region"
          aria-label={t("barLabel")}
          data-testid="draw-bar"
          className="pointer-events-auto absolute inset-x-3 top-[4.5rem] flex items-center gap-2 rounded-2xl border border-border/70 glass p-1.5 pl-3 landscape-short:static landscape-short:mx-3 landscape-short:shrink-0 landscape-short:p-1 landscape-short:pl-3"
        >
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white dark:text-neutral-900"
            style={{ backgroundColor: OBJECT_CATALOG[kind].colorVar }}
          >
            <Icon className="size-5" />
          </span>
          {/* Shortest landscape: no room beside Cancel and Save, so the title is for assistive tech only (#249); the icon still shows the kind. */}
          <p className="min-w-0 flex-1 truncate text-base leading-tight font-medium landscape-short:[@media(max-height:20rem)]:sr-only">
            {t(`title.${kind}`)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="landscape-short:[@media(max-height:20rem)]:ml-auto"
            disabled={saving}
            onClick={onCancel}
          >
            {t("cancel")}
          </Button>
          {/* Shortest landscape only (#249): the column is 128 px tall, bar + fields + action row
              need 181, so Save moves up beside Cancel (the row's own Save is hidden there). Named
              after the row's button, so there is one Save for a screen reader and one label to keep. */}
          <Button
            type="button"
            size="icon-touch"
            data-testid="draw-save-compact"
            aria-labelledby={saveId}
            className="hidden landscape-short:[@media(max-height:20rem)]:inline-flex"
            disabled={saving || issue !== null}
            onClick={onSave}
          >
            <Check aria-hidden />
          </Button>
        </div>

        {problem ? (
          <p
            role="alert"
            data-testid="draw-problem"
            className="pointer-events-auto absolute top-[8.5rem] right-16 left-3 z-30 max-h-[30%] overflow-y-auto rounded-2xl border border-destructive/50 glass p-3 text-base text-destructive landscape-short:static landscape-short:mx-3 landscape-short:shrink-0"
          >
            {problem}
          </p>
        ) : (
          // Short portrait (#249): the hint would leave the draft a ~26 px band at 320 x 568, so it
          // is sr-only there (rect: the handles and fields explain themselves). Point-placing
          // kinds need the "tap the map" words, so their copy moves into the sheet body instead.
          <p
            data-testid="draw-hint"
            className={cn(
              "pointer-events-none absolute top-[8.5rem] right-16 left-3 rounded-2xl border border-border/70 glass px-3 py-2 text-base landscape-short:hidden",
              isRect ? "portrait-short:sr-only" : "portrait-short:hidden",
            )}
          >
            {hint}
          </p>
        )}

        <div
          role="group"
          aria-label={t("dimensions")}
          data-testid="draw-sheet"
          className="pointer-events-auto absolute inset-x-0 bottom-10 flex max-h-[45%] flex-col rounded-t-3xl border border-border/70 glass landscape-short:static landscape-short:mx-0 landscape-short:max-h-none landscape-short:min-h-0 landscape-short:flex-1 landscape-short:rounded-l-3xl landscape-short:rounded-tr-none landscape-short:[@media(max-height:20rem)]:flex-none"
        >
          {/* Only this part scrolls: the action row below is always on screen. */}
          <div
            data-testid="draw-sheet-body"
            className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-3 pb-1 landscape-short:gap-1 landscape-short:px-0 landscape-short:py-0.5"
          >
            {!problem && (
              <p
                data-testid="draw-hint-inline"
                className={cn(
                  "hidden text-base text-muted-foreground landscape-short:[@media(max-height:20rem)]:hidden",
                  more && "landscape-short:block",
                  !isRect && "portrait-short:block",
                )}
              >
                {hint}
              </p>
            )}
            {similar.length > 1 && (
              <div
                role="group"
                aria-label={t("types")}
                data-testid="draw-types"
                className={cn("flex gap-2 overflow-x-auto", !more && "landscape-short:hidden")}
              >
                {similar.map((k) => {
                  const KindIcon = OBJECT_CATALOG[k].icon;
                  const on = k === kind;
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      disabled={saving}
                      onClick={() => onKind(k)}
                      style={on ? { borderColor: OBJECT_CATALOG[k].colorVar } : undefined}
                      className={cn(
                        "flex tap-target shrink-0 items-center gap-1.5 rounded-2xl border px-3 text-base font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50",
                        on
                          ? "border-2 bg-card text-foreground"
                          : "border-border/70 text-muted-foreground",
                      )}
                    >
                      <KindIcon aria-hidden className="size-5" />
                      {kinds(k)}
                    </button>
                  );
                })}
              </div>
            )}

            <p
              role="status"
              aria-live="polite"
              data-testid="draw-metrics"
              className={cn(
                "text-base font-medium tabular-nums",
                isRect && !more && "landscape-short:sr-only",
              )}
            >
              {metricText}
            </p>
            {progress && (
              <p data-testid="draw-progress" className="text-base text-muted-foreground">
                {progress}
              </p>
            )}

            {isRect && draft.rect && (
              <div className="flex gap-3 landscape-short:gap-0">
                <SideField
                  label={t("length")}
                  value={draft.rect.w}
                  disabled={saving}
                  downLabel={t("lengthDown")}
                  upLabel={t("lengthUp")}
                  onStep={(d) => onStep("w", d)}
                  onChange={(m) => onSide("w", m)}
                />
                <SideField
                  label={t("width")}
                  value={draft.rect.h}
                  disabled={saving}
                  downLabel={t("widthDown")}
                  upLabel={t("widthUp")}
                  onStep={(d) => onStep("h", d)}
                  onChange={(m) => onSide("h", m)}
                />
              </div>
            )}

            <div data-testid="draw-name" className={cn(!more && "landscape-short:hidden")}>
              <label htmlFor={nameId} className="block text-base text-muted-foreground">
                {t("name")}
              </label>
              <input
                id={nameId}
                type="text"
                autoComplete="off"
                maxLength={MAX_NAME_LENGTH}
                disabled={saving}
                value={draft.name}
                onChange={(e) => onName(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              />
            </div>
          </div>

          <div
            data-testid="draw-actions"
            className="flex shrink-0 items-center gap-2 border-t border-border/50 p-3 pt-2 landscape-short:flex-wrap landscape-short:gap-1 landscape-short:p-1"
          >
            {!isRect && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  className="landscape-short:w-11 landscape-short:px-0"
                  disabled={saving || draft.points.length === 0}
                  onClick={onUndo}
                >
                  <Undo2 aria-hidden />
                  <span className="landscape-short:sr-only">
                    {draft.cls === "polygon" ? t("undoCorner") : t("undoPoint")}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-touch"
                  disabled={saving}
                  aria-label={crosshair ? t("addAtCrosshair") : t("addAtCentre")}
                  title={crosshair ? t("addAtCrosshair") : t("addAtCentre")}
                  onClick={onAddPoint}
                >
                  <Crosshair aria-hidden />
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-touch"
              data-testid="draw-more"
              aria-expanded={more}
              aria-label={more ? t("lessOptions") : t("moreOptions")}
              title={more ? t("lessOptions") : t("moreOptions")}
              className="hidden landscape-short:inline-flex"
              onClick={() => setMore((v) => !v)}
            >
              {more ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
            </Button>
            <Button
              type="button"
              size="touch"
              id={saveId}
              className="ml-auto landscape-short:px-3 landscape-short:[@media(max-height:20rem)]:hidden"
              disabled={saving || issue !== null}
              onClick={onSave}
            >
              {saving ? t("saving") : t("save")}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * The keyboard / no-map way to place points: a focusable crosshair in the
 * layer. Arrow keys move it along the SCREEN direction (Shift = bigger steps),
 * Enter or Space adds a point where it is. With a map the map centre is used
 * instead (the bar's button), so this is only drawn without one.
 */
export function DrawCrosshair({
  x,
  y,
  transformRef,
  label,
  onMove,
  onAdd,
}: {
  x: number;
  y: number;
  transformRef: MutableRefObject<ObjectTransform | null>;
  label: string;
  onMove: (x: number, y: number) => void;
  onAdd: () => void;
}) {
  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      onAdd();
      return;
    }
    const dir = arrowDirection(e.key);
    const tr = transformRef.current;
    if (!dir || !tr) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? CROSSHAIR_BIG_M : CROSSHAIR_M;
    const [lx, ly] = screenDeltaToLocal(tr, dir[0], dir[1]);
    const len = Math.hypot(lx, ly) || 1;
    onMove(x + (lx / len) * step, y + (ly / len) * step);
  };

  return (
    <LayerAnchor id="draw-crosshair" x={x} y={y}>
      <button
        type="button"
        data-testid="draw-crosshair"
        aria-label={label}
        onKeyDown={onKeyDown}
        onClick={onAdd}
        className="pointer-events-auto absolute flex items-center justify-center rounded-full outline-none focus-visible:shadow-[0_0_0_3px_#fff,0_0_0_6px_#000]"
        style={{ width: 44, height: 44, left: -22, top: -22 }}
      >
        <Crosshair aria-hidden className="size-7 text-white drop-shadow-[0_0_2px_rgb(0_0_0/0.9)]" />
      </button>
    </LayerAnchor>
  );
}

/** The placed corners / points as small upright dots; the newest is ringed. Purely visual. */
export function DrawVertices({
  points,
  colour,
}: {
  points: readonly (readonly [number, number])[];
  colour: string;
}) {
  return (
    <>
      {points.map(([x, y], i) => (
        <LayerAnchor key={i} id={`draw-vertex-${i}`} x={x} y={y}>
          <span
            aria-hidden
            data-testid="draw-vertex"
            className={cn(
              "pointer-events-none absolute -top-2 -left-2 size-4 rounded-full border-2 border-white shadow-md dark:border-black/70",
              i === points.length - 1 && "ring-4 ring-white/70",
            )}
            style={{ backgroundColor: colour }}
          />
        </LayerAnchor>
      ))}
    </>
  );
}
