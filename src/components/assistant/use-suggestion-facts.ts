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

  // A new chat starts from a skeleton, never from the previous chat's answer (adjusted during render).
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) {
      setResult(null);
    }
  }

  const hasResult = result !== null && result.key === gardenId;
  const wanted = active || !hasResult;
  useEffect(() => {
    // Needed for the chips (`active`), and for the garden's name in the greeting when this
    // window was reopened mid-conversation and nothing is loaded yet.
    if (!gardenId || !wanted) return;
    let cancelled = false;
    (async () => {
      try {
        const { getAssistantSuggestionFacts } = await loadSuggestionAction();
        const res = await getAssistantSuggestionFacts(gardenId);
        if (cancelled) return;
        setResult({
          key: gardenId,
          state: res.ok ? { status: "ready", facts: res.data } : { status: "error" },
        });
      } catch {
        if (!cancelled) {
          setResult({ key: gardenId, state: { status: "error" } });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gardenId, wanted]);

  if (!gardenId) return { status: "idle" };
  // The last answer for this garden stays after the first message, so the greeting keeps the name.
  if (hasResult) return result.state;
  return active ? { status: "loading" } : { status: "idle" };
}
