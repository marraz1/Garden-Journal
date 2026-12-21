import { describe, expect, it } from "vitest";
import { plotPreview } from "./plot-preview";

const ring: [number, number][] = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
  [25.28, 54.6802],
];

const pts = (s: string) => s.split(" ").map((p) => p.split(",").map(Number));

describe("plotPreview", () => {
  it("fits inside the padded box, north up", () => {
    const r = plotPreview(ring, 320, 200, 16)!;
    const p = pts(r.points);
    expect(p).toHaveLength(4);
    for (const [x, y] of p) {
      expect(x).toBeGreaterThanOrEqual(16 - 0.1);
      expect(x).toBeLessThanOrEqual(304.1);
      expect(y).toBeGreaterThanOrEqual(16 - 0.1);
      expect(y).toBeLessThanOrEqual(184.1);
    }
    // first corner is south-west: left and lower than the north-west one
    expect(p[0][1]).toBeGreaterThan(p[3][1]);
    expect(p[0][0]).toBeLessThan(p[1][0]);
  });
  it("keeps proportions (lng shrinks with cos(lat))", () => {
    const p = pts(plotPreview(ring)!.points);
    const w = p[1][0] - p[0][0];
    const h = p[0][1] - p[3][1];
    // 0.0002 deg lng * cos(54.68 deg) ~ 0.000116 vs 0.0002 deg lat
    expect(w / h).toBeCloseTo(Math.cos((54.68 * Math.PI) / 180), 1);
  });
  it("handles an antimeridian plot", () => {
    const r = plotPreview(
      [
        [179.9999, 10],
        [-179.9999, 10],
        [-179.9999, 10.0002],
        [179.9999, 10.0002],
      ],
      320,
      200,
      16,
    )!;
    const xs = pts(r.points).map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(300);
  });
  it("returns null for degenerate rings", () => {
    expect(plotPreview(null)).toBeNull();
    expect(plotPreview(ring.slice(0, 2))).toBeNull();
    expect(
      plotPreview([
        [1, 1],
        [2, 1],
        [3, 1],
      ]),
    ).toBeNull();
  });
});
