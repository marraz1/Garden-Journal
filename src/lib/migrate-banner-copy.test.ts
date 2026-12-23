import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";

const tEn = createTranslator({ locale: "en", messages: en, namespace: "migrate" });
const tLt = createTranslator({ locale: "lt", messages: lt, namespace: "migrate" });

describe("V1 banner body plural", () => {
  it("never says '0 beds' / '0 lysvių'", () => {
    expect(tEn("bannerBody", { count: 0 })).not.toMatch(/\b0\b/);
    expect(tLt("bannerBody", { count: 0 })).not.toMatch(/\b0\b/);
  });
  it("keeps one/many forms", () => {
    expect(tEn("bannerBody", { count: 1 })).toContain("1 bed will");
    expect(tEn("bannerBody", { count: 3 })).toContain("3 beds will");
    expect(tLt("bannerBody", { count: 2 })).toContain("2 lysvės bus perkeltos");
  });
});
