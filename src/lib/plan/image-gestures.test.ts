import { describe, expect, it } from "vitest";
import {
  DOUBLE_TAP_DIST_PX,
  DOUBLE_TAP_MS,
  DRAG_SLOP_PX,
  PAN_STEP_BIG_PX,
  PAN_STEP_PX,
  exceedsSlop,
  isDoubleTap,
  keyCommand,
  wheelZoomDelta,
} from "./image-gestures";

describe("isDoubleTap", () => {
  const a = { t: 1000, x: 100, y: 100 };
  it("accepts a close, quick second tap", () => {
    expect(isDoubleTap(a, { t: 1000 + DOUBLE_TAP_MS, x: 110, y: 100 })).toBe(true);
  });
  it("rejects a slow, far, first or time-reversed tap", () => {
    expect(isDoubleTap(a, { t: 1000 + DOUBLE_TAP_MS + 1, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 100 + DOUBLE_TAP_DIST_PX + 1, y: 100 })).toBe(false);
    expect(isDoubleTap(null, a)).toBe(false);
    expect(isDoubleTap(a, { t: 900, x: 100, y: 100 })).toBe(false);
  });
});

describe("exceedsSlop", () => {
  it("is strict at the slop radius", () => {
    expect(exceedsSlop(DRAG_SLOP_PX, 0)).toBe(false);
    expect(exceedsSlop(DRAG_SLOP_PX, 1)).toBe(true);
  });
});

describe("wheelZoomDelta", () => {
  it("scroll up zooms in, down zooms out", () => {
    expect(wheelZoomDelta(-100, 0, false)).toBeCloseTo(0.25);
    expect(wheelZoomDelta(100, 0, false)).toBeCloseTo(-0.25);
  });
  it("scales line mode, boosts trackpad pinch, clamps, and ignores NaN", () => {
    expect(wheelZoomDelta(-3, 1, false)).toBeCloseTo(0.12);
    expect(wheelZoomDelta(-10, 0, true)).toBeCloseTo(0.1);
    expect(wheelZoomDelta(-1e6, 0, false)).toBe(0.75);
    expect(wheelZoomDelta(1e6, 2, true)).toBe(-0.75);
    expect(wheelZoomDelta(NaN, 0, false)).toBe(0);
  });
});

describe("keyCommand", () => {
  it("maps arrows to view pans, Shift to the big step", () => {
    expect(keyCommand("ArrowRight", false)).toEqual({ type: "pan", dx: PAN_STEP_PX, dy: 0 });
    expect(keyCommand("ArrowUp", true)).toEqual({ type: "pan", dx: 0, dy: -PAN_STEP_BIG_PX });
    expect(keyCommand("ArrowLeft", false)).toEqual({ type: "pan", dx: -PAN_STEP_PX, dy: 0 });
    expect(keyCommand("ArrowDown", false)).toEqual({ type: "pan", dx: 0, dy: PAN_STEP_PX });
  });
  it("maps +/-/0 and leaves other keys alone (Tab, Enter, letters)", () => {
    expect(keyCommand("+", false)).toEqual({ type: "zoom", delta: 1 });
    expect(keyCommand("=", false)).toEqual({ type: "zoom", delta: 1 });
    expect(keyCommand("-", false)).toEqual({ type: "zoom", delta: -1 });
    expect(keyCommand("0", false)).toEqual({ type: "fit" });
    for (const k of ["Tab", "Enter", " ", "a", "Escape"]) expect(keyCommand(k, false)).toBeNull();
  });
});
