"use client";

import { ChevronRight, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAssistant } from "./assistant-provider";

/**
 * The short notice beside the chat button when the assistant finished, or needs a confirmation,
 * while the window was closed (AI-21, R1.6/R1.7, `ai-web-Closed`). Pressing it opens the
 * conversation.
 *
 * Screen readers: a polite live region is always mounted and the line is only inserted into it,
 * which is what makes it announced. Nothing here takes focus. The card holds the same words as
 * real controls, so a keyboard user can still reach it; it sits outside the region so the words
 * are read once, not twice.
 *
 * The same region also says so when closing the window declined a confirmation card (a link
 * followed on the phone sheet, Esc, the close button): nothing was saved, and the window that
 * held the card is gone.
 */
export function AssistantNotice({ visible }: { visible: boolean }) {
  const t = useTranslations("assistant");
  const { open, setOpen, notice, dismissNotice, returnFocus, declinedOnClose } = useAssistant();
  // A card declined by closing the window is not news (no badge) but it is told, in words and visibly.
  const kind = notice ?? (declinedOnClose ? "declined" : null);
  const shown = visible && !open && kind !== null;

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="assistant-notice-region"
      >
        {!open && kind !== null && (visible || kind === "declined")
          ? `${t(`notice.${kind}.title`)}. ${t(`notice.${kind}.hint`)}`
          : null}
      </div>
      {shown && (
        <div
          data-testid={kind === "declined" ? "assistant-declined" : "assistant-notice"}
          data-kind={kind}
          className="fixed right-[4.75rem] bottom-[calc(var(--bottom-nav-h,4.75rem)+1rem)] z-40 flex min-h-14 w-[min(20rem,calc(100vw-6rem))] items-center rounded-[18px] border border-border bg-card text-card-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-2 md:right-[calc(1.5rem+3.5rem+0.75rem+var(--assistant-dock,0px))] md:bottom-6"
        >
          <button
            type="button"
            data-testid="assistant-notice-open"
            onClick={() => setOpen(true)}
            className="flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-l-[18px] py-2 pr-1 pl-4 text-left text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold [overflow-wrap:anywhere]">
                {t(`notice.${kind}.title`)}
              </span>
              <span className="[overflow-wrap:anywhere] text-muted-foreground">
                {t(`notice.${kind}.hint`)}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
          <button
            type="button"
            data-testid="assistant-notice-dismiss"
            aria-label={t("notice.dismiss")}
            onClick={() => {
              dismissNotice();
              // The X unmounts with the notice; a keyboard user would land on <body>.
              returnFocus();
            }}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}
