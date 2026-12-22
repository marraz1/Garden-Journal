"use client";

import { createContext, useContext } from "react";
import type { ObjectKind } from "@/db/schema";

/**
 * What the plan is currently being used for, beyond browsing. One slot, owned
 * by `PlanShell`, so the shell can retire its own chrome (view switch, filters)
 * and the object layer can take taps for placing.
 *
 * `mark` is quick mark (V2-18: tap = point). V2-19 (draw area / line) adds its
 * own variant here, e.g. `{ type: "draw"; kind: ObjectKind }`.
 */
export type PlanMode = { type: "mark"; kind: ObjectKind } | null;

export interface PlanModeState {
  mode: PlanMode;
  setMode: (mode: PlanMode) => void;
}

export const PlanModeContext = createContext<PlanModeState>({
  mode: null,
  setMode: () => {},
});

export function usePlanMode(): PlanModeState {
  return useContext(PlanModeContext);
}
