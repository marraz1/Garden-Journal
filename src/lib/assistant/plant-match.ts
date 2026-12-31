import { foldText } from "@/lib/catalog-search";

/** A catalogue row as far as matching a typed name needs it. */
export interface CatalogCandidate {
  id: string;
  nameLt: string;
  nameEn: string;
  latinName: string | null;
}

/**
 * Picks the catalogue entry a typed plant name means (AI-17), or null.
 *
 * Only a whole-name match counts (Lithuanian, English or Latin name, ignoring case and accents):
 * "obuolys" is the entry, "obuolys antaninis" is not. When two different entries match, a unique
 * Lithuanian-name match wins; otherwise nothing is linked and the plant is saved under the user's
 * own words. Guessing a link would be worse than a free-form name.
 */
export function pickCatalogMatch(
  name: string,
  rows: readonly CatalogCandidate[],
): CatalogCandidate | null {
  const wanted = foldText(name.trim());
  if (wanted === "") return null;
  const hits = rows.filter((r) =>
    [r.nameLt, r.nameEn, r.latinName].some((n) => n !== null && foldText(n.trim()) === wanted),
  );
  const distinct = [...new Map(hits.map((r) => [r.id, r])).values()];
  if (distinct.length === 1) return distinct[0];
  const byLt = distinct.filter((r) => foldText(r.nameLt.trim()) === wanted);
  return byLt.length === 1 ? byLt[0] : null;
}
