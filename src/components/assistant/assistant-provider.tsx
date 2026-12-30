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
  /**
   * The unsent text in the message box. Placeholder for the conversation
   * state AI-10 adds; lives here so it survives closing the window and
   * moving between pages (R1.6).
   */
  draft: string;
  setDraft: (draft: string) => void;
  /** Objects are being marked or drawn on the plan; the chat button steps aside. */
  planEditing: boolean;
  setPlanEditing: (editing: boolean) => void;
}

const AssistantContext = createContext<AssistantState | null>(null);

/** Mounted once in `AppShell`, so the chat state outlives page navigation (R1.6). */
export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const setOpen = useCallback((next: boolean) => {
    if (next) setHasOpened(true);
    setOpenState(next);
  }, []);
  const [planEditing, setPlanEditing] = useState(false);
  const value = useMemo(
    () => ({ open, setOpen, hasOpened, buttonRef, draft, setDraft, planEditing, setPlanEditing }),
    [open, setOpen, hasOpened, draft, planEditing],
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
