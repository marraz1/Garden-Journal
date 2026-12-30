"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { hasOpenDialog, isAssistantButtonVisible } from "@/lib/assistant-button";
import {
  ASSISTANT_HINT_KEY,
  PLAN_FIRST_RUN_HINT_ATTR,
  isAssistantHintSeen,
  isAssistantHintVisible,
  markAssistantHintSeen,
} from "@/lib/assistant-hint";
import { useAssistant } from "./assistant-provider";

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === ASSISTANT_HINT_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
function markSeen() {
  markAssistantHintSeen(storage());
  listeners.forEach((cb) => cb());
}

/** Portals and the plan hint mount at arbitrary places; watch the DOM like the button does. */
function useDomBlockers(): { dialogOpen: boolean; planHintShown: boolean } {
  const [state, setState] = useState({ dialogOpen: false, planHintShown: false });
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const next = {
        dialogOpen: hasOpenDialog(document),
        planHintShown: document.querySelector(`[${PLAN_FIRST_RUN_HINT_ATTR}]`) !== null,
      };
      setState((prev) =>
        prev.dialogOpen === next.dialogOpen && prev.planHintShown === next.planHintShown
          ? prev
          : next,
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "role"],
    });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return state;
}

/**
 * One-time hint above the chat button (R1.8, `ai-app-Closed`). Never takes
 * focus and is not a dialog; a polite live region is always mounted so the text
 * is announced when inserted. Sits above the button, so it cannot reach the
 * bottom bar or its "+" at 360px. Opening the window counts as having seen it.
 */
export function AssistantHint({ hasActiveGarden }: { hasActiveGarden: boolean }) {
  const t = useTranslations("assistant");
  const { open, planEditing } = useAssistant();
  const { dialogOpen, planHintShown } = useDomBlockers();
  // Server snapshot is "seen" so returning users never get a flash in the HTML.
  const seen = useSyncExternalStore(
    subscribe,
    () => isAssistantHintSeen(storage()),
    () => true,
  );

  const buttonVisible = isAssistantButtonVisible({ hasActiveGarden, dialogOpen, planEditing });
  const visible = isAssistantHintVisible({
    buttonVisible,
    seen,
    windowOpen: open,
    planHintShown,
  });

  useEffect(() => {
    if (open) markSeen();
  }, [open]);

  return (
    <div role="status" aria-live="polite">
      {visible && (
        <div
          data-testid="assistant-hint"
          className="fixed right-4 bottom-[calc(var(--bottom-nav-h,4.75rem)+1rem+3.5rem+0.75rem)] z-40 flex w-[min(16rem,calc(100vw-2rem))] items-start gap-1 rounded-2xl bg-foreground py-2 pr-1 pl-4 text-background shadow-lg motion-safe:animate-in motion-safe:fade-in md:right-[calc(1.5rem+var(--assistant-dock,0px))] md:bottom-[calc(1.5rem+3.5rem+0.75rem)]"
        >
          <p className="flex-1 pt-1.5 text-base">{t("hint")}</p>
          <button
            type="button"
            aria-label={t("hintDismiss")}
            onClick={markSeen}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl outline-none hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background"
          >
            <X className="size-5" aria-hidden />
          </button>
          <span
            aria-hidden
            className="absolute right-6 -bottom-1.5 size-3 rotate-45 bg-foreground"
          />
        </div>
      )}
    </div>
  );
}
