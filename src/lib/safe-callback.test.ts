import { describe, expect, it } from "vitest";
import { safeCallbackPath } from "./safe-callback";

describe("safeCallbackPath", () => {
  it.each([
    "//x",
    "//evil.example/path",
    "/\\x",
    "/\\evil.example",
    "/%5Cx",
    "/%5cx",
    "/%255Cx",
    "/%25255Cx",
    "/%2F%2Fx",
    "/%2f/x",
    "https://x",
    "http://x",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,x",
    "x/y",
    "",
    "/\t/x",
    "/\n/x",
    "/\r/x",
    "/%09/x",
    "/%0a/x",
    "/%0D/x",
    "/\u0000x",
    "/\u2028x",
    "/%",
    "/%E0%A4%A",
  ])("falls back to / for %j", (input) => {
    expect(safeCallbackPath(input)).toBe("/");
  });

  it("falls back for nullish and over-long input", () => {
    expect(safeCallbackPath(undefined)).toBe("/");
    expect(safeCallbackPath(null)).toBe("/");
    expect(safeCallbackPath(`/${"a".repeat(5000)}`)).toBe("/");
  });

  it.each([
    "/",
    "/plan",
    "/en/plan",
    "/en/plan?tab=beds&x=1#section",
    "/join/abc123_-TOKEN",
    "/gardens/42/tasks?due=2026-05-01",
    "/join/a%20b",
    `/${"a".repeat(100)}`,
  ])("keeps %j unchanged", (input) => {
    expect(safeCallbackPath(input)).toBe(input);
  });

  it("never yields a cross-origin result, including unicode lookalikes", () => {
    for (const input of ["/\uFF3Cx", "\uFF0F\uFF0Fx", "/\uFF0Fx", "／／x", "/\u202Ex"]) {
      const out = safeCallbackPath(input);
      expect(new URL(out, "https://app.example").origin).toBe("https://app.example");
    }
  });
});
