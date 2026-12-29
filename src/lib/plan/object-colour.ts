import type { ObjectKind, PlantFamily } from "@/db/schema";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { FAMILY_COLOR_VAR } from "@/lib/plant-families";

/**
 * The one place that decides what colour an object is shown in. A bed takes the
 * colour of its plant family (explicit override or dominant plant, resolved by
 * the loader); everything else, and a bed without a family, takes its kind
 * colour. The plan map and the list view both call this, so a bed can never be
 * one colour on the map and another in the list (#241).
 */
export function objectColour(kind: ObjectKind, family: PlantFamily | null | undefined): string {
  if (kind === "bed" && family) return FAMILY_COLOR_VAR[family];
  return OBJECT_CATALOG[kind].colorVar;
}
