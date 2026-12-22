import { describe, expect, it } from "vitest";
import { OBJECT_KINDS, USER_CREATABLE_KINDS } from "@/lib/garden-objects";
import { parsePendingAdd, pendingAddHref, withoutPendingAdd } from "./pending-add";

describe("pending add contract", () => {
  it("round-trips every user-creatable kind through the href", () => {
    for (const kind of USER_CREATABLE_KINDS) {
      const href = pendingAddHref(kind);
      expect(href).toBe(`/plan?add=${kind}`);
      const raw = new URL(href, "http://x").searchParams.get("add");
      expect(parsePendingAdd(raw)).toEqual({ kind });
    }
  });

  it("rejects unknown, derived, empty and prototype-ish values", () => {
    for (const raw of ["lawn", "", "nope", "__proto__", "constructor", null, undefined]) {
      expect(parsePendingAdd(raw)).toBeNull();
    }
    expect(OBJECT_KINDS).toContain("lawn");
  });

  it("strips only the add param", () => {
    expect(withoutPendingAdd("add=tree")).toBe("");
    expect(withoutPendingAdd("a=1&add=tree&b=2")).toBe("a=1&b=2");
    expect(withoutPendingAdd("a=1")).toBe("a=1");
  });
});
