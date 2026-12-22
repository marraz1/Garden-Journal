import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import { resolveVeilOpacity } from "@/lib/maps/veil";

/**
 * Translucent `--background` layer over the satellite imagery (R2.2). The
 * imagery is never altered (no CSS filters on the map).
 *
 * Default strength comes from the `--map-veil` CSS variable (0.55 light, 0.35
 * dark), so it follows the theme class with no JS. An explicit `opacity`
 * (0..100) is applied inline and wins in both themes.
 *
 * The bottom MAP_ATTRIBUTION_SAFE_PX is masked out so the veil never tints or
 * covers Google's logo and copyright; this is what puts it "under" them even
 * though they live inside the map's own DOM. Parent must be `relative`.
 */
export function MapVeil({
  opacity,
  attributionSafe = true,
}: {
  opacity?: number;
  /** False when nothing needs to stay unveiled at the bottom (an image plan has no Google attribution). */
  attributionSafe?: boolean;
}) {
  const explicit = resolveVeilOpacity(opacity);
  const mask = attributionSafe
    ? `linear-gradient(to bottom, #000 calc(100% - ${MAP_ATTRIBUTION_SAFE_PX}px), transparent calc(100% - ${MAP_ATTRIBUTION_SAFE_PX}px))`
    : undefined;
  return (
    <div
      aria-hidden
      data-testid="map-veil"
      className="pointer-events-none absolute inset-0 z-[1] bg-background opacity-(--map-veil)"
      style={{
        ...(explicit !== undefined ? { opacity: explicit } : {}),
        maskImage: mask,
        WebkitMaskImage: mask,
      }}
    />
  );
}
