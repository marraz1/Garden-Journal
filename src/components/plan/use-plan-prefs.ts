"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { mergePlanPrefs, parsePlanPrefs, planPrefsKey, type PlanPrefs } from "@/lib/plan/prefs";

const LOCAL_EVENT = "gj:plan-prefs";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(LOCAL_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(LOCAL_EVENT, onChange);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode, policy): fall back to defaults
  }
}

/**
 * Plan preferences for one garden, backed by localStorage. The server snapshot
 * is "nothing stored", so first paint matches the server and the stored values
 * apply right after hydration.
 */
export function usePlanPrefs(gardenId: string) {
  const key = planPrefsKey(gardenId);
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const prefs = useMemo(() => parsePlanPrefs(raw), [raw]);

  const update = useCallback(
    (patch: PlanPrefs) => {
      try {
        window.localStorage.setItem(key, mergePlanPrefs(read(key), patch));
      } catch {
        // Not persisted; the in-memory state below still updates for this visit.
      }
      window.dispatchEvent(new Event(LOCAL_EVENT));
    },
    [key],
  );

  return [prefs, update] as const;
}
