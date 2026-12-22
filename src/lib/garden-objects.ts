import {
  Building2,
  Fence,
  Tent,
  Flower2,
  Hexagon,
  Leaf,
  Route,
  Shapes,
  Shrub,
  Sprout,
  TreeDeciduous,
  Waves,
  type LucideIcon,
} from "lucide-react";
import type { ObjectKind } from "@/db/schema";
import { isLocalRingSelfIntersecting } from "@/lib/geo";
import {
  attributeSchemas,
  geometrySchema,
  type Geometry,
  type GeometryType,
} from "@/lib/validation";

/**
 * Single source for what each map object kind looks like and how it is drawn
 * (requirements §4). Typed off the DB enum, so adding a kind to `objectKind`
 * without an entry here is a compile error.
 */

/** How the user marks the kind on the plan. `auto` kinds are never drawn. */
export type MarkingMethod = "tap" | "corners" | "line" | "tapOrCorners" | "auto";
export type ObjectGroup = "primary" | "more" | "auto";

export type ObjectKindDef = {
  icon: LucideIcon;
  /** CSS variable defined in globals.css (light + dark). */
  colorVar: string;
  /** Geometry types the kind may be stored with. */
  geometry: readonly GeometryType[];
  marking: MarkingMethod;
  group: ObjectGroup;
  /** False for kinds derived by the server (lawn). */
  userCreatable: boolean;
  /** Radius in metres for a one-tap point placement; point kinds only. */
  defaultRadius?: number;
  /** Starting attributes for a new object of this kind. */
  defaultAttributes: Record<string, never>;
};

const none = {} as const;

export const OBJECT_CATALOG = {
  bed: {
    icon: Flower2,
    colorVar: "var(--object-bed)",
    geometry: ["rect"],
    marking: "corners",
    group: "primary",
    userCreatable: true,
    defaultAttributes: none,
  },
  tree: {
    icon: TreeDeciduous,
    colorVar: "var(--object-tree)",
    geometry: ["point"],
    marking: "tap",
    group: "primary",
    userCreatable: true,
    defaultRadius: 2,
    defaultAttributes: none,
  },
  bush: {
    icon: Shrub,
    colorVar: "var(--object-bush)",
    geometry: ["point"],
    marking: "tap",
    group: "primary",
    userCreatable: true,
    defaultRadius: 0.75,
    defaultAttributes: none,
  },
  greenhouse: {
    icon: Tent,
    colorVar: "var(--object-greenhouse)",
    geometry: ["rect"],
    marking: "corners",
    group: "primary",
    userCreatable: true,
    defaultAttributes: none,
  },
  building: {
    icon: Building2,
    colorVar: "var(--object-building)",
    geometry: ["polygon"],
    marking: "corners",
    group: "primary",
    userCreatable: true,
    defaultAttributes: none,
  },
  other: {
    icon: Shapes,
    colorVar: "var(--object-other)",
    geometry: ["point", "polygon"],
    marking: "tapOrCorners",
    group: "primary",
    userCreatable: true,
    defaultRadius: 0.5,
    defaultAttributes: none,
  },
  patch: {
    icon: Sprout,
    colorVar: "var(--object-patch)",
    geometry: ["polygon"],
    marking: "corners",
    group: "more",
    userCreatable: true,
    defaultAttributes: none,
  },
  plant: {
    icon: Leaf,
    colorVar: "var(--object-plant)",
    geometry: ["point"],
    marking: "tap",
    group: "more",
    userCreatable: true,
    defaultRadius: 0.25,
    defaultAttributes: none,
  },
  path: {
    icon: Route,
    colorVar: "var(--object-path)",
    geometry: ["line"],
    marking: "line",
    group: "more",
    userCreatable: true,
    defaultAttributes: none,
  },
  hedge: {
    icon: Fence,
    colorVar: "var(--object-hedge)",
    geometry: ["line"],
    marking: "line",
    group: "more",
    userCreatable: true,
    defaultAttributes: none,
  },
  water: {
    icon: Waves,
    colorVar: "var(--object-water)",
    geometry: ["polygon"],
    marking: "corners",
    group: "more",
    userCreatable: true,
    defaultAttributes: none,
  },
  lawn: {
    icon: Hexagon,
    colorVar: "var(--object-lawn)",
    // Derived by the server as boundary minus area objects (can have holes and
    // several pieces), so it is the only kind stored as a multipolygon.
    geometry: ["multipolygon"],
    marking: "auto",
    group: "auto",
    userCreatable: false,
    defaultAttributes: none,
  },
} as const satisfies Record<ObjectKind, ObjectKindDef>;

export const OBJECT_KINDS = Object.keys(OBJECT_CATALOG) as ObjectKind[];

function kindsInGroup(group: ObjectGroup): ObjectKind[] {
  return OBJECT_KINDS.filter((k) => OBJECT_CATALOG[k].group === group);
}

/** Order follows the catalog: the "Ką pažymėti?" sheet shows these first. */
export const PRIMARY_OBJECT_KINDS = kindsInGroup("primary");
/** The "More types" section. */
export const MORE_OBJECT_KINDS = kindsInGroup("more");
/** Kinds a user may create, i.e. everything except the derived lawn. */
export const USER_CREATABLE_KINDS = OBJECT_KINDS.filter((k) => OBJECT_CATALOG[k].userCreatable);

export function isObjectKind(value: unknown): value is ObjectKind {
  return typeof value === "string" && Object.hasOwn(OBJECT_CATALOG, value);
}

export type ObjectInputResult =
  | { success: true; data: { geometry: Geometry; attributes: Record<string, unknown> } }
  /** `error` is a key under `errors.*` in the message catalogs. */
  | { success: false; error: "objectInvalid" };

/**
 * Validates geometry and attributes against the kind. Pure, so the future
 * server action maps a failure straight to `errors.objectInvalid`.
 * `source: "system"` is for server-derived writes (lawn); user input defaults
 * to `"user"` and can never create a lawn.
 */
export function validateObjectInput(
  kind: ObjectKind,
  geometry: unknown,
  attributes: unknown = {},
  source: "user" | "system" = "user",
): ObjectInputResult {
  const fail = { success: false, error: "objectInvalid" } as const;
  if (!isObjectKind(kind)) return fail;
  const def: ObjectKindDef = OBJECT_CATALOG[kind];
  if (source === "user" && !def.userCreatable) return fail;

  const g = geometrySchema.safeParse(geometry);
  if (!g.success || !def.geometry.includes(g.data.type)) return fail;
  // A multipolygon is server-derived (lawn) and never accepted from users.
  if (source === "user" && g.data.type === "multipolygon") return fail;
  // A polygon that crosses or touches itself has no well-defined area (and the
  // lawn cut-out would be wrong), so the server holds the line the editor draws.
  if (
    source === "user" &&
    g.data.type === "polygon" &&
    isLocalRingSelfIntersecting(g.data.points)
  ) {
    return fail;
  }

  const a = attributeSchemas[kind].safeParse(attributes);
  if (!a.success) return fail;

  return { success: true, data: { geometry: g.data, attributes: a.data } };
}
