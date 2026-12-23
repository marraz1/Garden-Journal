"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import type { KindCounts } from "@/lib/plan/filters";
import { chipKinds, toggleHidden, visibleKindSet } from "@/lib/plan/filters";
import type { MapsConfig } from "@/lib/maps/config";
import { resolveVeil } from "@/lib/plan/veil";
import { PlanBackgroundMenu } from "./plan-background-menu";
import { cn } from "@/lib/utils";
import { PlanFirstRunHint } from "./plan-first-run-hint";
import { PlanFilters } from "./plan-filters";
import { PlanLayerContext } from "./plan-layer-context";
import { PlanModeContext, type PlanMode } from "./plan-mode-context";
import { mapControlButtonClass, PlanMapControls } from "./plan-map-controls";
import { PlanMapLayer } from "./plan-map-layer";
import { ImageViewport } from "./image-viewport";
import { useGoogleCamera } from "./use-google-camera";
import { Maximize } from "lucide-react";
import type { ImageCamera } from "@/lib/plan/image-camera";
import type { PlanCamera, PlanLatLng } from "@/lib/plan/plan-camera";
import { PlanViewToggle, type PlanView } from "./plan-view-toggle";
import { usePageScrollLock } from "./use-page-scroll-lock";
import { usePlanPrefs } from "./use-plan-prefs";

/** An uploaded-image garden: the viewport replaces the Google map and no Google code runs. */
export interface PlanShellImage {
  /** The `normalizeBackgroundUrl` result; null when the stored URL did not normalise. */
  src: string | null;
  widthPx: number;
  heightPx: number;
  /** Metres per image pixel. */
  mpp: number;
}

export interface PlanShellProps {
  gardenId: string;
  center: PlanLatLng;
  zoom: number;
  bearing?: number;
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
  /** Objects drawn over the map. Interactive children need `pointer-events-auto`. */
  children?: ReactNode;
  /** Set for an image garden: shows the image viewport instead of the map. */
  image?: PlanShellImage;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  mapsConfig?: MapsConfig | null;
}

/**
 * Full-screen V2 plan (R2.1, R2.4, R2.5). The shell is `fixed` between the app
 * header (z-30) and the bottom tab bar (z-40), so both float over it with
 * their existing glass styling; on md+ it starts right of the side nav.
 *
 * Bottom edge: on mobile the box ends above the tab bar, which is what keeps
 * Google's logo and copyright (drawn at the bottom of the map box) uncovered.
 * Nothing floating may sit in the bottom of this box.
 *
 * The map stays mounted when the list is shown (it is only hidden), so toggling
 * never creates, or bills, a second map.
 */
export function PlanShell({
  gardenId,
  center,
  zoom,
  bearing,
  gardenVeil,
  kindCounts,
  firstRun = false,
  list,
  children,
  image,
  mapsConfig,
}: PlanShellProps) {
  const t = useTranslations("planShell");
  usePageScrollLock();

  const [view, setView] = useState<PlanView>("map");
  const [mode, setMode] = useState<PlanMode>(null);
  const modeState = useMemo(() => ({ mode, setMode }), [mode]);
  // Quick mark (and later the draw modes) own the screen: the map is always shown
  // and the browse chrome (view switch, filters, background menu) steps aside.
  const placing = mode !== null;
  const [googleMap, setMap] = useGoogleCamera();
  // Kept after the background is switched off, so pan, zoom and objects carry on.
  const [imageCamera, setImageCamera] = useState<ImageCamera | null>(null);
  const map: PlanCamera | null = image ? imageCamera : googleMap;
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
          className="fixed inset-x-0 top-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 overscroll-none bg-muted md:bottom-0 md:left-60"
        >
          {image ? (
            <div className="relative size-full overflow-hidden">
              <ImageViewport
                src={image.src}
                widthPx={image.widthPx}
                heightPx={image.heightPx}
                mpp={image.mpp}
                veil={veil.explicit}
                backgroundHidden={!background}
                doubleTapZoom={!placing}
                onCamera={setImageCamera}
                showControls={false}
              />
              {/* Beside the viewport, not inside it: object taps and handles never reach its pan gestures. */}
              <div className="pointer-events-none absolute inset-0 z-10">{children}</div>
            </div>
          ) : (
            <PlanMapLayer
              showBackground={background}
              backgroundHidden={listShown}
              center={center}
              zoom={zoom}
              bearing={bearing}
              pinTilt
              veilOpacity={veil.explicit}
              scaleControl
              config={mapsConfig}
              onMapChange={setMap}
              noticeClassName={
                placing
                  ? // Below the quick-mark bar (top 4.5rem) and its instruction line (top 8.5rem, up to two lines).
                    "left-3 right-16 top-[13.5rem] md:top-[12rem] md:right-auto md:max-w-md"
                  : "left-3 right-16 top-[10.5rem] md:top-[8rem] md:right-auto md:max-w-md"
              }
            >
              {children}
            </PlanMapLayer>
          )}

          {listShown && (
            <section
              aria-label={t("listTitle")}
              data-testid="plan-list"
              className={cn(
                "absolute inset-0 z-[25] overflow-y-auto overscroll-contain bg-background px-4 pb-6",
                // Chips end at 168px; without them the view switch row ends at 128px.
                hasChips ? "pt-[11rem] md:pt-32" : "pt-32",
              )}
            >
              {list ?? (
                <p className="text-center text-balance text-muted-foreground">{t("listEmpty")}</p>
              )}
            </section>
          )}

          <div className="pointer-events-none absolute inset-0 z-30">
            {/* Mobile: switch + layers share a row, chips wrap onto their own row below.
                md+: all three sit on one row (R6.8, v2-plan-Desktop); chips scroll sideways. */}
            {!placing && (
              <div className="absolute inset-x-3 top-[4.5rem] flex flex-wrap items-start gap-x-2 md:flex-nowrap">
                <PlanViewToggle view={view} onChange={setView} />
                {kindCounts && (
                  <PlanFilters
                    counts={kindCounts}
                    hidden={hiddenKinds ?? []}
                    onToggle={(kind) =>
                      updatePrefs({ hiddenKinds: toggleHidden(hiddenKinds ?? [], kind) })
                    }
                    className="order-last w-full md:order-none md:w-auto md:min-w-0 md:flex-1"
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
                    image={!!image}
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
                map={image ? imageCamera : background ? map : null}
                showLocate={!image}
                className="absolute top-[10.5rem] right-3 md:top-[8rem]"
              >
                {image && (
                  <button
                    type="button"
                    className={mapControlButtonClass}
                    aria-label={t("imageFit")}
                    disabled={!imageCamera}
                    onClick={() => imageCamera?.fit()}
                  >
                    <Maximize className="size-5" aria-hidden />
                  </button>
                )}
              </PlanMapControls>
            )}
          </div>
        </div>
      </PlanModeContext.Provider>
    </PlanLayerContext.Provider>
  );
}
