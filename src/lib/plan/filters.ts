import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { isFilterableKind } from "@/lib/plan/prefs";

/** Objects per filterable type present in the garden (R3.1); the lawn has no chip. */
export type KindCounts = Partial<Record<ObjectKind, number>>;

export function countKinds(objects: readonly { kind: ObjectKind }[]): KindCounts {
  const counts: KindCounts = {};
  for (const o of objects) {
    if (!isFilterableKind(o.kind)) continue;
    counts[o.kind] = (counts[o.kind] ?? 0) + 1;
  }
  return counts;
}

/** Chip order follows the catalog so it is stable between visits and locales. */
export function chipKinds(counts: KindCounts): ObjectKind[] {
  return (Object.keys(OBJECT_CATALOG) as ObjectKind[]).filter((k) => (counts[k] ?? 0) > 0);
}

/**
 * Kinds to draw, or null when every type is on (the common case, which lets
 * consumers skip filtering). The lawn is never in `hidden`, so it always stays.
 */
export function visibleKindSet(hidden: readonly ObjectKind[]): ReadonlySet<ObjectKind> | null {
  if (hidden.length === 0) return null;
  const off = new Set(hidden);
  return new Set((Object.keys(OBJECT_CATALOG) as ObjectKind[]).filter((k) => !off.has(k)));
}

export function toggleHidden(hidden: readonly ObjectKind[], kind: ObjectKind): ObjectKind[] {
  return hidden.includes(kind) ? hidden.filter((k) => k !== kind) : [...hidden, kind];
}
