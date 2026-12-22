"use client";

import { useMemo, useState } from "react";
import { googlePlanCamera } from "@/lib/maps/google-camera";
import type { PlanCamera } from "@/lib/plan/plan-camera";

/**
 * Bridges PlanMapLayer's Google `onMapChange` to the PlanCamera the plan layers
 * consume. Keeps `google.maps` types out of the shell and picker.
 */
export function useGoogleCamera(): [PlanCamera | null, (map: google.maps.Map | null) => void] {
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const camera = useMemo(() => (map ? googlePlanCamera(map) : null), [map]);
  return [camera, setMap];
}
