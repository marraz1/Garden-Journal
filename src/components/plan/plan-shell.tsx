"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import type { KindCounts } from "@/lib/plan/filters";
import { chipKinds, toggleHidden, visibleKindSet } from "@/lib/plan/filters";
import { resolveVeil } from "@/lib/plan/veil";
import { PlanBackgroundMenu } from "./plan-background-menu";
import { cn } from "@/lib/utils";
import { PlanFirstRunHint } from "./plan-first-run-hint";
import { PlanFilters } from "./plan-filters";
import { PlanLayerContext } from "./plan-layer-context";
import { useReportPlanEditing } from "@/components/assistant/assistant-provider";
import { PlanModeContext, type PlanMode } from "./plan-mode-context";
import { mapControlButtonClass, PlanMapControls } from "./plan-map-controls";
import { ImageViewport } from "./image-viewport";
import { Maximize } from "lucide-react";
import type { ImageCamera } from "@/lib/plan/image-camera";
import { PlanListStateContext, usePlanListStateStore } from "./plan-list-state";
import { PlanViewToggle, type PlanView } from "./plan-view-toggle";
import { usePageScrollLock } from "./use-page-scroll-lock";
import { usePlanPrefs } from "./use-plan-prefs";

/** What the viewport draws under the objects: a picture, or (`blank`) the plain plan. */
export interface PlanShellImage {
  /** The `normalizeBackgroundUrl` result; null when the stored URL did not normalise. */
  src: string | null;
  widthPx: number;
  heightPx: number;
  /** Metres per image pixel. */
  mpp: number;
  /** A garden with no picture (it began on the old satellite map): no background is drawn. */
  blank?: boolean;
}

export interface PlanShellProps {
  gardenId: string;
  /** The garden's stored `map_veil` (percent); null/55 = use the theme default. */
  gardenVeil?: number | null;
  /** Objects per type present in the garden; drives the filter chips (R3.1). */
  kindCounts?: KindCounts;
  /**
   * True for an editor/owner looking at a plan with no objects (R2.9); the hint
   * still stays away once the user has dismissed it.
   */
  firstRun?: boolean;
  /** Replaces the default placeholder of the list view (R2.5). */
  list?: ReactNode;
  /** Objects drawn over the plan. Interactive children need `pointer-events-auto`. */
  children?: ReactNode;
  /** The surface the objects sit on. */
  image: PlanShellImage;
}

/**
 * Full-screen V2 plan (R2.1, R2.4, R2.5). The shell is `fixed` between the app
 * header (z-30) and the bottom tab bar (z-40), so both float over it with
 * their existing glass styling; on md+ it starts right of the side nav.
 *
 * Bottom edge: on mobile the box ends above the tab bar. Nothing floating may
 * sit in the bottom of this box.
 *
 * The viewport stays mounted when the list is shown (the list covers it), so
 * toggling keeps the camera and the loaded picture.
 */
