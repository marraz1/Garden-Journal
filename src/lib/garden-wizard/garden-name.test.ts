import { describe, expect, it } from "vitest";
import { validateGardenName } from "./garden-name";

describe("validateGardenName", () => {
  it("accepts a normal name", () => {
    expect(validateGardenName(" Sodas Sodų gatvėje ")).toBeNull();
  });
  it.each(["", "   ", "\u200b\u200b", "\u00a0", "\ufeff "])("blocks empty/invisible %j", (v) => {
    expect(validateGardenName(v)).toBe("required");
  });
  it("blocks control characters and over-long names", () => {
    expect(validateGardenName("a\nb")).toBe("required");
    expect(validateGardenName("a".repeat(81))).toBe("tooLong");
    expect(validateGardenName("a".repeat(80))).toBeNull();
  });
});
