/**
 * Static SVG geometry of the plot for wizard step 2: no map, so no extra
 * billed Maps load. Equirectangular projection scaled by cos(latitude) so the
 * shape keeps its proportions at plot size. Pure.
 */
import type { LngLat } from "@/lib/geo";

export interface PlotPreview {
  /** `points` attribute of an SVG polygon. */
  points: string;
  width: number;
  height: number;
}

/**
 * Fits the ring into a `width` x `height` box (with `padding`), centred, y
 * pointing north. Returns null for a degenerate ring (fewer than 3 points or
 * no extent).
 */
export function plotPreview(
  ring: readonly LngLat[] | null,
  width = 320,
  height = 200,
  padding = 16,
): PlotPreview | null {
  if (!ring || ring.length < 3) return null;
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const base = ring[0][0];
  // Unwrap longitudes around the first corner so an antimeridian plot stays contiguous.
  const xs = ring.map((p) => (((p[0] - base + 540) % 360) - 180) * k);
  const ys = ring.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const dx = maxX - minX;
  const dy = maxY - minY;
  if (!(dx > 0) || !(dy > 0)) return null;
  const scale = Math.min((width - 2 * padding) / dx, (height - 2 * padding) / dy);
  const offX = (width - dx * scale) / 2;
  const offY = (height - dy * scale) / 2;
  const points = ring
    .map((_, i) => {
      const x = offX + (xs[i] - minX) * scale;
      const y = offY + (maxY - ys[i]) * scale;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return { points, width, height };
}
