import { describe, expect, it } from "vitest";
import { buildOverviewSketch } from "@/lib/home";
import { toLngLat } from "@/lib/geo";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { boundaryToLocal, buildSketch } from "@/lib/object-page";

// IMG-07 AC5: the home overview and object page mini-maps are static SVG
// sketches in metres from boundary and origin; they must work with origin 0/0.
const corners: [number, number][] = [
  [-40, -30],
  [40, -30],
  [40, 30],
  [-40, 30],
];
const ring = [...corners, corners[0]].map((p) => toLngLat(p, IMAGE_GARDEN_ORIGIN));
const boundary = { coordinates: [ring.map(([lng, lat]) => [lng, lat])] };

describe("mini-maps of an image garden (origin 0/0)", () => {
  it("origin 0/0 is a real origin, not 'missing': the boundary converts to metres", () => {
    const local = boundaryToLocal(boundary, { lat: 0, lng: 0 })!;
    expect(local).toHaveLength(5);
    local.slice(0, 4).forEach((p, i) => {
      expect(p[0]).toBeCloseTo(corners[i][0], 2);
      expect(p[1]).toBeCloseTo(corners[i][1], 2);
    });
  });

  it("the home overview sketch frames the image boundary and the objects", () => {
    const sketch = buildOverviewSketch({
      boundary: boundaryToLocal(boundary, { lat: 0, lng: 0 }),
      objects: [
        {
          id: "t1",
          kind: "tree",
          name: "Obelis",
          geometry: { type: "point", x: -20, y: 10, r: 1 },
        },
        {
          id: "b1",
          kind: "bed",
          name: "Morkos",
          geometry: { type: "rect", x: 10, y: -5, w: 3, h: 1, rot: 0 },
        },
      ] as never,
    });
    expect(sketch).not.toBeNull();
    expect(JSON.stringify(sketch)).not.toContain("NaN");
  });

  it("the object page sketch shows the object inside the image boundary", () => {
    const sketch = buildSketch({
      object: { type: "point", x: -20, y: 10, r: 1 },
      boundary: boundaryToLocal(boundary, { lat: 0, lng: 0 }),
      others: [{ type: "rect", x: 10, y: -5, w: 3, h: 1, rot: 0 }],
    });
    const text = JSON.stringify(sketch);
    expect(text).not.toContain("NaN");
    expect(text).not.toContain("Infinity");
    expect(sketch.boundary).not.toBeNull();
    expect(sketch.highlight.circle).not.toBeNull();
    expect(sketch.context).toHaveLength(1);
    // The view box spans the 80 x 60 m image boundary, not a fallback.
    const [, , w, hh] = sketch.viewBox.split(" ").map(Number);
    expect(w).toBeGreaterThanOrEqual(80);
    expect(hh).toBeGreaterThanOrEqual(60);
  });
});
