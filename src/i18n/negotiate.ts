import { hasLocale } from "next-intl";
import { routing, type Locale } from "./routing";

// Cap before parsing: the header is attacker-controlled and only the first few
// entries can matter.
const MAX_HEADER_LENGTH = 512;

/**
 * Picks a supported locale from untrusted request input. Order: a valid
 * `NEXT_LOCALE` cookie, then `Accept-Language` (q-values honoured, primary
 * subtag matched, unknown tags ignored), then the default locale. Only a value
 * from `routing.locales` is ever returned, never the raw input.
 */
export function negotiateLocale(
  cookie: string | null | undefined,
  acceptLanguage: string | null | undefined,
): Locale {
  if (hasLocale(routing.locales, cookie)) return cookie;
  if (!acceptLanguage) return routing.defaultLocale;

  const candidates = acceptLanguage
    .slice(0, MAX_HEADER_LENGTH)
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => /^\s*q\s*=\s*(.*)$/i.exec(p)?.[1]).find((v) => v !== undefined);
      // A malformed weight (NaN) is dropped by the filter below.
      const weight = q === undefined ? 1 : /^\d(\.\d{0,3})?$/.test(q.trim()) ? Number(q) : NaN;
      return { primary: tag.trim().toLowerCase().split("-")[0], weight, index };
    })
    .filter((c) => Number.isFinite(c.weight) && c.weight > 0 && c.weight <= 1)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);

  for (const { primary } of candidates) {
    if (hasLocale(routing.locales, primary)) return primary;
  }
  return routing.defaultLocale;
}
