/**
 * Day + month label for a date-only string. Lithuanian needs the full month
 * name in the genitive ("gegužės 10 d."); its numeric short form reads "05-10".
 * English keeps the short month ("May 10").
 */
export function formatCareDate(iso: string, locale: string, withYear = false): string {
  return new Intl.DateTimeFormat(locale, {
    ...(withYear ? { year: "numeric" } : {}),
    day: "numeric",
    month: locale.startsWith("lt") ? "long" : "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}
