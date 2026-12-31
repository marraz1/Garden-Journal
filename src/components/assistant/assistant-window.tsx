"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  PanelRight,
  PictureInPicture2,
  SendHorizontal,
  Settings,
  Square,
  SquarePen,
  Sprout,
  X,
} from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { tabLeavesWindow } from "@/lib/assistant-focus";
import { ASSISTANT_DOCK_CSS_VAR, ASSISTANT_DOCK_WIDTH } from "@/lib/assistant-dock";
import { assistantWindowMode } from "@/lib/assistant-window";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";
import { ConversationLog } from "./assistant-conversation";
import { AssistantWelcome } from "./assistant-welcome";
import { AssistantSettings } from "./assistant-settings";
import { AssistantSetup } from "./assistant-setup";
import { useAiSetup } from "./use-ai-setup";
import { useChat } from "./use-chat";
import { useIsDesktop, useSheetBox } from "./use-assistant-viewport";

/** The message box grows with its text up to about five lines, then scrolls. */
const MAX_BOX_HEIGHT = 132;

const HEADER_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-[14px] text-primary-foreground transition-colors motion-reduce:transition-none hover:bg-primary-foreground/15 focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-0 focus-visible:outline-none";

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
  const {
    open,
    setOpen,
    returnFocus,
    draft,
    setDraft,
    canDock,
    docked,
    setDocked,
    getGardenId,
    getRole,
  } = useAssistant();
  const setup = useAiSetup();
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
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const locale = useLocale() as Locale;
  const { snapshot, controller } = useChat();
  const { busy } = snapshot;
  const lastMessage = snapshot.messages.at(-1);
  const keyNeedsCheck =
    lastMessage?.role === "assistant" &&
    lastMessage.kind === "error" &&
    lastMessage.error === "keyRejected";

  // AI-12: a question that failed on a rejected key is sent again once the saved setup changes.
  useEffect(() => {
    if (setup) controller.resumeAfterKeyFix({ locale });
  }, [setup, controller, locale]);

  const submit = () => {
    if (busy || draft.trim() === "") return;
    const text = draft;
    // The box is cleared at once; the message appears in the log in the same render.
    setDraft("");
    void controller.send(text, { locale });
  };
  // A suggestion goes the same way a typed message does; focus then moves to the message box.
  const pickSuggestion = (question: string) => {
    if (busy) return;
    void controller.send(question, { locale });
    (nonModal ? (inputRef.current ?? contentRef.current) : contentRef.current)?.focus();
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
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 duration-200 motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0 motion-safe:data-closed:animate-out motion-safe:data-closed:fade-out-0" />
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
            "duration-200 motion-safe:data-open:animate-in motion-safe:data-closed:animate-out",
            mode === "sheet"
              ? "inset-x-0 bottom-0 h-[calc(100dvh-1.5rem)] rounded-t-[25px] border-t border-border motion-safe:data-open:slide-in-from-bottom motion-safe:data-closed:slide-out-to-bottom"
              : mode === "docked"
                ? "top-0 right-0 bottom-0 w-[420px] max-w-full rounded-none border-l border-border motion-safe:data-open:slide-in-from-right motion-safe:data-closed:slide-out-to-right"
                : "right-6 bottom-24 h-[640px] max-h-[calc(100dvh-7rem)] w-[400px] max-w-[calc(100vw-3rem)] rounded-[25px] border border-border motion-safe:data-open:fade-in-0 motion-safe:data-open:slide-in-from-bottom-4 motion-safe:data-closed:fade-out-0 motion-safe:data-closed:slide-out-to-bottom-4",
          )}
        >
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
                {busy
                  ? t("working")
                  : setup && keyNeedsCheck
                    ? t("windowCheckKey")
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
                className={cn(HEADER_BUTTON, docked && "bg-primary-foreground/15")}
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
              <ConversationLog
                snapshot={snapshot}
                // On the phone the sheet covers the page, so it closes to show where the link went;
                // the conversation is kept. The web window stays beside the page.
                onNavigate={() => {
                  if (mode === "sheet") setOpen(false);
                }}
                onUndo={(stepId) => {
                  void controller.undo(stepId);
                  // The Undo button goes away once it has worked; keep keyboard focus in the window.
                  inputRef.current?.focus();
                }}
                onOpenSettings={() => setView("settings")}
                onRetry={() => controller.retryKept({ locale })}
                onReview={(id, ids) => {
                  void controller.answerReview(id, ids);
                  // The review card unmounts with its focused Add button.
                  inputRef.current?.focus();
                }}
                onOpenTasks={() => setOpen(false)}
                onAnswer={(id, accepted) => {
                  controller.answer(id, accepted);
                  // The card unmounts with the focused button; hand focus back to the message box.
                  inputRef.current?.focus();
                }}
                welcome={
                  <AssistantWelcome
                    gardenId={getGardenId()}
                    role={getRole()}
                    empty={snapshot.messages.length === 0}
                    busy={busy}
                    onPick={pickSuggestion}
                  />
                }
              />

              <div className="shrink-0 border-t border-border bg-card px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                  className="flex items-end gap-1 rounded-[18px] border border-border bg-background p-1 focus-within:ring-2 focus-within:ring-ring"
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
                    onClick={
                      busy
                        ? () => {
                            controller.stop();
                            // The Stop button turns into a disabled Send; keep keyboard focus in the window.
                            inputRef.current?.focus();
                          }
                        : undefined
                    }
                    disabled={!busy && draft.trim() === ""}
                    aria-label={busy ? t("stop") : t("send")}
                    title={busy ? t("stop") : t("send")}
                    data-testid={busy ? "assistant-stop" : "assistant-send"}
                    className={cn(
                      "flex size-11 shrink-0 items-center justify-center rounded-[14px] transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:opacity-50 motion-reduce:transition-none",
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
            </div>
          ) : (
            <AssistantSetup />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
