"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog as DialogPrimitive } from "radix-ui";
import { SendHorizontal, Settings, Square, SquarePen, Sprout, X } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { tabLeavesWindow } from "@/lib/assistant-focus";
import { assistantWindowMode } from "@/lib/assistant-window";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";
import { ConversationLog } from "./assistant-conversation";
import { AssistantSetup } from "./assistant-setup";
import { useAiSetup } from "./use-ai-setup";
import { useChat } from "./use-chat";
import { useIsDesktop, useSheetBox } from "./use-assistant-viewport";

/** The message box grows with its text up to about five lines, then scrolls. */
const MAX_BOX_HEIGHT = 132;

const HEADER_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-[14px] text-primary-foreground transition-colors hover:bg-primary-foreground/15 focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-0 focus-visible:outline-none";

/**
 * The assistant window shell (AI-03, R1.3 to R1.5). Loaded lazily by
 * `AssistantWindowHost`, so nothing here is requested before the first open.
 *
 * Phone (<768px): modal bottom sheet. Radix traps focus, hides the page from
 * assistive tech and blocks pointer input behind it.
 * Web (>=768px): 400x640 floating window, not modal, so the page stays usable.
 * Esc closes both; focus then goes back to the chat button (Radix has no
 * Trigger here to return it to).
 */
