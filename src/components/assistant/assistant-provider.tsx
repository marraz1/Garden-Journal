"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { restoreFocus } from "@/lib/assistant-focus";
import type { ConversationController } from "@/lib/assistant/conversation";

export interface AssistantState {
  /** The chat window is open. */
  open: boolean;
  setOpen: (open: boolean) => void;
  /**
   * The window has been opened at least once. The window's code is requested
   * only from then on, so a normal page load never fetches anything for it.
   */
  hasOpened: boolean;
  /** The chat button; the window hands focus back to it on close (R1.5). */
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** Puts focus back after the window closes: button, else prior element, else <main>. */
  returnFocus: () => void;
  /**
   * The unsent text in the message box. Lives here (the conversation itself is
   * `getChat`) so it survives closing the window and moving between pages (R1.6).
   * It is not per garden: switching gardens starts a new chat but keeps what was
   * being typed.
   */
  draft: string;
  setDraft: (draft: string) => void;
  /** Objects are being marked or drawn on the plan; the chat button steps aside. */
  planEditing: boolean;
  setPlanEditing: (editing: boolean) => void;
  /**
   * The conversation (AI-10). The window creates the controller the first time it opens (its
   * code is not loaded before); it is kept here, so the chat survives closing the window and
   * moving between pages, and AI-22 docking can reuse it. Returns the existing one, else makes
   * it with `create`.
   */
  getChat: (create: () => ConversationController) => ConversationController;
  /** The active garden, read when a message is sent. */
  getGardenId: () => string | null;
}

const AssistantContext = createContext<AssistantState | null>(null);

/** Mounted once in `AppShell`, so the chat state outlives page navigation (R1.6). */
export function AssistantProvider({
  children,
  gardenId = null,
}: {
  children: React.ReactNode;
  /** The active garden. A change stops any running work and starts a new chat (R3.7). */
  gardenId?: string | null;
}) {
  const [open, setOpenState] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const setOpen = useCallback((next: boolean) => {
    if (next) {
      setHasOpened(true);
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement ? active : null;
    }
    setOpenState(next);
  }, []);
  const returnFocus = useCallback(() => {
    restoreFocus([buttonRef.current, openerRef.current]);
  }, []);
  const [planEditing, setPlanEditing] = useState(false);
  const chatRef = useRef<ConversationController | null>(null);
  const gardenIdRef = useRef<string | null>(gardenId);
  const getChat = useCallback((create: () => ConversationController) => {
    chatRef.current ??= create();
    return chatRef.current;
  }, []);
  const getGardenId = useCallback(() => gardenIdRef.current, []);
  const previousGarden = useRef(gardenId);
  useEffect(() => {
    gardenIdRef.current = gardenId;
    if (previousGarden.current !== gardenId) {
      previousGarden.current = gardenId;
      chatRef.current?.reset();
    }
  }, [gardenId]);
  const value = useMemo(
    () => ({
      open,
      setOpen,
      hasOpened,
      buttonRef,
      returnFocus,
      draft,
      setDraft,
      planEditing,
      setPlanEditing,
      getChat,
      getGardenId,
    }),
    [open, setOpen, hasOpened, returnFocus, draft, planEditing, getChat, getGardenId],
  );
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant(): AssistantState {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used inside <AssistantProvider>");
  return ctx;
}

/**
 * Called by the plan while a mark/draw mode is active. Outside the provider
 * (isolated component tests) it is a no-op.
 */
export function useReportPlanEditing(editing: boolean) {
  const ctx = useContext(AssistantContext);
  const setPlanEditing = ctx?.setPlanEditing;
  useEffect(() => {
    if (!setPlanEditing) return;
    setPlanEditing(editing);
    return () => setPlanEditing(false);
  }, [editing, setPlanEditing]);
}
