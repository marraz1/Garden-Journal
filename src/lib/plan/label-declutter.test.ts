import { describe, expect, it } from "vitest";
import type { ObjectTransform } from "@/lib/plan/object-layer";
import { DECLUTTER_BELOW_PX_PER_M, visibleLabelIds, type LabelCandidate } from "./label-declutter";

const tr = (s: number): ObjectTransform => ({ s, a: s, b: 0, ox: 0, oy: 0 });
const label = (
  id: string,
  x: number,
  y: number,
  priority: number,
  name = "Obelis",
): LabelCandidate => ({
  id,
  x,
  y,
  name,
  below: true,
  priority,
});

describe("visibleLabelIds", () => {
  it("shows everything once zoomed in far enough", () => {
    const near = [label("a", 0, 0, 1), label("b", 0.1, 0, 2)];
    expect(visibleLabelIds(near, tr(DECLUTTER_BELOW_PX_PER_M))).toBeNull();
  });

  it("keeps the higher-priority label of two that overlap", () => {
    const shown = visibleLabelIds([label("small", 0, 0, 1), label("big", 0.1, 0, 5)], tr(5));
    expect(shown).toEqual(new Set(["big"]));
  });

  it("keeps labels that do not overlap", () => {
    // 20 m at 5 px/m is 100 px, clear of a 54 px label.
    const shown = visibleLabelIds([label("a", 0, 0, 1), label("b", 20, 0, 1)], tr(5));
    expect(shown).toEqual(new Set(["a", "b"]));
  });

  it("is stable for equal priorities (by id) and handles an empty list", () => {
    const shown = visibleLabelIds([label("b", 0, 0, 1), label("a", 0, 0, 1)], tr(5));
    expect(shown).toEqual(new Set(["a"]));
    expect(visibleLabelIds([], tr(5))).toEqual(new Set());
  });

  it("treats a shape label centred on its anchor separately from a point label below it", () => {
    const shape: LabelCandidate = { ...label("bed", 0, 0, 9), below: false };
    // The point's label starts 26px below its anchor, clear of the shape's 22px-tall box.
    const shown = visibleLabelIds([shape, label("tree", 0, 0, 1)], tr(5));
    expect(shown).toEqual(new Set(["bed", "tree"]));
  });
});
