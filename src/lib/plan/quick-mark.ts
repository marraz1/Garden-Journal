import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG, OBJECT_KINDS } from "@/lib/garden-objects";
import { MAX_BATCH_OBJECTS } from "@/lib/object-input";
import type { PlanObject } from "@/lib/plan/object-layer";
import { COORD_LIMIT_M } from "@/lib/validation";

/**
 * Pure rules of quick mark (V2-18, R4.2): one tap = one point object with the
 * catalog's default size, no form. The session lives in the client (see
 * `use-quick-mark.ts`); everything decidable without React is here.
 */

/** Order of the bottom type bar; any other point kind the catalog gains is appended. */
const PREFERRED_ORDER: readonly ObjectKind[] = ["tree", "bush", "plant", "other"];

/** Kinds a user marks with a single tap: creatable, stored as a point, no corners needed. */
function isTapKind(kind: ObjectKind): boolean {
  const def = OBJECT_CATALOG[kind] as {
    userCreatable: boolean;
    geometry: readonly string[];
    marking: string;
    defaultRadius?: number;
  };
  return (
    def.userCreatable &&
    def.geometry.includes("point") &&
    (def.marking === "tap" || def.marking === "tapOrCorners") &&
    typeof def.defaultRadius === "number"
  );
}

export const QUICK_MARK_KINDS: readonly ObjectKind[] = [
  ...PREFERRED_ORDER.filter(isTapKind),
  ...OBJECT_KINDS.filter((k) => isTapKind(k) && !PREFERRED_ORDER.includes(k)),
];

export function isQuickMarkKind(kind: unknown): kind is ObjectKind {
  return QUICK_MARK_KINDS.includes(kind as ObjectKind);
}

export type MarkStatus = "draft" | "saving" | "saved";

export interface QuickMark {
  /** Client key, stable for the whole session. */
  key: string;
  kind: ObjectKind;
  x: number;
  y: number;
  /** Radius in metres (the catalog default; the diameter is shown on the object page). */
  r: number;
  status: MarkStatus;
  /** Server id once saved. */
  id?: string;
}

const cm = (n: number) => Math.round(n * 100) / 100;

/** A new draft mark, or null when the position is not storable. */
export function newMark(kind: ObjectKind, x: number, y: number, key: string): QuickMark | null {
  if (!isQuickMarkKind(kind)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > COORD_LIMIT_M || Math.abs(y) > COORD_LIMIT_M) return null;
  const r = (OBJECT_CATALOG[kind] as { defaultRadius: number }).defaultRadius;
  return { key, kind, x: cm(x), y: cm(y), r, status: "draft" };
}

/** The `createObjects` item for a mark: default size, no name, no species. */
export function toCreateInput(m: QuickMark) {
  return { kind: m.kind, geometry: { type: "point" as const, x: m.x, y: m.y, r: m.r } };
}

export const TAP_DEBOUNCE_MS = 400;
const TAP_DEBOUNCE_M = 0.3;

/**
 * Google Maps reports a double tap (its zoom gesture) as two clicks; the second
 * must not mark again. Two real marks 30 cm apart within 0.4 s are not a thing.
 */
export function isDuplicateTap(
  prev: { x: number; y: number; at: number } | null,
  next: { x: number; y: number; at: number },
): boolean {
  if (!prev) return false;
  return (
    next.at - prev.at < TAP_DEBOUNCE_MS &&
    Math.hypot(next.x - prev.x, next.y - prev.y) < TAP_DEBOUNCE_M
  );
}

/**
 * Keyboard / no-map placement: the spot nearest the view centre that does not
 * sit on an existing mark, stepping east so repeated presses fan out.
 */
export function freeSpotNear(
  marks: readonly Pick<QuickMark, "x" | "y">[],
  x: number,
  y: number,
  step: number,
): [number, number] {
  let px = x;
  for (let i = 0; i < marks.length + 1; i++) {
    const taken = marks.some((m) => Math.hypot(m.x - px, m.y - y) < step / 2);
    if (!taken) break;
    px += step;
  }
  return [px, y];
}

export const draftsOf = (marks: readonly QuickMark[]) => marks.filter((m) => m.status === "draft");

/** Drafts split into server-sized batches (`MAX_BATCH_OBJECTS` per `createObjects`). */
export function batches<T>(items: readonly T[], size = MAX_BATCH_OBJECTS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * What the plan draws for the session. A saved mark whose server object has
 * arrived in `objects` is dropped so it is never drawn twice.
 */
export function marksAsObjects(
  marks: readonly QuickMark[],
  serverIds: ReadonlySet<string>,
): PlanObject[] {
  return marks
    .filter((m) => !(m.id && serverIds.has(m.id)))
    .map((m) => ({
      id: m.id ?? m.key,
      kind: m.kind,
      name: null,
      family: null,
      geometry: { type: "point", x: m.x, y: m.y, r: m.r },
    }));
}
