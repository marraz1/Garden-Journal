"use client";

import { createContext, useContext } from "react";
import type { LayerStatus } from "@/lib/maps/status";

export const MapStatusContext = createContext<LayerStatus | null>(null);

/** Status of the plan background: 'loading' | 'ready' | 'unavailable'. Must be used inside <PlanMapLayer>. */
export function useMapStatus(): LayerStatus {
  const value = useContext(MapStatusContext);
  if (!value) throw new Error("useMapStatus must be used inside <PlanMapLayer>");
  return value;
}
