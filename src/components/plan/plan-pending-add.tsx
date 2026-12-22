"use client";

import { useEffect } from "react";
import { usePendingAdd } from "@/hooks/use-pending-add";
import { isDrawKind } from "@/lib/plan/draw";
import { isQuickMarkKind } from "@/lib/plan/quick-mark";
import { usePlanMode } from "./plan-mode-context";

/**
 * Consumer of the Add sheet's `/plan?add=<kind>` hand-off (V2-17 -> V2-18).
 * Renders nothing. Point kinds start quick mark and the param is cleared so a
 * reload does not re-arm it; viewers cannot edit, so the intent is simply
 * dropped. Area and line kinds start drawing (V2-19) and clear the param the same way.
 */
export function PlanPendingAdd({ canEdit }: { canEdit: boolean }) {
  const { pending, clear } = usePendingAdd();
  const { setMode } = usePlanMode();
  const kind = pending?.kind ?? null;

  useEffect(() => {
    if (!kind) return;
    if (!canEdit) {
      clear();
      return;
    }
    if (isQuickMarkKind(kind)) {
      setMode({ type: "mark", kind });
      clear();
    } else if (isDrawKind(kind)) {
      setMode({ type: "draw", kind });
      clear();
    }
    // `clear` is a fresh closure every render; the kind is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, canEdit]);

  return null;
}
