import { describe, expect, it } from "vitest";
import { negotiateLocale } from "./negotiate";

describe("negotiateLocale", () => {
  it("prefers a valid cookie over the header", () => {
    expect(negotiateLocale("en", "lt")).toBe("en");
    expect(negotiateLocale("lt", "en-US,en;q=0.9")).toBe("lt");
  });
  it("ignores an invalid cookie and uses Accept-Language", () => {
    expect(negotiateLocale("de", "en")).toBe("en");
    expect(negotiateLocale("<script>", "en-US")).toBe("en");
  });
  it("matches the primary subtag with q-values", () => {
    expect(negotiateLocale(undefined, "en-US,en;q=0.9")).toBe("en");
    expect(negotiateLocale(undefined, "lt")).toBe("lt");
    expect(negotiateLocale(undefined, "lt-LT,lt;q=0.9,en;q=0.5")).toBe("lt");
    expect(negotiateLocale(undefined, "en;q=0.5,lt;q=0.8")).toBe("lt");
  });
  it("skips unknown languages", () => {
    expect(negotiateLocale(undefined, "de,en;q=0.5")).toBe("en");
    expect(negotiateLocale(undefined, "de,fr;q=0.5")).toBe("lt");
  });
  it("ignores q=0 and malformed weights", () => {
    expect(negotiateLocale(undefined, "en;q=0,lt")).toBe("lt");
    expect(negotiateLocale(undefined, "en;q=0")).toBe("lt");
    expect(negotiateLocale(undefined, "en;q=abc")).toBe("lt");
  });
  it("falls back to the default for garbage, oversized and missing headers", () => {
    expect(negotiateLocale(undefined, ";;;,,,*;q=")).toBe("lt");
    expect(negotiateLocale(undefined, "x".repeat(100_000))).toBe("lt");
    expect(negotiateLocale(undefined, `${"de,".repeat(1000)}en`)).toBe("lt");
    expect(negotiateLocale(undefined, undefined)).toBe("lt");
    expect(negotiateLocale(null, "")).toBe("lt");
  });
});
