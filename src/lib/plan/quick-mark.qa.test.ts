import { describe, expect, it } from "vitest";
import { validateObjectInput } from "@/lib/garden-objects";
import { newObjectsSchema } from "@/lib/object-input";
import {
  QUICK_MARK_KINDS,
  isDuplicateTap,
  newMark,
  toCreateInput,
  batches,
} from "@/lib/plan/quick-mark";

describe("QA quick-mark server contract", () => {
  it("every quick-mark kind's default mark passes the server validation, batch of 100 ok, 101 rejected", () => {
    for (const kind of QUICK_MARK_KINDS) {
      const m = newMark(kind, 1.234, -5.678, "k")!;
      const input = toCreateInput(m);
      expect(validateObjectInput(input.kind, input.geometry, {}).success, kind).toBe(true);
    }
    const one = toCreateInput(newMark("tree", 0, 0, "k")!);
    expect(newObjectsSchema.safeParse(Array(100).fill(one)).success).toBe(true);
    expect(newObjectsSchema.safeParse(Array(101).fill(one)).success).toBe(false);
    expect(batches(Array(250).fill(0)).map((b) => b.length)).toEqual([100, 100, 50]);
  });
  it("duplicate filter boundaries", () => {
    const p = { x: 0, y: 0, at: 1000 };
    expect(isDuplicateTap(p, { x: 0.29, y: 0, at: 1399 })).toBe(true);
    expect(isDuplicateTap(p, { x: 0.3, y: 0, at: 1399 })).toBe(false);
    expect(isDuplicateTap(p, { x: 0, y: 0, at: 1400 })).toBe(false);
    // clock going backwards (system time change): negative delta counts as duplicate
    expect(isDuplicateTap(p, { x: 0, y: 0, at: 500 })).toBe(true);
  });
});
