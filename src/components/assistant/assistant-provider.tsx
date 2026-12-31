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
import type { ConversationController, ConversationDeps } from "@/lib/assistant/conversation";
import {
  conversationWasCleared,
  noticeForChange,
  shouldWarnOnUnload,
  type BackgroundNoticeKind,
} from "@/lib/assistant/background";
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
  getChat: (create: (deps: ChatDeps) => ConversationController) => ConversationController;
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
  /**
   * Work that finished, or needs the user, while the window was closed (AI-21). `unseen` is the
   * chat button's badge; it only goes to zero when the window opens. `notice` is the short line
   * beside the button (the latest kind); it can also be dismissed without opening.
   */
  unseen: number;
  notice: BackgroundNoticeKind | null;
  dismissNotice: () => void;
  /**
   * Closing the window just declined a confirmation card (a link followed on the phone sheet, Esc,
   * the close button). The window is gone, so the notice region says so; it clears on the next open.
   */
  declinedOnClose: boolean;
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

/**
 * The dependencies a controller is built with. They look at the provider that is mounted now, not
 * at the one that created the controller (see `chatStore`).
 */
export type ChatDeps = Pick<ConversationDeps, "getGardenId" | "getRole" | "onGardenChanged">;

/**
 * Changing the language replaces the whole `[locale]` segment, and with it the layout and this
 * provider (the root layout lives under `[locale]`, so nothing above it can be hoisted). The
 * conversation must not die with it: a running turn would be lost silently (AI-21). So the
 * controller is also kept here, in the browser's module scope, and the next provider adopts it.
 *
 * Kept per signed-in user and garden: a different user, or no owner key at all (isolated tests),
 * never adopts it, and a different garden resets it as it always did. Browser only: this module
 * state is never read during server rendering.
 */
interface ChatStore {
  ownerKey: string;
  gardenId: string | null;
  chat: ConversationController;
  /** What the user has not seen yet (badge, notice) and the quiet flag, so a rebuild keeps them. */
  news: NewsState;
  quiet: boolean;
}
interface NewsState {
  unseen: number;
  notice: BackgroundNoticeKind | null;
}
let chatStore: ChatStore | null = null;
const live: Required<ChatDeps> = {
  getGardenId: () => null,
  getRole: () => null,
  onGardenChanged: () => {},
};

/** For tests: forget the kept conversation. */
export function resetAssistantChatStore() {
  chatStore = null;
}

