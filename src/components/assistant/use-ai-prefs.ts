"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  DEFAULT_PREFS,
  parsePrefs,
  readPrefsRaw,
  subscribeSetup,
  type AiPrefs,
} from "@/lib/assistant/ai-storage";

/** The assistant preferences (default: ask before every change). */
export function useAiPrefs(): AiPrefs {
  const raw = useSyncExternalStore(
    subscribeSetup,
    () => readPrefsRaw(),
    () => null,
  );
  return useMemo(() => (raw === null ? DEFAULT_PREFS : parsePrefs(raw)), [raw]);
}
