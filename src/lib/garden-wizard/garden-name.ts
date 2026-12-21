/**
 * Suggests a garden name from the address picked in wizard step 1a (R1.7) and
 * validates what the user types. Pure: no React, no I/O.
 *
 * The suggestion is deliberately conservative. Lithuanian needs the street in
 * the locative ("Sodų g. 12" -> "Sodų gatvėje"); that is only attempted for
 * street types we know, otherwise the plain address text is used. A wrong
 * declension would look worse than none, and the user can edit the name.
 */
import { gardenNameSchema, GARDEN_NAME_MAX } from "@/lib/garden-boundary";

/** Street type (lower case, no dot) -> locative singular. */
const LT_LOCATIVE: Readonly<Record<string, string>> = {
  g: "gatvėje",
  gatvė: "gatvėje",
  pr: "prospekte",
  prospektas: "prospekte",
  al: "alėjoje",
  alėja: "alėjoje",
  skg: "skersgatvyje",
  skersgatvis: "skersgatvyje",
  aklg: "akligatvyje",
  akligatvis: "akligatvyje",
  pl: "plente",
  plentas: "plente",
  kel: "kelyje",
  kelias: "kelyje",
  a: "aikštėje",
  aikštė: "aikštėje",
  krantinė: "krantinėje",
};

export type NameSuggestion =
  /** A street was recognised. `locative` is set for Lithuanian ("Sodų gatvėje"). */
  | { kind: "street"; stem: string; typeToken: string; locative: string | null }
  /** No street type recognised: the first address segment, as written. */
  | { kind: "place"; text: string }
  | null;

/** House-number tokens after the street type start with a digit ("12", "12A", "12-3"). */
const startsWithDigit = /^\d/;

function parseStreet(segment: string): NameSuggestion {
  const tokens = segment.split(/\s+/).filter(Boolean);
  for (let i = 1; i < tokens.length; i++) {
    const key = tokens[i].replace(/\.$/, "").toLocaleLowerCase("lt");
    const locative = LT_LOCATIVE[key];
    if (!locative) continue;
    const rest = tokens.slice(i + 1);
    if (rest.length > 0 && !startsWithDigit.test(rest[0])) continue;
    const stem = tokens.slice(0, i).join(" ");
    if (!/\p{L}/u.test(stem)) continue;
    return { kind: "street", stem, typeToken: tokens[i], locative };
  }
  return null;
}

export function suggestFromAddress(address: string | null | undefined): NameSuggestion {
  if (!address) return null;
  // Google's formatted address: "Sodų g. 12, Pavyzdžių k., Lietuva". The first
  // segment is the street or the place; later ones are too coarse for a name.
  const first = address.split(",")[0]?.replace(/\s+/g, " ").trim() ?? "";
  if (!/\p{L}/u.test(first)) return null;
  return parseStreet(first) ?? { kind: "place", text: first };
}

/** Name length limit shared with the server, counted in UTF-16 units like Zod's `max`. */
export function clipName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= GARDEN_NAME_MAX) return trimmed;
  // Do not cut a surrogate pair in half.
  let end = GARDEN_NAME_MAX;
  const code = trimmed.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return trimmed.slice(0, end).trim();
}

export type GardenNameError = "required" | "tooLong";

/** Same rules as the server (`gardenNameSchema`); `null` means valid. */
export function validateGardenName(name: string): GardenNameError | null {
  const r = gardenNameSchema.safeParse(name);
  if (r.success) return null;
  return r.error.issues[0]?.message === "tooLong" ? "tooLong" : "required";
}
