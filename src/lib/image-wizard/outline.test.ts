import { describe, expect, it } from "vitest";
import { computeBoundary } from "@/lib/garden-boundary";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import {
  assessImageOutline,
  clampPixel,
  lngLatToRingPx,
  MAX_CORNERS,
  outlineTone,
  ringPxToLngLat,
  seedRingPx,
} from "./outline";
import { atOutline, run } from "./fixtures";
import { outlineOf } from "./state";

const size = { widthPx: 1000, heightPx: 800 };

describe("outline (AC3)", () => {
  it("clamps corners into the picture", () => {
    expect(clampPixel([-5, 900], size)).toEqual([0, 800]);
    expect(clampPixel([Number.NaN, 10], size)).toEqual([500, 10]);
  });

  it("the reducer keeps a dragged-out corner on the edge, still valid", () => {
    const s = run(
      [
        {
          type: "ring",
          ring: [
            [-50, -50],
            [1100, -50],
            [1100, 900],
            [-50, 900],
          ],
        },
      ],
      atOutline(),
    );
    expect(s.ringPx).toEqual([
      [0, 0],
      [1000, 0],
      [1000, 800],
      [0, 800],
    ]);
    expect(outlineOf(s)?.status).toBe("ok");
  });

  it("reports area and perimeter from the server's own validator", () => {
    const ring: [number, number][] = [
      [250, 200],
      [750, 200],
      [750, 600],
      [250, 600],
    ]; // 25 m x 20 m
    const a = assessImageOutline(ring, size, 0.05);
    expect(a.status).toBe("ok");
    if (a.status !== "ok") return;
    expect(a.perimeterM).toBeCloseTo(90, 3);
    const server = computeBoundary(
      { type: "Polygon", coordinates: [ringPxToLngLat(ring, size, 0.05).map((p) => [p[0], p[1]])] },
      IMAGE_GARDEN_ORIGIN,
    );
    expect(server.ok && Number(server.areaM2)).toBeCloseTo(a.areaM2, 2);
    expect(a.areaM2).toBeCloseTo(500, 0);
  });

  it("rejects a vertex outside the picture with ringOutsideImage", () => {
    expect(
      assessImageOutline(
        [
          [10, 10],
          [1100, 10],
          [500, 500],
        ],
        size,
        0.05,
      ),
    ).toEqual({
      status: "error",
      error: "ringOutsideImage",
    });
  });

  it("flags a ring around a whole large frame as too large (1000 ha)", () => {
    const big = { widthPx: 6000, heightPx: 6000 };
    const ring: [number, number][] = [
      [0, 0],
      [6000, 0],
      [6000, 6000],
      [0, 6000],
    ];
    expect(assessImageOutline(ring, big, 0.8)).toEqual({
      status: "error",
      error: "boundaryTooLarge",
    });
  });

  it("the seed outline is valid even on a huge frame", () => {
    const big = { widthPx: 6000, heightPx: 6000 };
    expect(assessImageOutline(seedRingPx(big, 0.8), big, 0.8).status).toBe("ok");
    expect(assessImageOutline(seedRingPx(size, 0.05), size, 0.05).status).toBe("ok");
  });

  it("handles none, too small, crossing and too many corners", () => {
    expect(assessImageOutline(null, size, 0.05).status).toBe("none");
    expect(
      assessImageOutline(
        [
          [10, 10],
          [11, 10],
          [11, 11],
        ],
        size,
        0.05,
      ),
    ).toMatchObject({ error: "boundaryTooSmall" });
    const many = Array.from({ length: MAX_CORNERS + 1 }, (_, i): [number, number] => [i, i % 2]);
    expect(assessImageOutline(many, size, 0.05)).toMatchObject({ error: "boundaryInvalid" });
  });

  it("pixel <-> lng/lat round-trips", () => {
    const px: [number, number][] = [
      [0, 0],
      [1000, 800],
      [123.4, 567.8],
    ];
    const back = lngLatToRingPx(ringPxToLngLat(px, size, 0.05), size, 0.05);
    back.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(px[i][0], 6);
      expect(p[1]).toBeCloseTo(px[i][1], 6);
    });
  });
});

describe("seed outline (D-3)", () => {
  const valid = (w: number, h: number, mpp: number) =>
    assessImageOutline(
      seedRingPx({ widthPx: w, heightPx: h }, mpp),
      { widthPx: w, heightPx: h },
      mpp,
    ).status;

  it("is valid on small frames, at the area cap and across a size sweep", () => {
    expect(valid(64, 64, 0.02)).toBe("ok"); // 1.64 m2 frame: whole frame
    expect(valid(100, 100, 0.02)).toBe("ok"); // 4 m2 frame: grown to 2 m2
    expect(valid(64, 64, 0.05)).toBe("ok");
    expect(valid(6000, 6000, 0.8)).toBe("ok"); // 23 km2 frame: shrunk under the cap
    expect(valid(5000, 5000, 1)).toBe("ok");
    for (const [w, h, mpp] of [
      [64, 6000, 0.8],
      [6000, 64, 0.8],
      [1000, 800, 0.0015],
      [300, 200, 0.01],
    ]) {
      const frame = w * h * mpp * mpp;
      if (frame >= 1) expect(valid(w, h, mpp), `${w}x${h}@${mpp}`).toBe("ok");
    }
  });

  it("stays inside the picture and degrades without throwing when no valid outline exists", () => {
    // 1000 x 800 px at 0.001 m/px is 0.8 m2 in total: nothing valid fits.
    const size0 = { widthPx: 1000, heightPx: 800 };
    const ring = seedRingPx(size0, 0.001);
    expect(ring).toHaveLength(4);
    expect(assessImageOutline(ring, size0, 0.001)).toMatchObject({ error: "boundaryTooSmall" });
    for (const p of ring) {
      expect(p[0]).toBeGreaterThanOrEqual(0);
      expect(p[0]).toBeLessThanOrEqual(1000);
    }
    expect(() => seedRingPx({ widthPx: 0, heightPx: 0 }, Number.NaN)).not.toThrow();
  });
});

describe("outlineTone", () => {
  it("recolours a crossing but not a too-small outline", () => {
    expect(outlineTone(null)).toBe("default");
    expect(outlineTone("boundaryTooSmall")).toBe("default");
    expect(outlineTone("boundaryInvalid")).toBe("invalid");
    expect(outlineTone("ringOutsideImage")).toBe("invalid");
  });
});
