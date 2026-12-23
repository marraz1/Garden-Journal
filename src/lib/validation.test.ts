import { describe, expect, it } from "vitest";
import {
  MAX_HARVEST_KG,
  MAX_HEIGHT_CM,
  bedSchema,
  gardenSchema,
  hasVisibleChar,
  progressLogSchema,
} from "@/lib/validation";
import { MIN_RECT_SIDE_M } from "@/lib/plan/object-gestures";
import { MIN_SIZE_M, rectGeometrySchema } from "@/lib/validation";

const parseMetrics = (metrics: unknown) =>
  progressLogSchema.safeParse({ note: "n", metrics, photos: [] });

describe("progress metrics", () => {
  it("accepts the two known keys as numbers and normalises numeric strings", () => {
    const r = parseMetrics({ harvestKg: "2,5", heightCm: 40 });
    expect(r.success && r.data.metrics).toEqual({ harvestKg: 2.5, heightCm: 40 });
  });
  it("accepts zero and the upper bounds", () => {
    expect(parseMetrics({ harvestKg: 0, heightCm: MAX_HEIGHT_CM }).success).toBe(true);
    expect(parseMetrics({ harvestKg: MAX_HARVEST_KG }).success).toBe(true);
  });
  it("rejects negative, non-finite, out-of-range and non-numeric values", () => {
    for (const harvestKg of [
      -1,
      -0.001,
      Number.NaN,
      Infinity,
      MAX_HARVEST_KG + 1,
      "abc",
      "-3",
      "1e3",
      "",
    ]) {
      expect(parseMetrics({ harvestKg }).success, String(harvestKg)).toBe(false);
    }
    expect(parseMetrics({ heightCm: MAX_HEIGHT_CM + 1 }).success).toBe(false);
  });
  it("rejects unknown keys", () => {
    expect(parseMetrics({ harvestKg: 1, colour: "red" }).success).toBe(false);
    expect(parseMetrics({ __proto__x: 1 }).success).toBe(false);
  });
  it("metrics stay optional", () => {
    expect(progressLogSchema.safeParse({ note: "n", photos: [] }).success).toBe(true);
  });
});

describe("hasVisibleChar", () => {
  it("is false for whitespace, zero-width and bidi control characters only", () => {
    for (const v of [
      "",
      " ",
      "\u200b",
      "\u200e\u200f",
      "\u202a\u202b\u202c\u202d\u202e",
      "\u2066\u2067\u2068\u2069",
      "\ufeff",
      "\u00a0\u2060",
    ]) {
      expect(hasVisibleChar(v), JSON.stringify(v)).toBe(false);
    }
  });
  it("is true for real names, including Lithuanian ones and ones with a stray mark", () => {
    for (const v of ["Šilas", "Žolė", "a", "\u202eabc", "Bed \u200b1"]) {
      expect(hasVisibleChar(v), v).toBe(true);
    }
  });
});

describe("names reject invisible-only text", () => {
  it("garden and bed names", () => {
    expect(gardenSchema.safeParse({ name: "\u200b\u202e" }).success).toBe(false);
    expect(
      bedSchema.safeParse({ name: "\u2066\u2069", gridX: 0, gridY: 0, gridW: 1, gridH: 1 }).success,
    ).toBe(false);
    expect(gardenSchema.safeParse({ name: "Mano sodas" }).success).toBe(true);
    expect(gardenSchema.safeParse({ name: "Ąžuolų sodas" }).success).toBe(true);
  });
});

describe("minimum rect side", () => {
  it("the server limit is never stricter than the editor's, so every editor shape is accepted", () => {
    expect(MIN_SIZE_M).toBeLessThanOrEqual(MIN_RECT_SIDE_M);
    expect(
      rectGeometrySchema.safeParse({
        type: "rect",
        x: 0,
        y: 0,
        w: MIN_RECT_SIDE_M,
        h: MIN_RECT_SIDE_M,
        rot: 0,
      }).success,
    ).toBe(true);
  });
  it("older, smaller rects (down to the server minimum) stay valid", () => {
    expect(
      rectGeometrySchema.safeParse({ type: "rect", x: 0, y: 0, w: MIN_SIZE_M, h: 0.05, rot: 0 })
        .success,
    ).toBe(true);
  });
});
