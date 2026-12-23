import { describe, expect, it } from "vitest";
import { buildProgressInput, hasInvalidMetric, parseMetric } from "./progress-form";
import {
  MAX_HARVEST_KG,
  MAX_HEIGHT_CM,
  MAX_PROGRESS_PHOTOS,
  progressLogSchema,
} from "./validation";

const base = {
  note: "Ripe",
  occurredAt: "2026-07-01",
  objectId: null,
  harvestKg: "",
  heightCm: "",
  photos: [],
};

describe("parseMetric", () => {
  it("accepts numbers and a decimal comma, rejects blanks, negatives and junk", () => {
    expect(parseMetric("1.2")).toBe(1.2);
    expect(parseMetric(" 1,5 ")).toBe(1.5);
    expect(parseMetric("0")).toBe(0);
    expect(parseMetric("")).toBeNull();
    expect(parseMetric("-1")).toBeNull();
    expect(parseMetric("abc")).toBeNull();
    expect(parseMetric("Infinity")).toBeNull();
  });
});

describe("hasInvalidMetric", () => {
  it("flags typed text that would be dropped, not blanks", () => {
    expect(hasInvalidMetric({ harvestKg: "", heightCm: "  " })).toBe(false);
    expect(hasInvalidMetric({ harvestKg: "1,5", heightCm: "0" })).toBe(false);
    expect(hasInvalidMetric({ harvestKg: "-1", heightCm: "" })).toBe(true);
    expect(hasInvalidMetric({ harvestKg: "", heightCm: "abc" })).toBe(true);
  });
});

describe("hasInvalidMetric bounds", () => {
  it("accepts exactly the server maximum and rejects one past it", () => {
    expect(hasInvalidMetric({ harvestKg: String(MAX_HARVEST_KG), heightCm: "" })).toBe(false);
    expect(hasInvalidMetric({ harvestKg: String(MAX_HARVEST_KG + 1), heightCm: "" })).toBe(true);
    expect(hasInvalidMetric({ harvestKg: "", heightCm: String(MAX_HEIGHT_CM) })).toBe(false);
    expect(hasInvalidMetric({ harvestKg: "", heightCm: String(MAX_HEIGHT_CM + 1) })).toBe(true);
  });
});

describe("buildProgressInput", () => {
  it("stores harvest in metrics.harvestKg and the single object link", () => {
    const input = buildProgressInput({ ...base, objectId: "obj1", harvestKg: "1.2" });
    expect(input.objectId).toBe("obj1");
    expect(input.metrics).toEqual({ harvestKg: 1.2 });
    expect(progressLogSchema.safeParse(input).success).toBe(true);
  });

  it("omits metrics when none are valid and never writes bed/plant links", () => {
    const input = buildProgressInput({ ...base, harvestKg: "x" });
    expect(input.metrics).toBeUndefined();
    expect(input).not.toHaveProperty("bedId");
    expect(input).not.toHaveProperty("plantId");
  });

  it("keeps a zero harvest and the height", () => {
    expect(buildProgressInput({ ...base, harvestKg: "0", heightCm: "30" }).metrics).toEqual({
      harvestKg: 0,
      heightCm: 30,
    });
  });
});

describe("photo limit", () => {
  it("is 10 and enforced by the schema", () => {
    expect(MAX_PROGRESS_PHOTOS).toBe(10);
    const photo = { url: "https://x.test/a.jpg", pathname: "a.jpg" };
    const mk = (n: number) => ({ note: "", photos: Array.from({ length: n }, () => photo) });
    expect(progressLogSchema.safeParse(mk(10)).success).toBe(true);
    expect(progressLogSchema.safeParse(mk(11)).success).toBe(false);
  });
});
