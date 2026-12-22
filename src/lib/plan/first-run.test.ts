import { describe, expect, it } from "vitest";
import { isEmptyPlan, shouldShowFirstRun } from "./first-run";

describe("isEmptyPlan", () => {
  it("is true for no objects", () => expect(isEmptyPlan([])).toBe(true));
  it("is true for the derived lawn alone (a fresh garden)", () =>
    expect(isEmptyPlan([{ kind: "lawn" }])).toBe(true));
  it("is false once a bed exists", () => expect(isEmptyPlan([{ kind: "bed" }])).toBe(false));
  it("is false for a bed plus the lawn", () =>
    expect(isEmptyPlan([{ kind: "lawn" }, { kind: "bed" }])).toBe(false));
});

describe("shouldShowFirstRun", () => {
  it("shows for an editor on a lawn-only garden", () =>
    expect(shouldShowFirstRun([{ kind: "lawn" }], true)).toBe(true));
  it("never shows for a viewer", () => {
    expect(shouldShowFirstRun([{ kind: "lawn" }], false)).toBe(false);
    expect(shouldShowFirstRun([], false)).toBe(false);
  });
  it("does not show when there are objects", () =>
    expect(shouldShowFirstRun([{ kind: "lawn" }, { kind: "tree" }], true)).toBe(false));
});
