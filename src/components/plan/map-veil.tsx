import { resolveVeilOpacity } from "@/lib/maps/veil";

/**
 * Translucent `--background` layer over the plan picture (R2.2). The picture
 * is never altered (no CSS filters).
 *
 * Default strength comes from the `--map-veil` CSS variable (0.55 light, 0.35
 * dark), so it follows the theme class with no JS. An explicit `opacity`
 * (0..100) is applied inline and wins in both themes. Parent must be `relative`.
 */
export function MapVeil({ opacity }: { opacity?: number }) {
  const explicit = resolveVeilOpacity(opacity);
  return (
    <div
      aria-hidden
      data-testid="map-veil"
      className="pointer-events-none absolute inset-0 z-[1] bg-background opacity-(--map-veil)"
      style={explicit !== undefined ? { opacity: explicit } : undefined}
    />
  );
}
