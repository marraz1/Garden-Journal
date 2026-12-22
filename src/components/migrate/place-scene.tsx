"use client";

import { useState } from "react";
import { CameraSync, ZoomControls } from "@/components/garden-wizard/boundary-scene";
import { GoogleMapBackground } from "@/components/plan/google-map-background";
import { MapProvider } from "@/components/plan/map-provider";
import type { WizardView } from "@/lib/garden-wizard/locate";
import type { GeoOrigin, LngLat } from "@/lib/geo";
import type { MapsConfig } from "@/lib/maps/config";
import type { MapStatusState } from "@/lib/maps/status";
import type { GridBed, GridDims, Placement } from "@/lib/v1-migration";
import { PlacementOverlay } from "./placement-overlay";

/**
 * The only entry point to Maps code for the placement step; `PlaceStep`
 * imports it lazily. Reuses the wizard's pinned north-up map (`CameraSync`
 * keeps the flat projection the overlay assumes valid).
 */
export default function PlaceScene({
  config,
  initialView,
  origin,
  ring,
  grid,
  beds,
  placement,
  onPlacementChange,
  onStatusChange,
}: {
  config: MapsConfig;
  initialView: WizardView;
  origin: GeoOrigin;
  ring: readonly LngLat[];
  grid: GridDims;
  beds: readonly GridBed[];
  placement: Placement;
  onPlacementChange: (next: Placement) => void;
  onStatusChange: (state: MapStatusState) => void;
}) {
  const [camera, setCamera] = useState<WizardView>(initialView);

  return (
    <MapProvider apiKey={config.apiKey} onStatusChange={onStatusChange}>
      <div className="absolute inset-0">
        <GoogleMapBackground
          center={initialView.center}
          zoom={initialView.zoom}
          mapId={config.mapId}
          fixedOrientation
        />
      </div>
      <CameraSync onCamera={setCamera} />
      <PlacementOverlay
        camera={camera}
        origin={origin}
        ring={ring}
        grid={grid}
        beds={beds}
        placement={placement}
        onChange={onPlacementChange}
      />
      <ZoomControls />
    </MapProvider>
  );
}
