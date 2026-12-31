"use client";

import { useEffect, useState } from "react";
import type { SuggestionFacts } from "@/lib/assistant/suggestions";

/** Loaded once, on first need, so a new chat or garden switch does not wait for it again. */
let loadAction: Promise<typeof import("@/actions/assistant-suggestions")> | null = null;
const loadSuggestionAction = () => (loadAction ??= import("@/actions/assistant-suggestions"));

export type SuggestionFactsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; facts: SuggestionFacts }
  | { status: "error" };

/**
 * Loads the facts for the suggested questions from our own server action (AI-11). Runs while
 * `active` (a new chat is on screen) and again when the garden changes or a new chat starts, so
 * the suggestions never describe another garden or yesterday's tasks. Nothing is sent to the
 * provider from here. The result is keyed by garden so a slow answer for the old garden is dropped.
 */
export function useSuggestionFacts(gardenId: string | null, active: boolean): SuggestionFactsState {
  const [result, setResult] = useState<{
    key: string;
    state: Exclude<SuggestionFactsState, { status: "idle" | "loading" }>;
  } | null>(null);

  useEffect(() => {
    if (!active || !gardenId) return;
    let cancelled = false;
    (async () => {
      try {
        const { getAssistantSuggestionFacts } = await loadSuggestionAction();
        const res = await getAssistantSuggestionFacts(gardenId);
        if (!cancelled)
          setResult({
            key: gardenId,
            state: res.ok ? { status: "ready", facts: res.data } : { status: "error" },
          });
      } catch {
        if (!cancelled) setResult({ key: gardenId, state: { status: "error" } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gardenId, active]);

  if (!active || !gardenId) return { status: "idle" };
  // A result for another garden (or from before a new chat) is not an answer yet.
  return result && result.key === gardenId ? result.state : { status: "loading" };
}
