"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

export interface AssistantState {
  /** The chat window is open. AI-03 renders the window from this. */
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Objects are being marked or drawn on the plan; the chat button steps aside. */
  planEditing: boolean;
  setPlanEditing: (editing: boolean) => void;
}

const AssistantContext = createContext<AssistantState | null>(null);

/** Mounted once in `AppShell`, so the chat state outlives page navigation (R1.6). */
export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [planEditing, setPlanEditing] = useState(false);
  const value = useMemo(
    () => ({ open, setOpen, planEditing, setPlanEditing }),
    [open, planEditing],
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
