"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ASSISTANT_DESKTOP_QUERY, sheetBox, type WindowBox } from "@/lib/assistant-window";

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(ASSISTANT_DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** True from 768px up. The window mounts client-side only, so there is no hydration mismatch. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(ASSISTANT_DESKTOP_QUERY).matches,
    () => false,
  );
}

/**
 * Tracks the visual viewport (keyboard-aware) while `enabled`. Null until the
 * first reading or where `visualViewport` is missing; the sheet then falls back
 * to its CSS `dvh` size.
 */
export function useSheetBox(enabled: boolean): WindowBox | null {
  const [box, setBox] = useState<WindowBox | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!enabled || !vv) return;
    const update = () => setBox(sheetBox(vv));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setBox(null);
    };
  }, [enabled]);
  return enabled ? box : null;
}
