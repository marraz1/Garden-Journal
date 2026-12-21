"use client";

import { useMap } from "@vis.gl/react-google-maps";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import type { MapsConfig } from "@/lib/maps/config";
import type { MapStatusState } from "@/lib/maps/status";
import type { WizardView } from "@/lib/garden-wizard/locate";
import { GoogleMapBackground } from "@/components/plan/google-map-background";
import { MapProvider } from "@/components/plan/map-provider";

export const LOCATE_MAP_ID = "plan-background";

export interface CameraTarget {
  view: WizardView;
  /** Bumped per request so the same target can be applied twice (map was panned away meanwhile). */
  seq: number;
}

/** The only entry point to Maps code for the wizard; LocateStep imports it lazily. */
export default function LocateScene({
  config,
  initialView,
  target,
  onStatusChange,
  onViewChange,
  onUserMove,
  controlsHidden,
}: {
  config: MapsConfig;
  initialView: WizardView;
  target: CameraTarget | null;
  onStatusChange: (state: MapStatusState) => void;
  onViewChange: (view: WizardView) => void;
  /** The user dragged the map or used the zoom buttons (not a programmatic move). */
  onUserMove: () => void;
  /** Hide the zoom buttons while search results or messages are shown. */
  controlsHidden: boolean;
}) {
  return (
    <MapProvider apiKey={config.apiKey} onStatusChange={onStatusChange}>
      <div className="absolute inset-0">
        <GoogleMapBackground
          center={initialView.center}
          zoom={initialView.zoom}
          mapId={config.mapId}
        />
      </div>
      <CameraBridge target={target} onViewChange={onViewChange} onUserMove={onUserMove} />
      {!controlsHidden && <ZoomControls onUserMove={onUserMove} />}
    </MapProvider>
  );
}

function CameraBridge({
  target,
  onViewChange,
  onUserMove,
}: {
  target: CameraTarget | null;
  onViewChange: (view: WizardView) => void;
  onUserMove: () => void;
}) {
  const map = useMap(LOCATE_MAP_ID);

  useEffect(() => {
    if (!map || !target) return;
    map.moveCamera({ center: target.view.center, zoom: target.view.zoom });
  }, [map, target]);

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("idle", () => {
      const c = map.getCenter();
      const zoom = map.getZoom();
      if (c && zoom !== undefined) onViewChange({ center: { lat: c.lat(), lng: c.lng() }, zoom });
    });
    return () => listener.remove();
  }, [map, onViewChange]);

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("dragstart", onUserMove);
    return () => listener.remove();
  }, [map, onUserMove]);

  return null;
}

function ZoomControls({ onUserMove }: { onUserMove: () => void }) {
  const map = useMap(LOCATE_MAP_ID);
  const t = useTranslations("gardenWizard");
  const btn =
    "pointer-events-auto flex size-11 items-center justify-center rounded-2xl border border-border/70 glass";
  return (
    <div className="absolute top-40 right-3 z-10 flex flex-col gap-2">
      <button
        type="button"
        className={btn}
        aria-label={t("zoomIn")}
        onClick={() => {
          onUserMove();
          map?.setZoom((map.getZoom() ?? 0) + 1);
        }}
      >
        <PlusIcon className="size-5" aria-hidden />
      </button>
      <button
        type="button"
        className={btn}
        aria-label={t("zoomOut")}
        onClick={() => {
          onUserMove();
          map?.setZoom((map.getZoom() ?? 0) - 1);
        }}
      >
        <MinusIcon className="size-5" aria-hidden />
      </button>
    </div>
  );
}
