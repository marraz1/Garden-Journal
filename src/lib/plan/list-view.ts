/**
 * Pure logic behind the plan's list view (V2-21, R2.5): search normalisation,
 * grouping by kind (catalog order) and the area summary. No React, no I/O.
 *
 * All the expensive work (search text, areas, sorting) happens once per data
 * change in `buildListItems`; a keystroke only runs `filterItems` (substring
 * checks over precomputed strings) and `groupItems`.
 */
import type { ObjectKind, PlantFamily } from "@/db/schema";
import { OBJECT_CATALOG, OBJECT_KINDS, type ObjectKindDef } from "@/lib/garden-objects";
import { ringArea } from "@/lib/lawn";
import { objectColour } from "@/lib/plan/object-colour";
import type { Geometry } from "@/lib/validation";

/** Extra searchable facts about one object, loaded server-side. */
export interface PlanListInfo {
  /** Species names in the viewer's language, for display and search. */
  species: string[];
  varieties: string[];
  /** Other-language and latin names: search only. */
  terms: string[];
}

/** The slice of a plan object the list needs (structurally a `PlanObject`). */
export interface ListSourceObject {
  id: string;
  kind: ObjectKind;
  name: string | null;
  /** Beds only: the family that colours the bed on the plan. */
  family?: PlantFamily | null;
  geometry: Geometry;
}

export type ListSize =
  | { type: "rect"; w: number; h: number }
  | { type: "area"; m2: number }
  | { type: "crown"; diameter: number }
  | { type: "length"; m: number };

export interface ListItem {
  id: string;
  kind: ObjectKind;
  /** Name, or the kind label when the object is unnamed. */
  title: string;
  /** True when `title` is the kind label (no need to repeat it). */
  unnamed: boolean;
  /** CSS colour, the same one the plan map draws this object in. */
  colour: string;
  /** Species and variety shown under the title. */
  detail: string[];
  size: ListSize | null;
  areaM2: number;
  /** Normalised haystack for `filterItems`. */
  searchText: string;
}

export interface ListGroup {
  kind: ObjectKind;
  items: ListItem[];
  areaM2: number;
}

/** Letters NFD cannot decompose (no combining mark), folded by hand. */
const STROKED_LETTERS: Record<string, string> = { ß: "ss", ł: "l", đ: "d", ø: "o" };

/**
 * Lowercase and strip diacritics so "ąžuolas" matches "azuolas" and "AZUOLAS".
 * NFD splits every Lithuanian letter (ą č ę ė į š ų ū ž) into base + mark.
 */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[ßłđø]/g, (c) => STROKED_LETTERS[c] ?? c)
    .replace(/\s+/g, " ")
    .trim();
}

/** Area in m² of an area geometry; points and lines have none. */
export function geometryAreaM2(g: Geometry): number {
  switch (g.type) {
    case "rect":
      return g.w * g.h;
    case "polygon":
      return ringArea(g.points.map((p) => [p[0], p[1]] as const));
    case "multipolygon":
      return g.polygons.reduce((sum, poly) => {
        const outer = ringArea(poly.outer.map((p) => [p[0], p[1]] as const));
        const holes = poly.holes.reduce(
          (s, h) => s + ringArea(h.map((p) => [p[0], p[1]] as const)),
          0,
        );
        return sum + Math.max(0, outer - holes);
      }, 0);
    default:
      return 0;
  }
}

