"use client";

import type { MapsConfig } from "@/lib/maps/config";
import type { MapStatusState } from "@/lib/maps/status";
import { GoogleMapBackground, type GoogleMapBackgroundProps } from "./google-map-background";
import { MapBridge } from "./map-bridge";
import { MapProvider } from "./map-provider";
import { MapVeil } from "./map-veil";

export interface MapSceneProps extends Pick<
  GoogleMapBackgroundProps,
  "center" | "zoom" | "bearing" | "pinTilt"
> {
  config: MapsConfig;
  veilOpacity?: number;
  scaleControl?: boolean;
  /** Receives the live map (null on unmount) for the plan's own controls. */
  onMapChange?: (map: google.maps.Map | null) => void;
  onStatusChange: (state: MapStatusState) => void;
}

/** The only entry point to Maps code; PlanMapLayer imports it lazily. */
export default function MapScene({
  config,
  center,
  zoom,
  bearing,
  pinTilt,
  veilOpacity,
  scaleControl,
  onMapChange,
  onStatusChange,
}: MapSceneProps) {
  return (
    <MapProvider apiKey={config.apiKey} onStatusChange={onStatusChange}>
      <div className="absolute inset-0 z-0">
        <GoogleMapBackground
          center={center}
          zoom={zoom}
          bearing={bearing}
          pinTilt={pinTilt}
          mapId={config.mapId}
          scaleControl={scaleControl}
        />
      </div>
      <MapVeil opacity={veilOpacity} />
      {onMapChange && <MapBridge onMapChange={onMapChange} />}
    </MapProvider>
  );
}
