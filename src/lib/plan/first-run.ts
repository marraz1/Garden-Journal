import type { ObjectKind } from "@/db/schema";

/**
 * True when the user has marked nothing yet (R2.9). The derived lawn is written
 * by `syncLawn` when a garden is created, so a brand-new garden already has one
 * row and must still count as empty.
 */
export function isEmptyPlan(objects: ReadonlyArray<{ kind: ObjectKind | string }>): boolean {
  return objects.every((o) => o.kind === "lawn");
}

/** Whether the first-run hint applies: an empty plan, for someone who can edit it. */
export function shouldShowFirstRun(
  objects: ReadonlyArray<{ kind: ObjectKind | string }>,
  canEdit: boolean,
): boolean {
  return canEdit && isEmptyPlan(objects);
}