/** Mounted once in `AppShell`, so the chat state outlives page navigation (R1.6). */
export function AssistantProvider({
  children,
  gardenId = null,
  role = null,
  ownerKey = null,
}: {
  children: React.ReactNode;
  /**
   * Who is signed in. With it the conversation survives a language change (the provider is
   * rebuilt); without it nothing is kept outside the provider.
   */
  ownerKey?: string | null;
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
  // Adopt the conversation a previous provider left behind (a language change), if it is ours.
  const [adopted] = useState(() =>
    ownerKey !== null && chatStore?.ownerKey === ownerKey ? chatStore : null,
  );
  const chatRef = useRef<ConversationController | null>(adopted?.chat ?? null);
  const openRef = useRef(false);
  // A decline caused by closing the window: the turn's answer that follows is not news.
  const quietRef = useRef(adopted?.quiet ?? false);
  const setQuiet = useCallback((value: boolean) => {
    quietRef.current = value;
    if (chatStore && chatStore.chat === chatRef.current) chatStore.quiet = value;
  }, []);
  const unwatchRef = useRef<(() => void) | null>(null);
  const [busy, setBusy] = useState(adopted ? adopted.chat.getSnapshot().busy : false);
  const [news, setNews] = useState<NewsState>(adopted?.news ?? { unseen: 0, notice: null });
  const [declinedOnClose, setDeclinedOnClose] = useState(false);
  useEffect(() => {
    if (chatStore && chatStore.chat === chatRef.current) chatStore.news = news;
  }, [news]);
  const setOpen = useCallback(
    (next: boolean) => {
      // AI-14: closing the window while a card is open declines it, so a turn never waits behind a
      // window the user has put away. AI-21: a card that appears while the window is already closed
      // is a different case and stays pending, so only an open-to-closed change declines.
      if (!next && openRef.current && chatRef.current?.declinePending()) {
        setQuiet(true);
        setDeclinedOnClose(true);
      }
      openRef.current = next;
      if (next) {
        setDeclinedOnClose(false);
        setHasOpened(true);
        setNews((n) => (n.unseen === 0 && n.notice === null ? n : { unseen: 0, notice: null }));
        const active = document.activeElement;
        openerRef.current = active instanceof HTMLElement ? active : null;
      }
      setOpenState(next);
    },
    [setQuiet],
  );
  const dismissNotice = useCallback(() => {
    setNews((n) => (n.notice === null ? n : { ...n, notice: null }));
    setDeclinedOnClose(false);
  }, []);
  const returnFocus = useCallback(() => {
    restoreFocus([buttonRef.current, openerRef.current]);
  }, []);
  const [planEditing, setPlanEditing] = useState(false);
  const gardenIdRef = useRef<string | null>(gardenId);
  // Watches the controller for as long as this provider is mounted, window open or not (AI-21).
  const watch = useCallback(
    (chat: ConversationController) => {
      unwatchRef.current?.();
      let previous = chat.getSnapshot();
      unwatchRef.current = chat.subscribe(() => {
        const next = chat.getSnapshot();
        const before = previous;
        previous = next;
        setBusy(shouldWarnOnUnload(next));
        if (conversationWasCleared(before, next)) {
          setQuiet(false);
          setNews({ unseen: 0, notice: null });
          return;
        }
        let kind = openRef.current ? null : noticeForChange(before, next);
        if (kind === "confirm" || !next.busy) {
          // The user's own decline-by-close was answered, or the turn needs them again.
          if (kind !== "confirm" && quietRef.current) kind = null;
          setQuiet(false);
        }
        if (kind) setNews((n) => ({ unseen: n.unseen + 1, notice: kind }));
      });
    },
    [setQuiet],
  );
  useEffect(() => {
    if (chatRef.current) watch(chatRef.current);
    return () => {
      unwatchRef.current?.();
      unwatchRef.current = null;
    };
  }, [watch]);
  const getChat = useCallback(
    (create: (deps: ChatDeps) => ConversationController) => {
      if (!chatRef.current) {
        const chat = create({
          getGardenId: () => live.getGardenId(),
          getRole: () => live.getRole(),
          onGardenChanged: () => live.onGardenChanged(),
        });
        chatRef.current = chat;
        if (ownerKey !== null)
          chatStore = {
            ownerKey,
            gardenId: gardenIdRef.current,
            chat,
            news: { unseen: 0, notice: null },
            quiet: false,
          };
        watch(chat);
      }
      return chatRef.current;
    },
    [watch, ownerKey],
  );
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
  // Point the kept controller at this provider (the one that built it may be gone).
  useEffect(() => {
    live.getGardenId = getGardenId;
    live.getRole = getRole;
    live.onGardenChanged = refreshPage;
  }, [getGardenId, getRole, refreshPage]);
  const previousGarden = useRef(adopted ? adopted.gardenId : gardenId);
  useEffect(() => {
    gardenIdRef.current = gardenId;
    if (previousGarden.current !== gardenId) {
      previousGarden.current = gardenId;
      chatRef.current?.reset();
    }
    if (chatStore && chatStore.chat === chatRef.current) chatStore.gardenId = gardenId;
  }, [gardenId]);
  // Leaving or reloading the tab ends the work, so the browser asks first. Only while it runs.
  useEffect(() => {
    if (!busy) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // older browsers only show the prompt when this is set
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [busy]);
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
      unseen: news.unseen,
      notice: news.notice,
      dismissNotice,
      declinedOnClose,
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
      news,
      dismissNotice,
      declinedOnClose,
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
