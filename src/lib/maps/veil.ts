/**
 * Default veil strength per theme (R2.2). The values live in CSS
 * (`--map-veil` in :root / .dark in globals.css) so the theme switch needs no
 * JS state and no hydration workaround; a test keeps both in sync.
 */
export const VEIL_DEFAULT_LIGHT = 55;
export const VEIL_DEFAULT_DARK = 35;

/**
 * Inline opacity (0..1) for an explicit veil strength in percent (clamped to
 * 0..100), or undefined when the caller gave none, meaning "use the
 * theme default from CSS".
 */
export function resolveVeilOpacity(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.min(100, Math.max(0, value)) / 100;
}
