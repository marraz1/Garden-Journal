"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  PanelRight,
  PictureInPicture2,
  SendHorizontal,
  Settings,
  SquarePen,
  Sprout,
  X,
} from "lucide-react";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { tabLeavesWindow } from "@/lib/assistant-focus";
import { ASSISTANT_DOCK_CSS_VAR, ASSISTANT_DOCK_WIDTH } from "@/lib/assistant-dock";
import { assistantWindowMode } from "@/lib/assistant-window";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";
import { AssistantSettings } from "./assistant-settings";
import { AssistantSetup } from "./assistant-setup";
import { useAiSetup } from "./use-ai-setup";
import { useIsDesktop, useSheetBox } from "./use-assistant-viewport";

const HEADER_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-[14px] text-primary-foreground transition-colors hover:bg-primary-foreground/15 focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-0 focus-visible:outline-none";

/**
 * The assistant window shell (AI-03, R1.3 to R1.5). Loaded lazily by
 * `AssistantWindowHost`, so nothing here is requested before the first open.
 *
 * Phone (<768px): modal bottom sheet. Radix traps focus, hides the page from
 * assistive tech and blocks pointer input behind it.
 * Web (>=768px): 400x640 floating window, not modal, so the page stays usable.
 * From 1280px it can be docked as a 420px side panel (AI-22). Docking only
 * changes classes on this same element, so the conversation is never remounted.
 * Esc closes both; focus then goes back to the chat button (Radix has no
 * Trigger here to return it to).
 */