function lineLengthM(points: readonly (readonly number[])[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

function sizeOf(kind: ObjectKind, g: Geometry, areaM2: number): ListSize | null {
  switch (g.type) {
    case "rect":
      return { type: "rect", w: g.w, h: g.h };
    case "polygon":
    case "multipolygon":
      return { type: "area", m2: areaM2 };
    case "point": {
      const def: ObjectKindDef = OBJECT_CATALOG[kind];
      const r = g.r ?? def.defaultRadius;
      return r ? { type: "crown", diameter: r * 2 } : null;
    }
    case "line":
      return { type: "length", m: lineLengthM(g.points) };
  }
}

const EMPTY_INFO: PlanListInfo = { species: [], varieties: [], terms: [] };

/**
 * One-off preparation per data change. The lawn is derived and has no object
 * page worth opening, so it only appears in the summary, not as a row.
 */
export function buildListItems(
  objects: readonly ListSourceObject[],
  info: Readonly<Record<string, PlanListInfo>>,
  kindLabel: (kind: ObjectKind) => string,
  locale: string,
): ListItem[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const items: ListItem[] = [];
  for (const o of objects) {
    if (o.kind === "lawn") continue;
    const extra = info[o.id] ?? EMPTY_INFO;
    const label = kindLabel(o.kind);
    const name = o.name?.trim() || null;
    const areaM2 = geometryAreaM2(o.geometry);
    const detail = [...new Set([...extra.species, ...extra.varieties])];
    items.push({
      id: o.id,
      kind: o.kind,
      title: name ?? label,
      unnamed: name === null,
      colour: objectColour(o.kind, o.family),
      detail,
      size: sizeOf(o.kind, o.geometry, areaM2),
      areaM2,
      searchText: normalizeSearch(
        [name ?? "", label, ...extra.species, ...extra.varieties, ...extra.terms].join(" "),
      ),
    });
  }
  return items.sort((a, b) => collator.compare(a.title, b.title) || a.id.localeCompare(b.id));
}

/** Every whitespace-separated word must occur (any order); empty query keeps all. */
export function filterItems(items: readonly ListItem[], query: string): ListItem[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => words.every((w) => item.searchText.includes(w)));
}

/** Groups in catalog order; empty groups are omitted. */
export function groupItems(items: readonly ListItem[]): ListGroup[] {
  const byKind = new Map<ObjectKind, ListItem[]>();
  for (const item of items) {
    const list = byKind.get(item.kind);
    if (list) list.push(item);
    else byKind.set(item.kind, [item]);
  }
  return OBJECT_KINDS.flatMap((kind) => {
    const list = byKind.get(kind);
    return list ? [{ kind, items: list, areaM2: list.reduce((s, i) => s + i.areaM2, 0) }] : [];
  });
}

export interface AreaSummary {
  /** Garden boundary area (stored `area_m2`); null for an unknown boundary. */
  gardenM2: number | null;
  /** Area objects (beds, buildings, water ...), lawn excluded. */
  objectsM2: number;
  lawnM2: number;
  /** Rows in the list (lawn excluded). */
  objectCount: number;
}

/**
 * `visibleKinds` (active filters) narrows the object figures; the garden and
 * lawn areas are facts about the whole plot and never change.
 */
export function summarizeAreas(
  objects: readonly ListSourceObject[],
  gardenM2: number | null,
  visibleKinds?: ReadonlySet<ObjectKind> | null,
): AreaSummary {
  let objectsM2 = 0;
  let lawnM2 = 0;
  let objectCount = 0;
  for (const o of objects) {
    if (o.kind === "lawn") {
      lawnM2 += geometryAreaM2(o.geometry);
      continue;
    }
    if (visibleKinds && !visibleKinds.has(o.kind)) continue;
    objectCount++;
    objectsM2 += geometryAreaM2(o.geometry);
  }
  return {
    gardenM2: gardenM2 !== null && Number.isFinite(gardenM2) ? gardenM2 : null,
    objectsM2,
    lawnM2,
    objectCount,
  };
}

const M2_PER_ARE = 100;

/** "3 420" m² and "34,2" ares in the viewer's number format. */
export function formatArea(m2: number, locale: string): { m2: string; ares: string } {
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return { m2: whole.format(m2), ares: one.format(m2 / M2_PER_ARE) };
}

/** Metres for rows: one decimal at most, no trailing ".0". */
export function formatMetres(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}
