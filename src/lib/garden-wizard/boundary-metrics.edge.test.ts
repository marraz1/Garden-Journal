// #118 / #190: edge cases of the displayed boundary metrics.
import { describe, expect, it } from "vitest";
import { formatMetrics } from "./boundary-metrics";

const fmt = (areaM2: number, locale: string) =>
  formatMetrics({ areaM2, perimeterM: 100, corners: 4 }, locale);
const noSpace = (s: string) => s.replace(/\s/g, "");

describe("formatMetrics edge cases", () => {
  /**
   * #118 item 3, fixed in #189: ares are derived from the ROUNDED m2, so the two
   * figures always agree (9 995 m2 is 100,0 a, never 99,9 a).
   */
  it("9994.9 m2 shows 9 995 m2 next to 100.0 a (ares from the rounded area)", () => {
    expect(noSpace(fmt(9994.9, "lt").areaM2)).toBe("9995");
    expect(fmt(9994.9, "lt").ares).toBe("100,0");
    expect(fmt(9994.9, "en").areaM2).toBe("9,995");
    expect(fmt(9994.9, "en").ares).toBe("100.0");
  });

  /** KNOWN COSMETIC ISSUE (#118 item 3): the 1 m2 minimum plot reads "0.0 a". */
  it("CURRENT behaviour: the 1 m2 minimum shows 1 m2 and 0.0 a", () => {
    expect(fmt(1, "en")).toMatchObject({ areaM2: "1", ares: "0.0" });
    expect(fmt(1, "lt")).toMatchObject({ areaM2: "1", ares: "0,0" });
  });

  it("rounds m2 half up and keeps whole-are values exact", () => {
    expect(fmt(0.5, "en").areaM2).toBe("1");
    expect(fmt(100, "en")).toMatchObject({ areaM2: "100", ares: "1.0" });
    expect(fmt(9999.4, "en").areaM2).toBe("9,999");
  });

  it("formats the server's 1000 ha cap without exponent or grouping loss", () => {
    const f = fmt(10_000_000, "en");
    expect(f.areaM2).toBe("10,000,000");
    expect(f.ares).toBe("100,000.0");
  });

  it("passes the corner count through untouched and rounds the perimeter", () => {
    expect(formatMetrics({ areaM2: 50, perimeterM: 0.4, corners: 3 }, "en")).toMatchObject({
      perimeterM: "0",
      corners: 3,
    });
  });
});
