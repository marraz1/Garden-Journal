import { describe, expect, it } from "vitest";
import { parsePendingAdd, pendingAddHref, withoutPendingAdd } from "./pending-add";
import { resolveAddSheetMode } from "../add-sheet";

describe("QA pending-add robustness", () => {
  it("rejects junk", () => {
    for (const v of [
      "lawn",
      "BED",
      "Bed",
      " bed",
      "bed ",
      "bed,tree",
      "%62ed",
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
      "",
      "x".repeat(100000),
      "bed\u0000",
      "bėd",
    ]) {
      expect(parsePendingAdd(v), v.slice(0, 20)).toBeNull();
    }
    expect(parsePendingAdd(null)).toBeNull();
    expect(parsePendingAdd(undefined)).toBeNull();
    expect(parsePendingAdd("bed")).toEqual({ kind: "bed" });
  });
  it("arrays via URLSearchParams.get take first", () => {
    expect(parsePendingAdd(new URLSearchParams("add=tree&add=bed").get("add"))).toEqual({
      kind: "tree",
    });
    expect(parsePendingAdd(new URLSearchParams("add=lawn&add=bed").get("add"))).toBeNull();
  });
  it("href round trip", () => {
    const u = new URL("http://x" + pendingAddHref("hedge"));
    expect(u.pathname).toBe("/plan");
    expect(parsePendingAdd(u.searchParams.get("add"))).toEqual({ kind: "hedge" });
  });
  it("withoutPendingAdd keeps other params, removes all add", () => {
    expect(withoutPendingAdd("add=bed&add=tree&x=1&y=%C4%85")).toBe("x=1&y=%C4%85");
    expect(withoutPendingAdd("")).toBe("");
    expect(withoutPendingAdd("?add=bed&z=2")).toBe("z=2");
    expect(withoutPendingAdd("address=1&add=bed")).toBe("address=1");
  });
  it("mode matrix", () => {
    const roles = ["owner", "editor", "viewer", null] as const;
    for (const role of roles)
      for (const hasMap of [true, false])
        for (const p of [
          "/plan",
          "/plan/",
          "/plan/x",
          "/",
          "/tasks",
          "/progress",
          "/planx",
          "/en/plan",
          "/plans",
          "",
        ]) {
          const m = resolveAddSheetMode({ role, hasMap, pathname: p });
          const exp =
            !role || role === "viewer"
              ? "hidden"
              : !hasMap
                ? "legacy"
                : /^\/plan(\/|$)/.test(p)
                  ? "mark"
                  : "add";
          expect(m, `${role} ${hasMap} ${p}`).toBe(exp);
        }
  });
});
