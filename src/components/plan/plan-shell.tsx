"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import type { MapsConfig } from "@/lib/maps/config";
import { resolveVeil } from "@/lib/plan/veil";
import { PlanBackgroundMenu } from "./plan-background-menu";
import { PlanLayerContext } from "./plan-layer-context";
import { PlanMapControls } from "./plan-map-controls";
import { PlanMapLayer } from "./plan-map-layer";
import { PlanViewToggle, type PlanView } from "./plan-view-toggle";
import { usePageScrollLock } from "./use-page-scroll-lock";
import { usePlanPrefs } from "./use-plan-prefs";

export interface PlanShellProps {
  gardenId: string;
  center: google.maps.LatLngLiteral;
  zoom: number;
  bearing?: number;
  /** The garden's stored `map_veil` (percent); null/55 = use the theme default. */
  gardenVeil?: number | null;
  /** Floating filter chips (R3.1), rendered under the view switch. */
  filters?: ReactNode;
  /** Replaces the default placeholder of the list view (R2.5). */
  list?: ReactNode;
  /** Objects drawn over the map. Interactive children need `pointer-events-auto`. */
  children?: ReactNode;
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
  filters,
  list,
  children,
  mapsConfig,
}: PlanShellProps) {
  const t = useTranslations("planShell");
  usePageScrollLock();

  const [view, setView] = useState<PlanView>("map");
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [prefs, updatePrefs] = usePlanPrefs(gardenId);
  const { resolvedTheme } = useTheme();

  const background = prefs.background ?? true;
  const veil = resolveVeil({
    stored: prefs.veil,
    garden: gardenVeil,
    dark: resolvedTheme === "dark",
  });
  const listShown = view === "list";
  const showNames = prefs.showNames ?? false;
  const layerState = useMemo(() => ({ map, showNames }), [map, showNames]);

  return (
    <div
      data-testid="plan-shell"
      className="fixed inset-x-0 top-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 overscroll-none bg-muted md:bottom-0 md:left-60"
    >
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
        noticeClassName="left-3 right-16 top-[10.5rem]"
      >
        <PlanLayerContext.Provider value={layerState}>{children}</PlanLayerContext.Provider>
      </PlanMapLayer>

      {listShown && (
        <section
          aria-label={t("listTitle")}
          data-testid="plan-list"
          className="absolute inset-0 z-[25] overflow-y-auto overscroll-contain bg-background px-4 pt-32 pb-6"
        >
          {list ?? (
            <p className="text-center text-balance text-muted-foreground">{t("listEmpty")}</p>
          )}
        </section>
      )}

      <div className="pointer-events-none absolute inset-0 z-30">
        <div className="absolute inset-x-3 top-[4.5rem] flex items-start justify-between gap-2">
          <PlanViewToggle view={view} onChange={setView} />
          <PlanBackgroundMenu
            background={background}
            onBackgroundChange={(on) => updatePrefs({ background: on })}
            veil={veil.value}
            onVeilChange={(value) => updatePrefs({ veil: value })}
            showNames={showNames}
            onShowNamesChange={(on) => updatePrefs({ showNames: on })}
          />
        </div>
        {filters && (
          <div className="absolute inset-x-3 top-[7.5rem] flex gap-2 overflow-x-auto">
            {filters}
          </div>
        )}
        {!listShown && (
          <PlanMapControls
            map={background ? map : null}
            className="absolute top-[10.5rem] right-3"
          />
        )}
      </div>
    </div>
  );
}
