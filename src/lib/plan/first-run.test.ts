import { describe, expect, it } from "vitest";
import { FIRST_RUN_WINDOW_MS, isEmptyPlan, isJustCreated, shouldShowFirstRun } from "./first-run";

describe("isEmptyPlan", () => {
  it("is true for no objects", () => expect(isEmptyPlan([])).toBe(true));
  it("is true for the derived lawn alone (a fresh garden)", () =>
    expect(isEmptyPlan([{ kind: "lawn" }])).toBe(true));
  it("is false once a bed exists", () => expect(isEmptyPlan([{ kind: "bed" }])).toBe(false));
  it("is false for a bed plus the lawn", () =>
    expect(isEmptyPlan([{ kind: "lawn" }, { kind: "bed" }])).toBe(false));
});

describe("isJustCreated", () => {
  const created = new Date("2026-06-01T10:00:00Z");
  const at = (ms: number) => new Date(created.getTime() + ms);
  it("is true right after creation", () => expect(isJustCreated(created, at(1000))).toBe(true));
  it("is true just inside the window", () =>
    expect(isJustCreated(created, at(FIRST_RUN_WINDOW_MS - 1))).toBe(true));
  it("is false at the window edge", () =>
    expect(isJustCreated(created, at(FIRST_RUN_WINDOW_MS))).toBe(false));
  it("is false for an old garden", () =>
    expect(isJustCreated(created, at(30 * 24 * 3600 * 1000))).toBe(false));
  it("tolerates clock skew (created slightly in the future)", () =>
    expect(isJustCreated(created, at(-5000))).toBe(true));
});

describe("shouldShowFirstRun", () => {
  it("is true for an empty plan, an editor and a fresh garden", () =>
    expect(shouldShowFirstRun([{ kind: "lawn" }], true, true)).toBe(true));
  it("is false for an empty plan of an older garden", () =>
    expect(shouldShowFirstRun([{ kind: "lawn" }], true, false)).toBe(false));
  it("is false for a viewer", () => {
    expect(shouldShowFirstRun([{ kind: "lawn" }], false, true)).toBe(false);
    expect(shouldShowFirstRun([], false, true)).toBe(false);
  });
  it("is false once something was marked", () =>
    expect(shouldShowFirstRun([{ kind: "lawn" }, { kind: "tree" }], true, true)).toBe(false));
});
