import { describe, expect, it } from "vitest";
import { computeBoundary } from "@/lib/garden-boundary";
import type { LngLat } from "@/lib/geo";
import { assessBoundary, canContinue, formatMetrics, MAX_CORNERS } from "./boundary-metrics";

const SQUARE: LngLat[] = [
  [25.0, 54.0],
  [25.001, 54.0],
  [25.001, 54.001],
  [25.0, 54.001],
];
const BOWTIE: LngLat[] = [
  [25.0, 54.0],
  [25.001, 54.001],
  [25.001, 54.0],
  [25.0, 54.001],
];

describe("assessBoundary", () => {
  it("is none without a ring", () => {
    expect(assessBoundary(null).status).toBe("none");
    expect(assessBoundary([]).status).toBe("none");
  });

  it("reports area, perimeter and corners for a valid ring", () => {
    const a = assessBoundary(SQUARE);
    if (a.status !== "ok") throw new Error("expected ok");
    expect(a.corners).toBe(4);
    expect(a.areaM2).toBeGreaterThan(5000);
    expect(a.perimeterM).toBeGreaterThan(300);
    expect(a.atLimit).toBe(false);
  });

  it("area matches what the server stores within 1 % (same computeBoundary path)", () => {
    const a = assessBoundary(SQUARE);
    const server = computeBoundary({
      type: "Polygon",
      coordinates: [[...SQUARE.map((p) => [p[0], p[1]] as [number, number]), [25.0, 54.0]]],
    });
    if (a.status !== "ok" || !server.ok) throw new Error("expected ok");
    expect(Math.abs(a.areaM2 - Number(server.areaM2)) / Number(server.areaM2)).toBeLessThan(0.01);
    expect(Math.abs(a.areaM2 - Number(server.areaM2))).toBeLessThan(0.01);
  });

  it("flags a crossing outline as invalid and fixing it as ok", () => {
    expect(assessBoundary(BOWTIE).status).toBe("invalid");
    expect(canContinue(BOWTIE)).toBe(false);
    expect(canContinue(SQUARE)).toBe(true);
  });

  it("flags a sub-minimum area as tooSmall", () => {
    const tiny: LngLat[] = [
      [25.0, 54.0],
      [25.0000001, 54.0],
      [25.0000001, 54.0000001],
    ];
    expect(assessBoundary(tiny).status).toBe("tooSmall");
    expect(assessBoundary(SQUARE.slice(0, 2)).status).toBe("tooSmall");
  });

  it("caps corners at the server limit", () => {
    const ring = (n: number): LngLat[] =>
      Array.from({ length: n }, (_, i): LngLat => {
        const a = (2 * Math.PI * i) / n;
        return [25 + 0.001 * Math.cos(a), 54 + 0.001 * Math.sin(a)];
      });
    const at = assessBoundary(ring(MAX_CORNERS));
    expect(at.status).toBe("ok");
    if (at.status === "ok") expect(at.atLimit).toBe(true);
    expect(assessBoundary(ring(MAX_CORNERS + 1)).status).toBe("invalid");
  });
});

describe("formatMetrics", () => {
  const m = { areaM2: 3420.4, perimeterM: 248.3, corners: 7 };
  it("uses a decimal comma in lt", () => {
    const f = formatMetrics(m, "lt");
    expect(f.ares).toBe("34,2");
    expect(f.areaM2.replace(/\s/g, "")).toBe("3420");
    expect(f.perimeterM).toBe("248");
  });
  it("derives ares from the rounded m², so the two figures agree", () => {
    const f = formatMetrics({ areaM2: 9994.9, perimeterM: 400, corners: 4 }, "en");
    expect(f.areaM2).toBe("9,995");
    expect(f.ares).toBe("100.0");
    const small = formatMetrics({ areaM2: 1, perimeterM: 4, corners: 4 }, "lt");
    expect(small.ares).toBe("0,0");
  });
  it("uses a decimal point in en", () => {
    const f = formatMetrics(m, "en");
    expect(f.ares).toBe("34.2");
    expect(f.areaM2).toBe("3,420");
  });
});
