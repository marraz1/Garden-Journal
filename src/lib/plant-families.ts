import type { PlantFamily } from "@/db/schema";

/**
 * Bed colours come from the plant family growing in them. Tailwind cannot
 * generate class names from runtime values, so beds read the CSS variable
 * directly through an inline style.
 */
export const FAMILY_COLOR_VAR: Record<PlantFamily, string> = {
  leafy: "var(--family-leafy)",
  nightshade: "var(--family-nightshade)",
  root: "var(--family-root)",
  legume: "var(--family-legume)",
  brassica: "var(--family-brassica)",
  allium: "var(--family-allium)",
  cucurbit: "var(--family-cucurbit)",
  herb: "var(--family-herb)",
  berry: "var(--family-berry)",
  other: "var(--family-other)",
};

export const FAMILY_MESSAGE_KEY: Record<PlantFamily, string> = {
  leafy: "familyLeafy",
  nightshade: "familyNightshade",
  root: "familyRoot",
  legume: "familyLegume",
  brassica: "familyBrassica",
  allium: "familyAllium",
  cucurbit: "familyCucurbit",
  herb: "familyHerb",
  berry: "familyBerry",
  other: "familyOther",
};

export const PLANT_FAMILIES = Object.keys(FAMILY_COLOR_VAR) as PlantFamily[];

/** The most common plant family in a bed (first seen wins a tie), `other` when empty. */
export function dominantFamily(families: readonly PlantFamily[]): PlantFamily {
  if (families.length === 0) return "other";
  const tally = new Map<PlantFamily, number>();
  for (const family of families) tally.set(family, (tally.get(family) ?? 0) + 1);
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
