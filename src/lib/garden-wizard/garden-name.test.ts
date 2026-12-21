import { describe, expect, it } from "vitest";
import { clipName, suggestFromAddress, validateGardenName } from "./garden-name";

describe("suggestFromAddress", () => {
  it("recognises a Lithuanian street and gives the locative", () => {
    expect(suggestFromAddress("Sodų g. 12, Pavyzdžių k., Lietuva")).toEqual({
      kind: "street",
      stem: "Sodų",
      typeToken: "g.",
      locative: "gatvėje",
    });
  });
  it.each([
    ["Gedimino pr. 5, Vilnius", "Gedimino", "prospekte"],
    ["Liepų al. 3A", "Liepų", "alėjoje"],
    ["A. Smetonos g. 3 B, Kaunas", "A. Smetonos", "gatvėje"],
    ["Sodų gatvė 12", "Sodų", "gatvėje"],
    ["Žalioji aikštė", "Žalioji", "aikštėje"],
    ["Sodų G. 7", "Sodų", "gatvėje"],
    ["2-oji Sodų g. 4-1", "2-oji Sodų", "gatvėje"],
  ])("%s", (addr, stem, locative) => {
    expect(suggestFromAddress(addr)).toMatchObject({ kind: "street", stem, locative });
  });
  it("falls back to the first segment when no street type is known", () => {
    expect(suggestFromAddress("Pavyzdžių k., Lietuva")).toEqual({
      kind: "place",
      text: "Pavyzdžių k.",
    });
    expect(suggestFromAddress("Vilnius")).toEqual({ kind: "place", text: "Vilnius" });
  });
  it("does not treat a type word with trailing text as a street", () => {
    expect(suggestFromAddress("Sodų g. Pirma")).toEqual({ kind: "place", text: "Sodų g. Pirma" });
  });
  it("needs a stem before the type", () => {
    expect(suggestFromAddress("g. 12")).toEqual({ kind: "place", text: "g. 12" });
  });
  it("returns null without usable text", () => {
    expect(suggestFromAddress(null)).toBeNull();
    expect(suggestFromAddress("")).toBeNull();
    expect(suggestFromAddress("  , Lietuva")).toBeNull();
    expect(suggestFromAddress("12")).toBeNull();
  });
});

describe("clipName", () => {
  it("trims and caps at 80", () => {
    expect(clipName("  Sodas ")).toBe("Sodas");
    expect(clipName("a".repeat(100))).toHaveLength(80);
  });
  it("does not split a surrogate pair", () => {
    const s = "a".repeat(79) + "😀";
    const out = clipName(s);
    expect(out).toBe("a".repeat(79));
  });
});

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
