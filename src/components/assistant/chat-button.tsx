"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MessageCircleMore } from "lucide-react";
import { hasOpenDialog, isAssistantButtonVisible } from "@/lib/assistant-button";
import { AssistantNotice } from "./assistant-notice";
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
 * from 768px. It toggles the window (AI-03). On a phone the open window is a modal sheet
 * that covers it (the button stays mounted so focus can return to it); on the web
 * the window floats above it and the button stays usable.
 */
export function ChatButton({ hasActiveGarden }: { hasActiveGarden: boolean }) {
  const t = useTranslations("assistant");
  const { open, setOpen, buttonRef, planEditing, unseen } = useAssistant();
  const dialogOpen = useDialogOpen();
  const visible = isAssistantButtonVisible({ hasActiveGarden, dialogOpen, planEditing });
  // AI-21: no badge while the window is open (opening clears it).
  const badge = open ? 0 : unseen;

  return (
    <>
      {visible && (
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          data-testid="assistant-button"
          aria-label={badge > 0 ? t("openWithNews") : t("open")}
          aria-haspopup="dialog"
          onClick={() => setOpen(!open)}
          className="fixed right-4 bottom-[calc(var(--bottom-nav-h,4.75rem)+1rem)] z-40 flex size-14 items-center justify-center rounded-full bg-foreground text-background shadow-lg shadow-black/25 transition-transform focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 md:right-[calc(1.5rem+var(--assistant-dock,0px))] md:bottom-6"
        >
          <MessageCircleMore className="size-6" aria-hidden />
          {badge > 0 && (
            <span
              aria-hidden
              data-testid="assistant-badge"
              className="absolute -top-0.5 -right-0.5 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-background bg-destructive px-1 text-base leading-none font-semibold text-white dark:text-background"
            >
              {badge > 9 ? "9+" : badge}
            </span>
          )}
        </button>
      )}
      <AssistantNotice visible={visible} />
    </>
  );
}
