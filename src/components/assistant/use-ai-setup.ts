"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseSetup, readSetupRaw, subscribeSetup, type AiSetup } from "@/lib/assistant/ai-storage";

/**
 * The saved provider setup, or null (then the window shows the setup screen). Reads
 * localStorage, so it is null on the server and for the first client render.
 */
export function useAiSetup(): AiSetup | null {
  const raw = useSyncExternalStore(
    subscribeSetup,
    () => readSetupRaw(),
    () => null,
  );
  return useMemo(() => parseSetup(raw), [raw]);
}
