import type { ObjectKind } from "@/db/schema";
import { isObjectKind, OBJECT_CATALOG } from "@/lib/garden-objects";

/**
 * The hand-off from the Add sheet to the plan (V2-17 -> V2-18/V2-19).
 *
 * The sheet navigates to `/plan?add=<kind>`. The URL is the contract because it
 * survives the navigation from Home/Tasks/Progress, a reload and the locale
 * switch, and needs no shared client state between route segments.
 *
 * Consumers (quick mark, draw area/line) read it with `usePendingAdd()`, act on
 * `pending.kind` (its `OBJECT_CATALOG[kind].marking` says how to mark it) and
 * call `clear()` once the intent is consumed or cancelled so a reload does not
 * re-arm it.
 */
export const PENDING_ADD_PARAM = "add";

export interface PendingAdd {
  /** A kind the user may create; never the derived `lawn`. */
  kind: ObjectKind;
}

/** Tolerant: anything that is not a user-creatable kind is "nothing armed". */
export function parsePendingAdd(raw: string | null | undefined): PendingAdd | null {
  if (!isObjectKind(raw) || !OBJECT_CATALOG[raw].userCreatable) return null;
  return { kind: raw };
}

/** Locale-less app path (the i18n router adds the prefix). */
export function pendingAddHref(kind: ObjectKind): string {
  return `/plan?${PENDING_ADD_PARAM}=${kind}`;
}

/** The query string (no leading `?`) with the pending intent removed, other params kept. */
export function withoutPendingAdd(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(PENDING_ADD_PARAM);
  return params.toString();
}
