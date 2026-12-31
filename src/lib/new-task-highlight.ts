/**
 * Hands the ids of tasks the assistant just saved from the chat to the task list, so the list can
 * highlight them for a moment (AI-20, R4.6). Browser only: sessionStorage, never sent anywhere.
 * An open task list listens for `NEW_TASKS_EVENT`, so following the link while already on the list
 * highlights at once.
 *
 * The chat writes the ids when the user follows the "Show in tasks" link; the task list reads them
 * once on mount and clears them. A note older than `TTL_MS` is ignored, so a link whose navigation
 * never happened never highlights rows later.
 */
const KEY = "gj:new-tasks";
/** Short on purpose: the ids are taken the moment the list sees them, so an old note is stale. */
const TTL_MS = 30 * 1000;
/** Fired on `window` when new ids were stored, so a task list that is already open can react. */
export const NEW_TASKS_EVENT = "gj:new-tasks";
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
    if (typeof window !== "undefined") window.dispatchEvent(new Event(NEW_TASKS_EVENT));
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