export function PlanShell({
  gardenId,
  gardenVeil,
  kindCounts,
  firstRun = false,
  list,
  children,
  image,
}: PlanShellProps) {
  const t = useTranslations("planShell");
  const tNav = useTranslations("nav");
  usePageScrollLock();

  const [view, setView] = useState<PlanView>("map");
  const listState = usePlanListStateStore();
  const [mode, setMode] = useState<PlanMode>(null);
  const modeState = useMemo(() => ({ mode, setMode }), [mode]);
  // Quick mark (and the draw modes) own the screen: the plan is always shown
  // and the browse chrome (view switch, filters, background menu) steps aside.
  const placing = mode !== null;
  // The shell hides the assistant button while the plan owns the screen (R1.2).
  useReportPlanEditing(placing);
  // Kept after the background is switched off, so pan, zoom and objects carry on.
  const [imageCamera, setImageCamera] = useState<ImageCamera | null>(null);
  const map = imageCamera;
  const [prefs, updatePrefs] = usePlanPrefs(gardenId);
  const { resolvedTheme } = useTheme();

  const background = prefs.background ?? true;
  const veil = resolveVeil({
    stored: prefs.veil,
    garden: gardenVeil,
    dark: resolvedTheme === "dark",
  });
  const listShown = view === "list" && !placing;
  const showNames = prefs.showNames ?? false;
  const hiddenKinds = prefs.hiddenKinds;
  const present = useMemo(() => chipKinds(kindCounts ?? {}), [kindCounts]);
  const hasChips = present.length > 0;
  // A stored type with no objects left has no chip to turn it back on, so it must not count.
  const visibleKinds = useMemo(
    () => visibleKindSet((hiddenKinds ?? []).filter((k) => present.includes(k))),
    [hiddenKinds, present],
  );
  const layerState = useMemo(
    () => ({ map, showNames, visibleKinds }),
    [map, showNames, visibleKinds],
  );

  return (
    <PlanLayerContext.Provider value={layerState}>
      <PlanModeContext.Provider value={modeState}>
        <div
          data-testid="plan-shell"
          className="group/plan fixed inset-x-0 top-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 overscroll-none bg-muted md:right-[var(--assistant-dock,0px)] md:bottom-0 md:left-60"
        >
          {/* The plan has no visible page title; this keeps the heading outline rooted. */}
          <h1 className="sr-only">{tNav("plan")}</h1>
          <div className="relative size-full overflow-hidden">
            <ImageViewport
              src={image.src}
              widthPx={image.widthPx}
              heightPx={image.heightPx}
              mpp={image.mpp}
              veil={veil.explicit}
              backgroundHidden={!!image.blank || !background}
              doubleTapZoom={!placing}
              onCamera={setImageCamera}
              showControls={false}
            />
            {/* Beside the viewport, not inside it: object taps and handles never reach its pan gestures. */}
            <div className="pointer-events-none absolute inset-0 z-10">{children}</div>
          </div>

          {listShown && (
            <section
              aria-label={t("listTitle")}
              data-testid="plan-list"
              className={cn(
                "absolute inset-0 z-[25] overflow-y-auto overscroll-contain bg-background px-4 pb-24",
                // Chips end at 168px; without them the view switch row ends at 128px.
                hasChips ? "pt-[11rem] md:pt-32" : "pt-32",
              )}
            >
              <PlanListStateContext.Provider value={listState}>
                {list ?? (
                  <p className="text-center text-balance text-muted-foreground">{t("listEmpty")}</p>
                )}
              </PlanListStateContext.Provider>
            </section>
          )}

          <div className="pointer-events-none absolute inset-0 z-30">
            {/* Mobile: switch + layers share a row, chips wrap onto their own row below.
                md+: all three sit on one row (R6.8, v2-plan-Desktop); chips scroll sideways. */}
            {!placing && (
              <div
                data-testid="plan-toolbar"
                className="absolute inset-x-3 top-[4.5rem] flex flex-wrap items-start gap-x-2 md:flex-nowrap landscape-short:flex-nowrap"
              >
                <PlanViewToggle view={view} onChange={setView} />
                {kindCounts && (
                  <PlanFilters
                    counts={kindCounts}
                    hidden={hiddenKinds ?? []}
                    onToggle={(kind) =>
                      updatePrefs({ hiddenKinds: toggleHidden(hiddenKinds ?? [], kind) })
                    }
                    className="order-last w-full md:order-none md:w-auto md:min-w-0 md:flex-1 landscape-short:order-none landscape-short:w-auto landscape-short:min-w-0 landscape-short:flex-1"
                  />
                )}
                <div className="ml-auto">
                  <PlanBackgroundMenu
                    background={background}
                    onBackgroundChange={(on) => updatePrefs({ background: on })}
                    veil={veil.value}
                    onVeilChange={(value) => updatePrefs({ veil: value })}
                    showNames={showNames}
                    onShowNamesChange={(on) => updatePrefs({ showNames: on })}
                    pictureless={!!image.blank}
                  />
                </div>
              </div>
            )}
            <PlanFirstRunHint
              show={firstRun && !placing && !listShown && !prefs.hintDismissed}
              onDismiss={() => updatePrefs({ hintDismissed: true })}
            />
            {!listShown && (
              <PlanMapControls
                map={imageCamera}
                className={cn(
                  "absolute top-[10.5rem] right-3 md:top-[8rem] landscape-short:top-[8rem]",
                  // A peek card docks to the right in short landscape: stay left of it.
                  "max-md:landscape-short:group-has-[[data-testid=plan-object-card]]/plan:right-[calc(min(22rem,50%)+1rem)]",
                  // A bottom-sheet card on a portrait phone reaches up to the buttons: lay them in a row.
                  "max-md:portrait:group-has-[[data-testid=plan-object-card]]/plan:flex-row",
                  // The draw sheet is docked to the right in short landscape: stay left of it.
                  mode?.type === "draw" && "landscape-short:right-[calc(min(24rem,50%)+0.75rem)]",
                )}
              >
                <button
                  type="button"
                  className={mapControlButtonClass}
                  aria-label={t("imageFit")}
                  disabled={!imageCamera}
                  onClick={() => imageCamera?.fit()}
                >
                  <Maximize className="size-5" aria-hidden />
                </button>
              </PlanMapControls>
            )}
          </div>
        </div>
      </PlanModeContext.Provider>
    </PlanLayerContext.Provider>
  );
}