export default function AssistantWindow() {
  const t = useTranslations("assistant");
  const { open, setOpen, returnFocus, draft, setDraft, canDock, docked, setDocked } =
    useAssistant();
  const setup = useAiSetup();
  const soonId = useId();
  const isDesktop = useIsDesktop();
  const mode = assistantWindowMode(isDesktop, docked);
  const nonModal = mode !== "sheet";
  const sheetBox = useSheetBox(mode === "sheet" && open);
  const contentRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const confirmingRef = useRef(false);
  const setConfirming = useCallback((v: boolean) => {
    confirmingRef.current = v;
  }, []);
  // AI-06: the settings screen replaces the chat while open; the chat stays mounted (hidden) so back returns to it unchanged.
  const [view, setView] = useState<"chat" | "settings">("chat");
  const showSettings = view === "settings" && setup !== null;
  // Closing the window ends the settings visit (adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setView("chat");
  }
  const inputRef = useRef<HTMLInputElement>(null);
  // After "Save and start" the setup form unmounts and focus would fall to the page;
  // move it to the message box (web) or the window (phone, no keyboard unasked).
  const hadSetup = useRef(setup !== null);
  useEffect(() => {
    if (setup && !hadSetup.current) {
      (nonModal ? (inputRef.current ?? contentRef.current) : contentRef.current)?.focus();
    }
    hadSetup.current = setup !== null;
  }, [setup, nonModal]);

  // The page makes room only while the docked panel is really on screen. This lives here, not
  // in the provider: while the lazy chunk loads or failed, the host shows a small floating
  // card and a reserved 420px gutter would sit empty.
  useEffect(() => {
    if (!(docked && open)) return;
    const root = document.documentElement;
    root.style.setProperty(ASSISTANT_DOCK_CSS_VAR, `${ASSISTANT_DOCK_WIDTH}px`);
    return () => {
      root.style.removeProperty(ASSISTANT_DOCK_CSS_VAR);
    };
  }, [docked, open]);

  const sheetStyle: CSSProperties | undefined = sheetBox
    ? { top: sheetBox.top, height: sheetBox.height, bottom: "auto" }
    : undefined;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen} modal={!nonModal}>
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
          onInteractOutside={nonModal ? (e) => e.preventDefault() : undefined}
          // Radix always loops Tab inside; on the web that would trap the keyboard in a
          // window that is meant to leave the page usable. Stop its loop at the edges.
          onKeyDownCapture={
            nonModal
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
          // Esc while the delete confirmation is open cancels only the confirmation.
          onEscapeKeyDown={(e) => {
            if (confirmingRef.current) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // Web: straight into the message box. Phone: the window itself, so the keyboard does not pop up unasked.
            // No saved key: the setup screen has no message box, so the window itself takes focus.
            (nonModal ? (inputRef.current ?? contentRef.current) : contentRef.current)?.focus();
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
              : mode === "docked"
                ? "top-0 right-0 bottom-0 w-[420px] max-w-full rounded-none border-l border-border data-open:slide-in-from-right data-closed:slide-out-to-right"
                : "right-6 bottom-24 h-[640px] max-h-[calc(100dvh-7rem)] w-[400px] max-w-[calc(100vw-3rem)] rounded-[25px] border border-border data-open:fade-in-0 data-open:slide-in-from-bottom-4 data-closed:fade-out-0 data-closed:slide-out-to-bottom-4",
          )}
        >
          <span id={soonId} className="sr-only">
            {t("comingSoon")}
          </span>
          {/* With the dock toggle there are five 44px buttons: the avatar goes (floating web) and the text wraps rather than truncates, so title and subtitle stay readable in both languages. */}
          <header className="flex min-h-16 shrink-0 items-center gap-1.5 bg-primary py-1 pr-1.5 pl-4 text-primary-foreground">
            <span
              aria-hidden
              className={cn(
                "mr-1 hidden size-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground text-primary",
                mode === "floating" && canDock ? "" : "min-[400px]:flex",
              )}
            >
              <Sprout className="size-5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <DialogPrimitive.Title className="leading-5 font-semibold [overflow-wrap:anywhere]">
                {t("windowTitle")}
              </DialogPrimitive.Title>
              <span className="leading-5 [overflow-wrap:anywhere]">
                {setup
                  ? t("windowConnected", { provider: setup.providerName })
                  : t("windowNotConnected")}
              </span>
            </div>
            {/* New chat arrives with AI-10; aria-disabled keeps it focusable so the reason is reachable. */}
            <button
              type="button"
              aria-disabled="true"
              aria-label={t("newChat")}
              title={t("comingSoon")}
              aria-describedby={soonId}
              className={cn(HEADER_BUTTON, "cursor-not-allowed opacity-60")}
            >
              <SquarePen className="size-5" aria-hidden />
            </button>
            <button
              ref={settingsButtonRef}
              type="button"
              disabled={!setup}
              aria-label={t("windowSettings")}
              aria-pressed={showSettings}
              onClick={() => setView("settings")}
              className={cn(HEADER_BUTTON, "disabled:cursor-not-allowed disabled:opacity-60")}
            >
              <Settings className="size-5" aria-hidden />
            </button>
            {canDock && (
              // Same element in both views, so focus stays on it after toggling.
              <button
                type="button"
                aria-pressed={docked}
                aria-label={t("dock")}
                title={docked ? t("undock") : t("dock")}
                data-testid="assistant-dock-toggle"
                onClick={() => setDocked(!docked)}
                className={cn(HEADER_BUTTON, docked && "bg-primary-foreground/20")}
              >
                {docked ? (
                  <PictureInPicture2 className="size-5" aria-hidden />
                ) : (
                  <PanelRight className="size-5" aria-hidden />
                )}
              </button>
            )}
            <DialogPrimitive.Close
              aria-label={t("windowClose")}
              data-testid="assistant-window-close"
              className={HEADER_BUTTON}
            >
              <X className="size-5" aria-hidden />
            </DialogPrimitive.Close>
          </header>

          {showSettings && (
            <AssistantSettings
              setup={setup}
              onConfirmingChange={setConfirming}
              onBack={() => {
                setView("chat");
                // The settings screen unmounts with the focused back button; hand focus to the gear.
                requestAnimationFrame(() => settingsButtonRef.current?.focus());
              }}
              onDeleted={() => {
                setView("chat");
                requestAnimationFrame(() => contentRef.current?.focus());
              }}
            />
          )}
          {setup ? (
            <div className={cn("min-h-0 flex-1 flex-col", showSettings ? "hidden" : "flex")}>
              <div
                role="log"
                aria-label={t("messageList")}
                className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
              >
                <p className="max-w-[88%] self-start rounded-[6px_18px_18px_18px] bg-muted px-3.5 py-2.5 text-base">
                  {t("welcome")}
                </p>
                <p className="mt-auto rounded-2xl border border-dashed border-border px-3.5 py-2.5 text-base text-muted-foreground">
                  {t("notReady")}
                </p>
              </div>

              <div className="shrink-0 border-t border-border bg-card px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <form
                  onSubmit={(e) => e.preventDefault()}
                  className="flex items-center gap-1 rounded-[18px] border border-border bg-background p-1"
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    aria-label={t("messageLabel")}
                    placeholder={t("messagePlaceholder")}
                    autoComplete="off"
                    enterKeyHint="send"
                    className="h-11 min-w-0 flex-1 bg-transparent px-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  {/* Sending arrives with AI-10; the box accepts text so the keyboard behaviour is real. */}
                  <button
                    type="submit"
                    aria-disabled="true"
                    aria-label={t("send")}
                    title={t("comingSoon")}
                    aria-describedby={soonId}
                    className="flex size-11 shrink-0 cursor-not-allowed items-center justify-center rounded-[14px] bg-primary text-primary-foreground opacity-50"
                  >
                    <SendHorizontal className="size-5" aria-hidden />
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <AssistantSetup />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
