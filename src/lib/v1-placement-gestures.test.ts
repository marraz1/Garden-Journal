import { describe, expect, it } from "vitest";
import { cellAfterDrag, moveOffset, nudgeOffset, rotationAfterDrag } from "./v1-placement-gestures";

const START = { cellM: 1, rotationDeg: 0, offset: { x: 5, y: -2 } };
const C = { x: 100, y: 100 };

describe("moveOffset", () => {
  it("adds the local delta of the pointer", () => {
    expect(moveOffset(START, [0, 0], [3, 4])).toEqual({ x: 8, y: 2 });
  });
  it("is relative to where the drag started, not to the block centre", () => {
    expect(moveOffset(START, [10, 10], [10, 10])).toEqual(START.offset);
  });
});

describe("rotationAfterDrag", () => {
  it("sweeping from the top to the left of the centre turns counter-clockwise by 90", () => {
    expect(rotationAfterDrag(0, C, { x: 100, y: 50 }, { x: 50, y: 100 })).toBe(90);
  });
  it("sweeping clockwise is negative", () => {
    expect(rotationAfterDrag(0, C, { x: 100, y: 50 }, { x: 150, y: 100 })).toBe(-90);
  });
  it("adds to the starting rotation and wraps", () => {
    expect(rotationAfterDrag(170, C, { x: 100, y: 50 }, { x: 50, y: 100 })).toBe(-100);
  });
  it("no movement keeps the rotation", () => {
    expect(rotationAfterDrag(-8, C, { x: 100, y: 50 }, { x: 100, y: 50 })).toBe(-8);
  });
});

describe("cellAfterDrag", () => {
  it("scales with the distance from the centre", () => {
    expect(cellAfterDrag(1, C, { x: 150, y: 100 }, { x: 200, y: 100 })).toBe(2);
    expect(cellAfterDrag(2, C, { x: 200, y: 100 }, { x: 150, y: 100 })).toBe(1);
  });
  it("is clamped to the supported range", () => {
    expect(cellAfterDrag(1, C, { x: 110, y: 100 }, { x: 5000, y: 100 })).toBe(10);
    expect(cellAfterDrag(1, C, { x: 200, y: 100 }, { x: 100, y: 100 })).toBe(0.1);
  });
  it("ignores a gesture that began on the centre", () => {
    expect(cellAfterDrag(1.5, C, C, { x: 300, y: 100 })).toBe(1.5);
  });
});

describe("nudgeOffset", () => {
  it("moves 0.5 m, 5 m with Shift; up is north", () => {
    const o = { x: 0, y: 0 };
    expect(nudgeOffset(o, "ArrowUp", false)).toEqual({ x: 0, y: 0.5 });
    expect(nudgeOffset(o, "ArrowDown", false)).toEqual({ x: 0, y: -0.5 });
    expect(nudgeOffset(o, "ArrowRight", true)).toEqual({ x: 5, y: 0 });
    expect(nudgeOffset(o, "ArrowLeft", true)).toEqual({ x: -5, y: 0 });
  });
  it("ignores other keys", () => {
    expect(nudgeOffset({ x: 0, y: 0 }, "a", false)).toBeNull();
  });
});
