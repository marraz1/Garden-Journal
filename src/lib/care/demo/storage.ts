/**
 * Versioned persistence for the demo garden. The only DOM access in the demo
 * folder lives in `browserStorage()`; everything else takes a `DemoStorage`.
 */
import { DEMO_STATE_VERSION, demoEnvelopeSchema, type DemoGarden, type NoticeCode } from "./model";

/** localStorage key. The version suffix is NOT the schema version (that is in the payload). */
export const DEMO_STORAGE_KEY = "garden-journal.demo-garden";

export interface DemoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * `window.localStorage`, or null when it is missing or throws on access
 * (Safari private mode, blocked cookies, sandboxed iframes).
 */
export function browserStorage(): DemoStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = `${DEMO_STORAGE_KEY}.probe`;
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Upgrades an envelope of version N to N+1. Keyed by the FROM version. */
export type Migrations = Record<number, (envelope: Record<string, unknown>) => unknown>;

/** No released shape precedes v1, so there is nothing to migrate yet. */
export const MIGRATIONS: Migrations = {};

export type LoadOutcome =
  | { kind: "loaded"; garden: DemoGarden }
  | { kind: "empty" }
  | { kind: "reset"; notice: Extract<NoticeCode, "storage-corrupt" | "storage-outdated"> };

/**
 * Parses a raw stored string. Never throws: anything that is not a valid,
 * current envelope after migration is a `reset` with a message code.
 */
export function parseStored(
  raw: string | null,
  migrations: Migrations = MIGRATIONS,
  currentVersion: number = DEMO_STATE_VERSION,
): LoadOutcome {
  if (raw === null) return { kind: "empty" };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  let envelope = value as Record<string, unknown>;
  const version = envelope.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  // Written by a newer build (e.g. after a rollback): do not guess.
  if (version > currentVersion) return { kind: "reset", notice: "storage-outdated" };

  for (let v = version; v < currentVersion; v++) {
    const step = migrations[v];
    if (!step) return { kind: "reset", notice: "storage-outdated" };
    try {
      const next = step(envelope);
      if (next === null || typeof next !== "object" || Array.isArray(next)) {
        return { kind: "reset", notice: "storage-corrupt" };
      }
      envelope = { ...(next as Record<string, unknown>), version: v + 1 };
    } catch {
      return { kind: "reset", notice: "storage-corrupt" };
    }
  }

  const parsed = demoEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) return { kind: "reset", notice: "storage-corrupt" };
  return { kind: "loaded", garden: parsed.data.garden };
}

export function serialize(garden: DemoGarden): string {
  return JSON.stringify({ version: DEMO_STATE_VERSION, garden });
}
