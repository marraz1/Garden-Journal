"use client";

import { createContext, useContext } from "react";

/**
 * What the shell shares with layers composed into its children slot (which is
 * built on the server and cannot receive these as props).
 */
export interface PlanLayerState {
  /** Live Google map, or null while it loads / when the background is off. */
  map: google.maps.Map | null;
  /** The "show names" setting (R2.3). */
  showNames: boolean;
}

export const PlanLayerContext = createContext<PlanLayerState>({ map: null, showNames: false });

export function usePlanLayer(): PlanLayerState {
  return useContext(PlanLayerContext);
}
