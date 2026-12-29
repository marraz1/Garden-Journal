// UI copy for the static agent site: English (default) and Lithuanian, identical key sets
// (agent/tests/i18n.test.mjs fails when they differ). Every user-facing string goes through t().
//
// The chosen language lives in localStorage, not in module state: the page, the dialog and
// the shell are bundled as separate files and each would otherwise keep its own copy.
import en from "./i18n/en.json" with { type: "json" };
import lt from "./i18n/lt.json" with { type: "json" };

export const LOCALES = ["en", "lt"];
export const DEFAULT_LOCALE = "en";
const DICTIONARIES = { en, lt };
const STORAGE_KEY = "garden-care-agent.lang";

/** Fallback when localStorage is missing or blocked, so the choice still holds for the visit. */
let memory = null;

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The visitor's language: saved choice, else English. */
export function getLocale() {
  let saved = memory;
  try {
    saved = storage()?.getItem(STORAGE_KEY) ?? memory;
  } catch {
    // keep the in-memory value
  }
  return LOCALES.includes(saved) ? saved : DEFAULT_LOCALE;
}

/** Remember the visitor's language. Unknown codes are ignored. */
export function setLocale(locale) {
  if (!LOCALES.includes(locale)) return;
  memory = locale;
  try {
    storage()?.setItem(STORAGE_KEY, locale);
  } catch {
    // private mode: the in-memory value still applies
  }
}

/**
 * Translate a key.
 *
 * :param key: A key present in both dictionaries.
 * :param params: Values for {name} placeholders.
 * :param locale: Override the current language (tests).
 * :return: The text; the key itself when it is unknown, so a gap is visible, not blank.
 */
export function t(key, params = {}, locale = getLocale()) {
  const text = DICTIONARIES[locale]?.[key] ?? DICTIONARIES[DEFAULT_LOCALE][key];
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (whole, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

/** Pick the plural form of `${base}.one|few|other` for a count in the current language. */
export function plural(base, count, params = {}, locale = getLocale()) {
  const category = new Intl.PluralRules(locale).select(count);
  const form = ["one", "few"].includes(category) ? category : "other";
  return t(`${base}.${form}`, { count, ...params }, locale);
}

/** A yyyy-MM-dd date in the visitor's language. Date-only: no time zone shifts it. */
export function formatDate(isoDate, locale = getLocale(), options = {}) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...options,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const dictionaries = DICTIONARIES;
