"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useRouter } from "next/navigation";
import type { MemberRole } from "@/db/schema";
import { restoreFocus } from "@/lib/assistant-focus";
import type { ConversationController } from "@/lib/assistant/conversation";
import {
  ASSISTANT_DOCK_QUERY,
  ASSISTANT_DOCK_STORAGE_KEY,
  effectiveDocked,
  parseDockPreference,
  type AssistantDockPreference,
} from "@/lib/assistant-dock";

function subscribeDockQuery(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(ASSISTANT_DOCK_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

// The stored choice is an external store: read after hydration (server snapshot is
// "floating"), shared by every provider, and in step with other tabs.
const dockPrefListeners = new Set<() => void>();
let memoryDockPref: AssistantDockPreference | null = null; // used when storage is blocked
function readDockPref(): AssistantDockPreference {
  try {
    return parseDockPreference(localStorage.getItem(ASSISTANT_DOCK_STORAGE_KEY));
  } catch {
    return memoryDockPref ?? "floating";
  }
}
function writeDockPref(pref: AssistantDockPreference) {
  memoryDockPref = pref;
  try {
    localStorage.setItem(ASSISTANT_DOCK_STORAGE_KEY, pref);
  } catch {
    // Storage blocked: the choice lasts for this page visit only.
  }
  dockPrefListeners.forEach((fn) => fn());
}
function subscribeDockPref(onChange: () => void) {
  dockPrefListeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === ASSISTANT_DOCK_STORAGE_KEY || e.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    dockPrefListeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const dockQueryMatches = () =>
  typeof window.matchMedia === "function" && window.matchMedia(ASSISTANT_DOCK_QUERY).matches;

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
  getRole: () => MemberRole | null;
  /** Refreshes the page behind the window after the assistant saved a change (AI-15). No-op without a router. */
  refreshPage: () => void;
  /** The viewport is wide enough to offer docking (AI-22). */
  canDock: boolean;
  /**
   * The window is shown docked at the side: the stored choice, honoured only
   * while `canDock`. State lives here, not in the window, so switching views
   * never touches the conversation.
   */
  docked: boolean;
  setDocked: (docked: boolean) => void;
}

/** The app router, or null where none is mounted (isolated component tests). The same branch every render. */
function useOptionalRouter(): ReturnType<typeof useRouter> | null {
  try {
    return useRouter();
  } catch {
    return null;
  }
}

const AssistantContext = createContext<AssistantState | null>(null);

/** Mounted once in `AppShell`, so the chat state outlives page navigation (R1.6). */
export function AssistantProvider({
  children,
  gardenId = null,
  role = null,
}: {
  children: React.ReactNode;
  /** The active garden. A change stops any running work and starts a new chat (R3.7). */
  gardenId?: string | null;
  /** The user's role in the active garden; decides which tools the assistant gets. */
  role?: MemberRole | null;
}) {
  const [open, setOpenState] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const chatRef = useRef<ConversationController | null>(null);
  const setOpen = useCallback((next: boolean) => {
    // A change waiting behind a closed window would sit unseen; closing declines it.
    if (!next) chatRef.current?.declinePending();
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
  const gardenIdRef = useRef<string | null>(gardenId);
  const getChat = useCallback((create: () => ConversationController) => {
    chatRef.current ??= create();
    return chatRef.current;
  }, []);
  const getGardenId = useCallback(() => gardenIdRef.current, []);
  const roleRef = useRef<MemberRole | null>(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  const getRole = useCallback(() => roleRef.current, []);
  const router = useOptionalRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  const refreshPage = useCallback(() => routerRef.current?.refresh(), []);
  const previousGarden = useRef(gardenId);
  useEffect(() => {
    gardenIdRef.current = gardenId;
    if (previousGarden.current !== gardenId) {
      previousGarden.current = gardenId;
      chatRef.current?.reset();
    }
  }, [gardenId]);
  const canDock = useSyncExternalStore(subscribeDockQuery, dockQueryMatches, () => false);
  const dockPref = useSyncExternalStore<AssistantDockPreference>(
    subscribeDockPref,
    readDockPref,
    () => "floating",
  );
  const setDocked = useCallback((next: boolean) => {
    writeDockPref(next ? "docked" : "floating");
  }, []);
  const docked = effectiveDocked(dockPref, canDock);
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
      getRole,
      refreshPage,
      canDock,
      docked,
      setDocked,
    }),
    [
      open,
      setOpen,
      hasOpened,
      returnFocus,
      draft,
      planEditing,
      getChat,
      getGardenId,
      getRole,
      refreshPage,
      canDock,
      docked,
      setDocked,
    ],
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