export default function AssistantWindow() {
  const t = useTranslations("assistant");
  const { open, setOpen, returnFocus, draft, setDraft } = useAssistant();
  const setup = useAiSetup();
  const soonId = useId();
  const isDesktop = useIsDesktop();
  const mode = assistantWindowMode(isDesktop);
  const sheetBox = useSheetBox(mode === "sheet" && open);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const locale = useLocale() as Locale;
  const { snapshot, controller } = useChat();
  const { busy } = snapshot;

  const submit = () => {
    if (busy || draft.trim() === "") return;
    const text = draft;
    // The box is cleared at once; the message appears in the log in the same render.
    setDraft("");
    void controller.send(text, { locale });
  };
  const newChat = () => {
    controller.reset();
    inputRef.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter adds a line. Enter that confirms an IME word is not a send.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  // Size the box to its text. Layout effect so it never flashes at the wrong height.
  useLayoutEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, MAX_BOX_HEIGHT)}px`;
  }, [draft, setup]);
  // After "Save and start" the setup form unmounts and focus would fall to the page;
  // move it to the message box (web) or the window (phone, no keyboard unasked).
  const hadSetup = useRef(setup !== null);
  useEffect(() => {
    if (setup && !hadSetup.current) {
      (mode === "floating"
        ? (inputRef.current ?? contentRef.current)
        : contentRef.current
      )?.focus();
    }
    hadSetup.current = setup !== null;
  }, [setup, mode]);

  const sheetStyle: CSSProperties | undefined = sheetBox
    ? { top: sheetBox.top, height: sheetBox.height, bottom: "auto" }
    : undefined;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen} modal={mode === "sheet"}>
      <DialogPrimitive.Portal>
        {mode === "sheet" && (
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        )}
        <DialogPrimitive.Content
          ref={contentRef}
          {...{ [ASSISTANT_WINDOW_ATTR]: "" }}
          data-testid="assistant-window"
          data-mode={mode}
          aria-describedby={undefined}
          style={sheetStyle}
          // The window is a tool next to the page on the web: a click on the page must not close it.
          onInteractOutside={mode === "floating" ? (e) => e.preventDefault() : undefined}
          // Radix always loops Tab inside; on the web that would trap the keyboard in a
          // window that is meant to leave the page usable. Stop its loop at the edges.
          onKeyDownCapture={
            mode === "floating"
              ? (e) => {
                  if (
                    e.key === "Tab" &&
                    tabLeavesWindow(e.currentTarget, document.activeElement, e.shiftKey)
                  ) {
                    e.stopPropagation();
                  }
                }
              : undefined
          }
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // Web: straight into the message box. Phone: the window itself, so the keyboard does not pop up unasked.
            // No saved key: the setup screen has no message box, so the window itself takes focus.
            (mode === "floating"
              ? (inputRef.current ?? contentRef.current)
              : contentRef.current
            )?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus();
          }}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-background text-base text-foreground shadow-2xl outline-none",
            "duration-200 data-open:animate-in data-closed:animate-out",
            mode === "sheet"
              ? "inset-x-0 bottom-0 h-[calc(100dvh-1.5rem)] rounded-t-[25px] border-t border-border data-open:slide-in-from-bottom data-closed:slide-out-to-bottom"
              : "right-6 bottom-24 h-[640px] max-h-[calc(100dvh-7rem)] w-[400px] max-w-[calc(100vw-3rem)] rounded-[25px] border border-border data-open:fade-in-0 data-open:slide-in-from-bottom-4 data-closed:fade-out-0 data-closed:slide-out-to-bottom-4",
          )}
        >
          <span id={soonId} className="sr-only">
            {t("comingSoon")}
          </span>
          <header className="flex h-16 shrink-0 items-center gap-2.5 bg-primary pr-1.5 pl-4 text-primary-foreground">
            <span
              aria-hidden
              className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground text-primary min-[400px]:flex"
            >
              <Sprout className="size-5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <DialogPrimitive.Title className="truncate leading-5 font-semibold">
                {t("windowTitle")}
              </DialogPrimitive.Title>
              <span className="truncate leading-5">
                {busy
                  ? t("working")
                  : setup
                    ? t("windowConnected", { provider: setup.providerName })
                    : t("windowNotConnected")}
              </span>
            </div>
            <button
              type="button"
              onClick={newChat}
              aria-label={t("newChat")}
              title={t("newChat")}
              data-testid="assistant-new-chat"
              className={HEADER_BUTTON}
            >
              <SquarePen className="size-5" aria-hidden />
            </button>
            {/* Settings arrives with AI-06; aria-disabled keeps it focusable so the reason is reachable. */}
            <button
              type="button"
              aria-disabled="true"
              aria-label={t("windowSettings")}
              title={t("comingSoon")}
              aria-describedby={soonId}
              className={cn(HEADER_BUTTON, "cursor-not-allowed opacity-60")}
            >
              <Settings className="size-5" aria-hidden />
            </button>
            <DialogPrimitive.Close
              aria-label={t("windowClose")}
              data-testid="assistant-window-close"
              className={HEADER_BUTTON}
            >
              <X className="size-5" aria-hidden />
            </DialogPrimitive.Close>
          </header>

          {setup ? (
            <>
              <ConversationLog snapshot={snapshot} />

              <div className="shrink-0 border-t border-border bg-card px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                  className="flex items-end gap-1 rounded-[18px] border border-border bg-background p-1"
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                    aria-label={t("messageLabel")}
                    placeholder={t("messagePlaceholder")}
                    autoComplete="off"
                    enterKeyHint="send"
                    data-testid="assistant-input"
                    className="max-h-[132px] min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-base leading-6 text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  {/* One button for both states, so keyboard focus stays on it when Send becomes Stop. */}
                  <button
                    type={busy ? "button" : "submit"}
                    onClick={busy ? () => controller.stop() : undefined}
                    disabled={!busy && draft.trim() === ""}
                    aria-label={busy ? t("stop") : t("send")}
                    title={busy ? t("stop") : t("send")}
                    data-testid={busy ? "assistant-stop" : "assistant-send"}
                    className={cn(
                      "flex size-11 shrink-0 items-center justify-center rounded-[14px] transition-colors disabled:opacity-50",
                      busy ? "bg-foreground text-background" : "bg-primary text-primary-foreground",
                    )}
                  >
                    {busy ? (
                      <Square className="size-4 fill-current" aria-hidden />
                    ) : (
                      <SendHorizontal className="size-5" aria-hidden />
                    )}
                  </button>
                </form>
              </div>
            </>
          ) : (
            <AssistantSetup />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
