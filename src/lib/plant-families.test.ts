import { describe, expect, it } from "vitest";
import { dominantFamily } from "./plant-families";

describe("dominantFamily", () => {
  it("falls back to other for no plants", () => {
    expect(dominantFamily([])).toBe("other");
  });

  it("picks the most common family", () => {
    expect(dominantFamily(["root", "leafy", "root"])).toBe("root");
  });

  it("keeps the first-seen family on a tie (same as the V1 bed list)", () => {
    expect(dominantFamily(["leafy", "root"])).toBe("leafy");
    expect(dominantFamily(["root", "leafy"])).toBe("root");
  });
});
