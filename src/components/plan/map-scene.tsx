"use client";

import type { MapsConfig } from "@/lib/maps/config";
import type { MapStatusState } from "@/lib/maps/status";
import { GoogleMapBackground, type GoogleMapBackgroundProps } from "./google-map-background";
import { MapProvider } from "./map-provider";
import { MapVeil } from "./map-veil";

export interface MapSceneProps extends Pick<
  GoogleMapBackgroundProps,
  "center" | "zoom" | "bearing"
> {
  config: MapsConfig;
  veilOpacity?: number;
  onStatusChange: (state: MapStatusState) => void;
}

/** The only entry point to Maps code; PlanMapLayer imports it lazily. */
export default function MapScene({
  config,
  center,
  zoom,
  bearing,
  veilOpacity,
  onStatusChange,
}: MapSceneProps) {
  return (
    <MapProvider apiKey={config.apiKey} onStatusChange={onStatusChange}>
      <div className="absolute inset-0 z-0">
        <GoogleMapBackground center={center} zoom={zoom} bearing={bearing} mapId={config.mapId} />
      </div>
      <MapVeil opacity={veilOpacity} />
    </MapProvider>
  );
}
