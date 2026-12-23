/**
 * Pure helpers for the plant catalog type-ahead. No extension or schema change:
 * accent folding is done with Postgres' built-in `translate()` on the column
 * side and the same table applied here to the query, so both sides always agree.
 */

/** Longest query that is searched; the longest catalog name is far shorter. */
export const CATALOG_QUERY_MAX = 60;

/** Letters that do not decompose under NFD. */
const EXTRA_FOLDS: Record<string, string> = { ł: "l", đ: "d", ø: "o", ß: "s", æ: "a", œ: "o" };

/** Lowercase letters with diacritics seen in Lithuanian, Latin and common EU plant names. */
const ACCENTED =
  "ąčęėįšųūžàáâãäåāăćĉċďèéêëēĕěĝğġģĥìíîïīĭıĵķĺļľńņňñòóôõöōŏőŕŗřśŝşťţùúûüũůűŵýÿŷźżłđøßæœ";

/** Lowercases and strips diacritics: "Baklažanas" -> "baklazanas". */
export function foldText(value: string): string {
  let out = "";
  for (const ch of value.toLowerCase().normalize("NFC")) {
    const extra = EXTRA_FOLDS[ch];
    if (extra !== undefined) out += extra;
    else out += ch.normalize("NFD").replace(/\p{M}/gu, "");
  }
  return out;
}

/** `translate(col, FOLD_FROM, FOLD_TO)` arguments; equal length by construction. */
export const FOLD_FROM = [
  ...new Set(
    [...ACCENTED].flatMap((ch) => {
      // Uppercase too: lower() on the column would depend on the database locale.
      const upper = ch.toUpperCase();
      return upper.length === 1 && upper !== ch ? [ch, upper] : [ch];
    }),
  ),
].join("");
export const FOLD_TO = [...FOLD_FROM].map((ch) => foldText(ch)).join("");

/** Escapes LIKE wildcards and the escape character itself (Postgres' default is a backslash). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The folded, length-capped, wildcard-escaped ILIKE pattern for a user query, or
 * null when nothing searchable is left (blank query: list everything).
 */
export function catalogPattern(query: string): string | null {
  const capped = [...query.trim()].slice(0, CATALOG_QUERY_MAX).join("").trim();
  if (capped === "") return null;
  return `%${escapeLike(foldText(capped))}%`;
}
