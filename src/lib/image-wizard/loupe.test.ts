import { describe, expect, it } from "vitest";
import { imageMatrix } from "@/lib/plan/image-camera";
import { loupeMatrix, pixelToScreen, screenToPixel } from "./loupe";

describe("loupe", () => {
  it("puts the centre pixel in the middle of the circle", () => {
    const m = loupeMatrix([300, 200], 22, 112, 0.05);
    const p = pixelToScreen(m, [300, 200]);
    expect(p.x).toBeCloseTo(56, 6);
    expect(p.y).toBeCloseTo(56, 6);
  });

  it("magnifies 4x two zoom levels in", () => {
    const base = loupeMatrix([0, 0], 20, 112, 0.05).scale;
    expect(loupeMatrix([0, 0], 22, 112, 0.05).scale / base).toBeCloseTo(4, 9);
  });

  it("screen <-> pixel are inverse", () => {
    const m = imageMatrix(
      { cx: 1, cy: 2, zoom: 20 },
      { size: { widthPx: 100, heightPx: 80 }, mpp: 0.1 },
      { width: 300, height: 400 },
    );
    const p = screenToPixel(m, 120, 90);
    const s = pixelToScreen(m, p);
    expect(s.x).toBeCloseTo(120, 9);
    expect(s.y).toBeCloseTo(90, 9);
  });
});
