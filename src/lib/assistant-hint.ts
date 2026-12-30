/**
 * "Seen" flag for the first-time hint next to the assistant button (AI-23, R1.8).
 * Its own localStorage namespace: never shares a key with the assistant's API
 * key or the demo.
 */
export const ASSISTANT_HINT_KEY = "gj-ai-hint-v1";

/** Marks the plan's first-run hint (R2.9) so the two are never on screen together. */
export const PLAN_FIRST_RUN_HINT_ATTR = "data-plan-first-run-hint";

/**
 * True once the hint was dismissed or the window was opened. If storage is
 * unreadable (private mode, blocked) we answer "seen": a hint that returns on
 * every page load is worse than no hint.
 */
export function isAssistantHintSeen(storage: Pick<Storage, "getItem"> | null): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(ASSISTANT_HINT_KEY) !== null;
  } catch {
    return true;
  }
}

export function markAssistantHintSeen(storage: Pick<Storage, "setItem"> | null): void {
  if (!storage) return;
  try {
    storage.setItem(ASSISTANT_HINT_KEY, "1");
  } catch {
    // Quota or blocked storage: the hint may reappear next visit, which is harmless.
  }
}

/** Whether the hint may be drawn right now. Pure so the rules are unit-testable. */
export function isAssistantHintVisible(input: {
  buttonVisible: boolean;
  seen: boolean;
  windowOpen: boolean;
  planHintShown: boolean;
}): boolean {
  return input.buttonVisible && !input.seen && !input.windowOpen && !input.planHintShown;
}
