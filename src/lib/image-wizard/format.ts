/** Locale-aware numbers for the wizard copy (decimal comma in lt). */
export const formatMetres = (n: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);

/** Three significant digits: 0.0123 m/px -> "1,23" cm, 5 -> "500" cm. */
export const formatCentimetres = (mpp: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }).format(mpp * 100);

export const formatWhole = (n: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
