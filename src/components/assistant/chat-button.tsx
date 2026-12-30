"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MessageCircleMore } from "lucide-react";
import { hasOpenDialog, isAssistantButtonVisible } from "@/lib/assistant-button";
import { useAssistant } from "./assistant-provider";

/** Re-checks for an open dialog whenever the DOM changes (portals mount at body level). */
function useDialogOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setOpen(hasOpenDialog(document));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    // Radix mounts dialogs in a portal and flips data-state; no shared state exists to subscribe to.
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
  return open;
}

/**
 * Floating "ask the garden assistant" button (R1.1, R1.2). Fixed above the
 * bottom bar on phones (the bar publishes `--bottom-nav-h`) and in the corner
 * from 768px. Only the toggle lives here; the window itself is AI-03.
 */
export function ChatButton({ hasActiveGarden }: { hasActiveGarden: boolean }) {
  const t = useTranslations("assistant");
  const { setOpen, planEditing } = useAssistant();
  const dialogOpen = useDialogOpen();

  if (!isAssistantButtonVisible({ hasActiveGarden, dialogOpen, planEditing })) return null;

  return (
    <button
      type="button"
      data-testid="assistant-button"
      aria-label={t("open")}
      onClick={() => setOpen(true)}
      className="fixed right-4 bottom-[calc(var(--bottom-nav-h,4.75rem)+1rem)] z-40 flex size-14 items-center justify-center rounded-full bg-foreground text-background shadow-lg shadow-black/25 transition-transform focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 md:right-6 md:bottom-6"
    >
      <MessageCircleMore className="size-6" aria-hidden />
    </button>
  );
}
