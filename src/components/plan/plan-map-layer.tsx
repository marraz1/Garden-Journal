"use client";

import { Component, lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from "react";
import { readMapsConfigFromEnv, type MapsConfig } from "@/lib/maps/config";
import { resolveLayerStatus, type MapStatusState } from "@/lib/maps/status";
import { MapStatusContext } from "./map-status-context";
import { NoMapNotice } from "./no-map-notice";

// The only reference to Maps code. Not imported unless a map is rendered.
const MapScene = lazy(() => import("./map-scene"));

class SceneBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface PlanMapLayerProps {
  /** False = no Maps code is imported or loaded at all (list view, background off). */
  showBackground: boolean;
  center: google.maps.LatLngLiteral;
  zoom: number;
  bearing?: number;
  /** Pin tilt to 0 (heading still rotates); needed by flat overlays. */
  pinTilt?: boolean;
  /** Veil strength 0..100; defaults to 55 (35 in dark mode). */
  veilOpacity?: number;
  /**
   * Hides the map visually (e.g. list tab) while keeping it mounted, so
   * coming back does not create - and bill - a new map load.
   */
  backgroundHidden?: boolean;
  /** Space kept free at the bottom (px), e.g. bottom nav height, so the attribution strip is not covered. */
  insetBottom?: number;
  /** Google's scale bar (R2.4). */
  scaleControl?: boolean;
  /** Receives the live map instance (null when it goes away) so callers can drive it from their own controls. */
  onMapChange?: (map: google.maps.Map | null) => void;
  /** Position/offsets of the no-map notice inside the layer. */
  noticeClassName?: string;
  /** Override for tests/stories; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  config?: MapsConfig | null;
  /** Objects layer. Rendered above the veil whatever the map status; interactive children need pointer-events-auto. */
  children?: ReactNode;
}

/**
 * Composes provider + satellite background + veil + objects slot.
 * Layering (bottom to top): map (z-0) < veil (z-1, masked off the attribution
 * strip) < children (z-10, pointer-events-none container).
 */
export function PlanMapLayer({
  showBackground,
  center,
  zoom,
  bearing,
  pinTilt,
  veilOpacity,
  backgroundHidden = false,
  insetBottom = 0,
  scaleControl,
  onMapChange,
  noticeClassName = "left-3 right-3 top-3",
  config: configProp,
  children,
}: PlanMapLayerProps) {
  const envConfig = useMemo(() => readMapsConfigFromEnv(), []);
  const config = configProp === undefined ? envConfig : configProp;
  const [scene, setScene] = useState<MapStatusState | null>(null);
  const onStatusChange = useCallback((s: MapStatusState) => setScene(s), []);
  const onSceneCrash = useCallback(
    () => setScene({ status: "unavailable", reason: "load-failed" }),
    [],
  );

  const layer = resolveLayerStatus({ showBackground, hasKey: config !== null, scene });
  const renderMap = showBackground && config !== null;

  return (
    <MapStatusContext.Provider value={layer}>
      <div className="relative size-full overflow-hidden">
        {renderMap && (
          <div
            className={backgroundHidden ? "invisible absolute inset-0" : "absolute inset-0"}
            style={{ bottom: insetBottom }}
          >
            <SceneBoundary onError={onSceneCrash}>
              <Suspense fallback={null}>
                <MapScene
                  config={config}
                  center={center}
                  zoom={zoom}
                  bearing={bearing}
                  pinTilt={pinTilt}
                  veilOpacity={veilOpacity}
                  scaleControl={scaleControl}
                  onMapChange={onMapChange}
                  onStatusChange={onStatusChange}
                />
              </Suspense>
            </SceneBoundary>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 z-10" style={{ bottom: insetBottom }}>
          {children}
        </div>
        {layer.showNotice && !backgroundHidden && (
          <div className={`pointer-events-none absolute z-20 ${noticeClassName}`}>
            <NoMapNotice />
          </div>
        )}
      </div>
    </MapStatusContext.Provider>
  );
}
