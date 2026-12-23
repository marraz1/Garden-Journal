"use client";

import { Crosshair, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ObjectKind } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { QUICK_MARK_KINDS } from "@/lib/plan/quick-mark";
import { cn } from "@/lib/utils";
import type { QuickMarkBusy } from "./use-quick-mark";

export interface PlanQuickMarkProps {
  kind: ObjectKind;
  count: number;
  busy: QuickMarkBusy;
  /** An `errors.*` key when the last save failed; the marks are still on screen. */
  error: string | null;
  canUndo: boolean;
  onKind: (kind: ObjectKind) => void;
  onUndo: () => void;
  onDone: () => void;
  /** Keyboard / no-map placement: marks at the middle of the view. */
  onPlaceAtCentre: () => void;
}

/**
 * The quick mark chrome (R4.2, design `v2-plan-Mark`): a top bar with title,
 * counter, Undo and Done, a hint, and a bottom bar to switch the type. Floating
 * layers, so glass is allowed. Rendered inside the map layer's click-through
 * container: everything interactive is `pointer-events-auto`.
 */
export function PlanQuickMark({
  kind,
  count,
  busy,
  error,
  canUndo,
  onKind,
  onUndo,
  onDone,
  onPlaceAtCentre,
}: PlanQuickMarkProps) {
  const t = useTranslations("planQuickMark");
  const tErr = useTranslations("errors");
  const kinds = useTranslations("objectKinds");
  const Icon = OBJECT_CATALOG[kind].icon;
  const colour = OBJECT_CATALOG[kind].colorVar;
  const saving = busy === "saving";

  return (
    <>
      {/* Bar and hint share one column, so a count that wraps pushes the hint down instead of being covered. */}
      <div
        data-testid="quick-mark-top"
        className="pointer-events-none absolute inset-x-3 top-[4.5rem] flex flex-col gap-2"
      >
        <div
          role="region"
          aria-label={t("barLabel")}
          data-testid="quick-mark-bar"
          className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-border/70 glass p-1.5 pl-3"
        >
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white dark:text-neutral-900"
            style={{ backgroundColor: colour }}
          >
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base leading-tight font-medium text-balance">{t(`title.${kind}`)}</p>
            <p
              role="status"
              data-testid="quick-mark-count"
              className="text-base leading-tight text-pretty text-muted-foreground"
            >
              {t("marked", { count })}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="touch"
            className="shrink-0"
            disabled={!canUndo || busy !== null}
            onClick={onUndo}
          >
            <Undo2 aria-hidden />
            {/* Icon only on a phone: the title and count get the room instead of being cut. */}
            <span className="sr-only min-[420px]:not-sr-only">{t("undo")}</span>
          </Button>
          <Button
            type="button"
            size="touch"
            className="shrink-0"
            disabled={saving}
            onClick={onDone}
          >
            {saving ? t("saving") : t("done")}
          </Button>
        </div>

        {error ? (
          <p
            role="alert"
            data-testid="quick-mark-error"
            className="pointer-events-auto z-30 mr-[3.25rem] max-h-[30vh] overflow-y-auto rounded-2xl border border-destructive/50 glass p-3 text-base text-destructive"
          >
            {t("saveFailed")}{" "}
            {tErr.has(error as "generic") ? tErr(error as "generic") : tErr("generic")}
          </p>
        ) : (
          <p className="pointer-events-none mr-[3.25rem] rounded-2xl border border-border/70 glass px-3 py-2 text-base">
            {t("hint")}
          </p>
        )}
      </div>

      <div
        role="group"
        aria-label={t("types")}
        data-testid="quick-mark-types"
        className="pointer-events-auto absolute inset-x-0 bottom-10 flex items-end gap-2 rounded-t-3xl border border-border/70 glass p-3"
      >
        {/* Wraps to a second row rather than scrolling sideways. */}
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          {QUICK_MARK_KINDS.map((k) => {
            const KindIcon = OBJECT_CATALOG[k].icon;
            const on = k === kind;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => onKind(k)}
                style={on ? { borderColor: OBJECT_CATALOG[k].colorVar } : undefined}
                className={cn(
                  "flex tap-target shrink-0 items-center gap-1.5 rounded-2xl border px-3 text-base font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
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
        <Button
          type="button"
          variant="outline"
          size="icon-touch"
          className="shrink-0"
          aria-label={t("atCentre")}
          title={t("atCentre")}
          onClick={onPlaceAtCentre}
        >
          <Crosshair aria-hidden />
        </Button>
      </div>
    </>
  );
}
