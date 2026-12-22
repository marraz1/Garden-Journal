/**
 * Per-user, per-garden plan preferences in localStorage (`gj:plan:<gardenId>`,
 * R3.3). The filters story shares this key, so writes merge into whatever is
 * stored and keep fields this module does not know about.
 */
export const planPrefsKey = (gardenId: string) => `gj:plan:${gardenId}`;

export interface PlanPrefs {
  /** Veil strength 0..100 chosen by the user; absent = garden/theme default. */
  veil?: number;
  /** Map background on/off; absent = on. */
  background?: boolean;
  /** Show object names on the map (R2.3); absent = off. */
  showNames?: boolean;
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
  return prefs;
}

/** Returns the new serialized value; unknown keys of the stored object survive. */
export function mergePlanPrefs(raw: string | null, patch: PlanPrefs): string {
  return JSON.stringify({ ...parseObject(raw), ...patch });
}
