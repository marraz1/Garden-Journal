/**
 * Rule lookup helpers for the plan engine. Pure: operate on an in-memory
 * `CareRuleSet` so the browser bundle and tests can supply the data.
 */
import {
  normalizeVarietyName,
  type CareRule,
  type CareRuleSet,
  type SpeciesRuleFile,
  type VarietiesFile,
} from "./schema";

/** Engine-level marker for a cultivar that has no entry in the variety mapping. */
export const UNMAPPED = "unmapped" as const;

/** `(species, variety) => variety group id | "unmapped"`. Supplied by the caller (AW-14 data). */
export type VarietyResolver = (species: string, variety: string | null) => string;

/** First file wins if a species appears twice (the schema rejects duplicates anyway). */
export function indexBySpecies(ruleSet: CareRuleSet): Map<string, SpeciesRuleFile> {
  const index = new Map<string, SpeciesRuleFile>();
  for (const file of ruleSet) {
    if (!index.has(file.species)) index.set(file.species, file);
  }
  return index;
}

export function rulesForSpecies(ruleSet: CareRuleSet, species: string): CareRule[] {
  return indexBySpecies(ruleSet).get(species)?.rules ?? [];
}

/** True when the rule covers the group: `["*"]` covers everything, including unmapped. */
export function ruleAppliesToGroup(rule: CareRule, group: string): boolean {
  const groups = rule.appliesTo.varietyGroups;
  return groups.includes("*") || groups.includes(group);
}

/** Rules for a species and variety group whose (unshifted) window touches `month` (1-12). */
export function rulesForSpeciesGroupMonth(
  ruleSet: CareRuleSet,
  species: string,
  group: string,
  month: number,
): CareRule[] {
  return rulesForSpecies(ruleSet, species).filter((rule) => {
    if (!ruleAppliesToGroup(rule, group)) return false;
    const from = Number(rule.window.from.slice(0, 2));
    const to = Number(rule.window.to.slice(0, 2));
    return from <= month && month <= to;
  });
}

/**
 * Builds a resolver from `data/varieties.json`. Names and aliases match after
 * case/diacritic/whitespace normalisation, per species.
 */
export function createVarietyResolver(varieties: VarietiesFile): VarietyResolver {
  const byKey = new Map<string, string>();
  for (const entry of varieties.varieties) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = `${entry.species}:${normalizeVarietyName(label)}`;
      if (!byKey.has(key)) byKey.set(key, entry.group);
    }
  }
  return (species, variety) =>
    variety === null
      ? UNMAPPED
      : (byKey.get(`${species}:${normalizeVarietyName(variety)}`) ?? UNMAPPED);
}
