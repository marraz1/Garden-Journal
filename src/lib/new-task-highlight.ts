/**
 * Hands the ids of tasks the assistant just saved from the chat to the task list, so the list can
 * highlight them for a moment (AI-20, R4.6). Browser only: sessionStorage, never sent anywhere.
 *
 * The chat writes the ids when the user follows the "Show in tasks" link; the task list reads them
 * once on mount and clears them. A note older than `TTL_MS` is ignored, so a link followed long
 * ago (or a stale tab) never highlights unrelated rows.
 */
const KEY = "gj:new-tasks";
const TTL_MS = 10 * 60 * 1000;
/** How long the list keeps the highlight. */
export const HIGHLIGHT_MS = 6000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null; // storage blocked: the highlight is a nicety, the link still works
  }
}

export function rememberNewTasks(ids: readonly string[], now = Date.now(), s = store()): void {
  if (!s || ids.length === 0) return;
  try {
    s.setItem(KEY, JSON.stringify({ at: now, ids: ids.slice(0, 1000) }));
  } catch {
    // quota or blocked: ignore
  }
}

/** The remembered ids, once: reading clears them. Empty when none, expired or malformed. */
export function takeNewTasks(now = Date.now(), s = store()): Set<string> {
  if (!s) return new Set();
  let raw: string | null = null;
  try {
    raw = s.getItem(KEY);
    s.removeItem(KEY);
  } catch {
    return new Set();
  }
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as { at?: unknown; ids?: unknown };
    if (typeof parsed.at !== "number" || now - parsed.at > TTL_MS || !Array.isArray(parsed.ids)) {
      return new Set();
    }
    return new Set(parsed.ids.filter((i): i is string => typeof i === "string"));
  } catch {
    return new Set();
  }
}
