import type { MemberRole, ObjectKind } from "@/db/schema";
import { MORE_OBJECT_KINDS, OBJECT_CATALOG, PRIMARY_OBJECT_KINDS } from "@/lib/garden-objects";
import { can } from "@/lib/permissions";

/**
 * - `hidden`: no "+" at all (viewer, or no garden selected).
 * - `legacy`: V1 garden without a drawn boundary: the old three-action menu.
 * - `mark`: on the V2 plan: "What to mark?" with the type chips first.
 * - `add`: elsewhere in a V2 garden: task, entry, "new object on plan".
 */
export type AddSheetMode = "hidden" | "legacy" | "mark" | "add";

export const ADD_TASK_HREF = "/tasks?new=1";
export const ADD_ENTRY_HREF = "/progress?new=1";
/** V1 gardens have no map objects; their "new bed" lives on the grid plan. */
export const ADD_LEGACY_BED_HREF = "/plan?new=1";

export function isPlanPath(pathname: string): boolean {
  return pathname === "/plan" || pathname.startsWith("/plan/");
}

export function resolveAddSheetMode(input: {
  role: MemberRole | null;
  hasMap: boolean;
  pathname: string;
}): AddSheetMode {
  if (!input.role || !can(input.role, "editContent")) return "hidden";
  if (!input.hasMap) return "legacy";
  return isPlanPath(input.pathname) ? "mark" : "add";
}

export interface AddSheetTypes {
  primary: ObjectKind[];
  more: ObjectKind[];
}

/** Generated from the catalog so a new kind appears here without a code change. */
export function addSheetTypes(): AddSheetTypes {
  const creatable = (k: ObjectKind) => OBJECT_CATALOG[k].userCreatable;
  return {
    primary: PRIMARY_OBJECT_KINDS.filter(creatable),
    more: MORE_OBJECT_KINDS.filter(creatable),
  };
}
