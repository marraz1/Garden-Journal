/**
 * Where the assistant's provider setup lives (AI-05, R7.1, R7.5).
 *
 * Owner decision 2026-12-30: the app does NOT share the key with the /agent/ demo. The
 * demo's runtime keeps its setup under `nsweb-byok-*` (localStorage, sessionStorage and a
 * cookie on loopback hosts). This module never reads, writes or removes any of those, and
 * uses its own `gj-ai-*` names; `ai-storage.test.ts` pins that the two sets differ.
 *
 * The key lives in this browser's localStorage only. It is not mirrored to a cookie (a
 * cookie would travel to our server on every request), never put in a URL, never logged.
 * Sign-out does not touch it; only the settings screen (AI-06) removes it.
 */
export const SETUP_STORAGE_KEY = "gj-ai-setup-v1";
export const OTARI_PENDING_KEY = "gj-ai-otari-pending";
export const OPENROUTER_PENDING_KEY = "gj-ai-openrouter-pending";
export const SETUP_CHANGED_EVENT = "gj-ai-setup-changed";

/** Every browser storage name this app uses for the assistant setup. */
export const APP_STORAGE_KEYS = [
  SETUP_STORAGE_KEY,
  OTARI_PENDING_KEY,
  OPENROUTER_PENDING_KEY,
] as const;

/** The demo runtime's names (byok.js, otari-connect.js, openrouter-connect.js). Never touched. */
export const DEMO_STORAGE_KEYS = [
  "nsweb-byok-profiles-v1",
  "nsweb_byok_profiles_v1",
  "nsweb-byok-tab-key",
  "nsweb-byok-key",
  "nsweb-byok-router",
  "nsweb-byok-model",
  "nsweb-otari-pending",
  "nsweb-openrouter-pending",
] as const;

export interface AiSetup {
  providerId: string;
  /** Display name (provider name, or the host for a custom provider). */
  providerName: string;
  router: string;
  model: string;
  key: string;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function localStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function isSetup(value: unknown): value is AiSetup {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.providerId === "string" &&
    typeof v.providerName === "string" &&
    typeof v.router === "string" &&
    typeof v.model === "string" &&
    typeof v.key === "string" &&
    v.key.trim() !== "" &&
    v.router !== "" &&
    v.model !== ""
  );
}

export function loadSetup(store: Store | null = localStore()): AiSetup | null {
  if (!store) return null;
  try {
    const raw = store.getItem(SETUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isSetup(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser refuses to store it (private mode, quota). */
export function saveSetup(setup: AiSetup, store: Store | null = localStore()): boolean {
  if (!store) return false;
  try {
    store.setItem(SETUP_STORAGE_KEY, JSON.stringify(setup));
  } catch {
    return false;
  }
  notifySetupChanged();
  return true;
}

/** Used by the settings screen (AI-06); sign-out must not call it. */
export function clearSetup(store: Store | null = localStore()): void {
  try {
    store?.removeItem(SETUP_STORAGE_KEY);
  } catch {
    // Nothing to remove if storage is blocked.
  }
  notifySetupChanged();
}

function notifySetupChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SETUP_CHANGED_EVENT));
}

/** Subscribe to changes in this tab and, via `storage`, in other tabs. */
export function subscribeSetup(listener: () => void): () => void {
  window.addEventListener(SETUP_CHANGED_EVENT, listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SETUP_STORAGE_KEY || e.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SETUP_CHANGED_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The stored text, for `useSyncExternalStore` (a string is a stable snapshot). */
export function readSetupRaw(store: Store | null = localStore()): string | null {
  try {
    return store?.getItem(SETUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function parseSetup(raw: string | null): AiSetup | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isSetup(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
