import type { ObjectKind } from "@/db/schema";

/**
 * True when the user has marked nothing yet (R2.9). The derived lawn is written
 * by `syncLawn` when a garden is created, so a brand-new garden already has one
 * row and must still count as empty.
 */
export function isEmptyPlan(objects: ReadonlyArray<{ kind: ObjectKind | string }>): boolean {
  return objects.every((o) => o.kind === "lawn");
}

/**
 * How long after creation a garden still counts as "just created". The hint is for the
 * first visit to a new plan; an empty plan opened weeks later (or an old garden whose
 * objects were all deleted) must not greet the user with "Your plan is ready!".
 * Derived from the existing `gardens.createdAt`, so no schema change or one-shot flag is
 * needed, and it survives every create flow (form, image wizard) and a page reload.
 */
export const FIRST_RUN_WINDOW_MS = 60 * 60 * 1000;

/** True when the garden was created within the first-run window (a future stamp counts as fresh). */
export function isJustCreated(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() < FIRST_RUN_WINDOW_MS;
}

/** Whether the first-run hint applies: a just-created, still-empty plan, for someone who can edit it. */
export function shouldShowFirstRun(
  objects: ReadonlyArray<{ kind: ObjectKind | string }>,
  canEdit: boolean,
  justCreated: boolean,
): boolean {
  return canEdit && justCreated && isEmptyPlan(objects);
}
