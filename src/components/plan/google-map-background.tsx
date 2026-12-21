"use client";

import { Map } from "@vis.gl/react-google-maps";

export interface GoogleMapBackgroundProps {
  /** Initial view. Later changes do not move or re-create the map (uncontrolled on purpose). */
  center: google.maps.LatLngLiteral;
  zoom: number;
  /** Compass bearing in degrees, 0 = north up. */
  bearing?: number;
  mapId?: string;
}

/**
 * Satellite imagery only. Must render inside <MapProvider>.
 *
 * Google's logo and copyright are drawn by Maps inside this element and are
 * deliberately left alone (R1.8) - see src/lib/maps/layout.ts for the contract
 * that overlays have to respect. The default UI is off because the plan has
 * its own controls; that switch does not affect logo/attribution.
 *
 * The fixed `id` keeps one map instance per provider across parent re-renders.
 */
export function GoogleMapBackground({
  center,
  zoom,
  bearing = 0,
  mapId,
}: GoogleMapBackgroundProps) {
  return (
    <Map
      id="plan-background"
      mapId={mapId}
      mapTypeId="satellite"
      defaultCenter={center}
      defaultZoom={zoom}
      defaultHeading={bearing}
      gestureHandling="greedy"
      disableDefaultUI
      clickableIcons={false}
      style={{ width: "100%", height: "100%" }}
    />
  );
}
