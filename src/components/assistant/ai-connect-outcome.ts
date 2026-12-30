import { useSyncExternalStore } from "react";
import type { FinishResult } from "@/lib/assistant/ai-connect";

/**
 * The result of a provider sign-in that returned to the app, kept in memory until the
 * setup screen shows it. Success needs no message (the saved key switches the window to
 * the chat); a cancel or failure is shown on the setup screen. Holds no key.
 */
type Outcome = Exclude<FinishResult, { status: "connected" }> | null;

let current: Outcome = null;
const listeners = new Set<() => void>();

export function setConnectOutcome(result: FinishResult | null) {
  current = result && result.status !== "connected" ? result : null;
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useConnectOutcome(): Outcome {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
