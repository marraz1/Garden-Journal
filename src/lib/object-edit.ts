/**
 * Pure rules behind the object edit form (V2-25, R5.5): field parsing, limits,
 * kind-change compatibility and the patch sent to `updateObject`. Shared by the
 * form (inline errors) and the action (the same bounds, enforced server-side).
 */
import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG, OBJECT_KINDS } from "@/lib/garden-objects";
import {
  DIAMETER_MAX_M,
  DIAMETER_MIN_M,
  kindAllowsCatalog,
  kindChangeAllowed,
} from "@/lib/object-input";
import type { GeometryType } from "@/lib/validation";

export const PLANTED_YEAR_MIN = 1900;
export { DIAMETER_MAX_M, DIAMETER_MIN_M };
export const NAME_MAX = 120;
export const VARIETY_MAX = 80;

export type FieldError = "invalid" | "outOfRange" | "tooLong";

/** Newest accepted planting year: this year (the app clock is Europe/Vilnius). */
export function plantedYearMax(todayIso: string): number {
  return Number(todayIso.slice(0, 4));
}

export function plantedYearError(year: number, maxYear: number): FieldError | null {
  if (!Number.isInteger(year)) return "invalid";
  return year < PLANTED_YEAR_MIN || year > maxYear ? "outOfRange" : null;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: FieldError };

/** Blank means "not set" (null). Whole numbers only; no signs, decimals or exponents. */
export function parsePlantedYear(raw: string, maxYear: number): Parsed<number | null> {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  if (!/^\d{1,5}$/.test(s)) return { ok: false, error: "invalid" };
  const year = Number(s);
  const error = plantedYearError(year, maxYear);
  return error ? { ok: false, error } : { ok: true, value: year };
}

export function diameterError(m: number): FieldError | null {
  if (!Number.isFinite(m)) return "invalid";
  return m < DIAMETER_MIN_M || m > DIAMETER_MAX_M ? "outOfRange" : null;
}

/** Accepts "2,5" and "2.5"; blank is null. Rounded to centimetres. */
export function parseDiameter(raw: string): Parsed<number | null> {
  const s = raw.trim().replace(",", ".");
  if (s === "") return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(s)) return { ok: false, error: "invalid" };
  const m = Math.round(Number(s) * 100) / 100;
  const error = diameterError(m);
  return error ? { ok: false, error } : { ok: true, value: m };
}

/** Diameter shown in the field for a stored point radius. */
export function diameterFromRadius(r: number | undefined): string {
  if (!r || r <= 0) return "";
  return String(Math.round(r * 2 * 100) / 100);
}

export const radiusFromDiameter = (m: number) => Math.round((m / 2) * 1000) / 1000;

/* --------------------------------- kinds -------------------------------- */

export type KindStatus =
  /** Selectable. */
  | "current"
  | "ok"
  /** The stored geometry does not fit the kind: needs an area / a point / a line. */
  | "needsArea"
  | "needsPoint"
  | "needsLine"
  /** Beds and lawn cannot be converted either way. */
  | "locked";

export type KindOption = { kind: ObjectKind; status: KindStatus };

export const kindSelectable = (s: KindStatus) => s === "current" || s === "ok";

function incompatibility(geometry: GeometryType, to: ObjectKind): KindStatus {
  const allowed = OBJECT_CATALOG[to].geometry as readonly GeometryType[];
  if (allowed.includes(geometry)) return "ok";
  if (allowed.some((g) => g === "rect" || g === "polygon")) return "needsArea";
  if (allowed.includes("line")) return "needsLine";
  return "needsPoint";
}

/**
 * Every user kind with whether the object may be switched to it. Mirrors the
 * server (`kindChangeAllowed` + the catalog's geometry list); the server stays
 * the authority. Note `rect` is a bed/greenhouse shape, `polygon` the rest of
 * the areas, so a polygon cannot become a bed even though both are "areas".
 */
export function kindOptions(current: ObjectKind, geometry: GeometryType): KindOption[] {
  return OBJECT_KINDS.filter((k) => OBJECT_CATALOG[k].userCreatable || k === current).map(
    (kind) => {
      if (kind === current) return { kind, status: "current" as const };
      if (!kindChangeAllowed(current, kind)) return { kind, status: "locked" as const };
      return { kind, status: incompatibility(geometry, kind) };
    },
  );
}

/* --------------------------------- patch -------------------------------- */

export type EditInitial = {
  kind: ObjectKind;
  name: string | null;
  catalogId: string | null;
  variety: string | null;
  plantedYear: number | null;
  /** Diameter in metres; null when the geometry is not a point. */
  diameterM: number | null;
};

export type EditValues = {
  kind: ObjectKind;
  name: string;
  catalogId: string | null;
  variety: string;
  plantedYear: number | null;
  diameterM: number | null;
};

export type EditPatch = {
  kind?: ObjectKind;
  name?: string | null;
  catalogId?: string | null;
  /** Merged server-side: absent key = unchanged, null = remove the stored value. */
  attributes?: { variety?: string | null; plantedYear?: number | null };
  diameterM?: number;
};

/**
 * Only what changed, so a stale form never overwrites untouched fields. For
 * attributes that means per key: the server merges, so editing the year cannot
 * wipe a variety someone else set meanwhile. Switching to a kind without
 * planting data needs no attribute entry; the server drops them for that kind.
 */
export function buildPatch(initial: EditInitial, values: EditValues): EditPatch {
  const patch: EditPatch = {};
  if (values.kind !== initial.kind) patch.kind = values.kind;
  const name = values.name.trim();
  if (name !== (initial.name ?? "")) patch.name = name === "" ? null : name;
  const planted = kindAllowsCatalog(values.kind);
  if (planted && values.catalogId !== initial.catalogId) patch.catalogId = values.catalogId;
  if (planted) {
    const attributes: NonNullable<EditPatch["attributes"]> = {};
    const variety = values.variety.trim();
    if (variety !== (initial.variety ?? "")) attributes.variety = variety === "" ? null : variety;
    if (values.plantedYear !== initial.plantedYear) attributes.plantedYear = values.plantedYear;
    if (Object.keys(attributes).length > 0) patch.attributes = attributes;
  }
  if (values.diameterM !== null && values.diameterM !== initial.diameterM) {
    patch.diameterM = values.diameterM;
  }
  return patch;
}

export const isEmptyPatch = (p: EditPatch) => Object.keys(p).length === 0;
