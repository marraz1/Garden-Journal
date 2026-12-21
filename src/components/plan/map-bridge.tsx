"use client";

import { useEffect } from "react";
import { useMap } from "@vis.gl/react-google-maps";

/**
 * Hands the live map instance to code outside the (lazily loaded) scene, e.g.
 * the plan's zoom buttons. Renders nothing. Must be inside <MapProvider>.
 */
export function MapBridge({ onMapChange }: { onMapChange: (map: google.maps.Map | null) => void }) {
  const map = useMap("plan-background");
  useEffect(() => {
    onMapChange(map);
    return () => onMapChange(null);
  }, [map, onMapChange]);
  return null;
}
