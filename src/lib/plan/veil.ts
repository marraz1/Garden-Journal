import { VEIL_DEFAULT_DARK, VEIL_DEFAULT_LIGHT } from "@/lib/maps/veil";

/**
 * Which veil strength the plan shows.
 *
 * Order: the user's own slider choice, then a garden-specific `map_veil`, then
 * the theme default (55 light / 35 dark, from CSS). A garden value equal to the
 * column default (55) or null is "not customised", so dark mode still gets 35.
 *
 * `explicit` is what to pass to the map layer: undefined means "let the CSS
 * variable decide", which avoids a flash when the theme resolves on the client.
 */
export function resolveVeil(input: {
  stored: number | undefined;
  garden: number | null | undefined;
  dark: boolean;
}): { value: number; explicit: number | undefined } {
  const themeDefault = input.dark ? VEIL_DEFAULT_DARK : VEIL_DEFAULT_LIGHT;
  if (input.stored !== undefined) return { value: input.stored, explicit: input.stored };
  const g = input.garden;
  if (g !== null && g !== undefined && Number.isFinite(g) && g !== VEIL_DEFAULT_LIGHT) {
    const v = Math.round(Math.min(100, Math.max(0, g)));
    return { value: v, explicit: v };
  }
  return { value: themeDefault, explicit: undefined };
}
