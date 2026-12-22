import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG } from "@/lib/garden-objects";

/**
 * Per-user, per-garden plan preferences in localStorage (`gj:plan:<gardenId>`,
 * R3.3). Writes merge into whatever is stored and keep fields this module does
 * not know about.
 */
export const planPrefsKey = (gardenId: string) => `gj:plan:${gardenId}`;

export interface PlanPrefs {
  /** Veil strength 0..100 chosen by the user; absent = garden/theme default. */
  veil?: number;
  /** Map background on/off; absent = on. */
  background?: boolean;
  /** Show object names on the map (R2.3); absent = off. */
  showNames?: boolean;
  /**
   * Types the user switched off (R3.1). Stored as the hidden set, not the
   * visible one, so a type that appears later is on by default.
   */
  hiddenKinds?: ObjectKind[];
  /** The first-run hint (R2.9) was closed; once true it is never shown again for this garden. */
  hintDismissed?: boolean;
}

/** The derived lawn is the ground of the plan, not a filterable type. */
export function isFilterableKind(k: string): k is ObjectKind {
  return Object.hasOwn(OBJECT_CATALOG, k) && k !== "lawn";
}

function parseObject(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Tolerant: corrupt or hand-edited storage yields defaults, never an exception. */
export function parsePlanPrefs(raw: string | null): PlanPrefs {
  const o = parseObject(raw);
  const prefs: PlanPrefs = {};
  if (typeof o.veil === "number" && Number.isFinite(o.veil)) {
    prefs.veil = Math.round(Math.min(100, Math.max(0, o.veil)));
  }
  if (typeof o.background === "boolean") prefs.background = o.background;
  if (typeof o.showNames === "boolean") prefs.showNames = o.showNames;
  if (typeof o.hintDismissed === "boolean") prefs.hintDismissed = o.hintDismissed;
  if (Array.isArray(o.hiddenKinds)) {
    const kinds = o.hiddenKinds.filter(
      (k): k is ObjectKind => typeof k === "string" && isFilterableKind(k),
    );
    prefs.hiddenKinds = [...new Set(kinds)];
  }
  return prefs;
}

/** Returns the new serialized value; unknown keys of the stored object survive. */
export function mergePlanPrefs(raw: string | null, patch: PlanPrefs): string {
  return JSON.stringify({ ...parseObject(raw), ...patch });
}
