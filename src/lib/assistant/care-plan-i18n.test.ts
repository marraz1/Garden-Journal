import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";

/** AI-20: Lithuanian counts use the three ICU plural forms (one, few, other). */

const tLt = createTranslator({ locale: "lt", messages: lt, namespace: "assistant.plan" });
const tEn = createTranslator({ locale: "en", messages: en, namespace: "assistant.plan" });

describe("assistant.plan plural forms", () => {
  const cases: [number, string, string, string][] = [
    // count, add button, saved title, proposed title
    [0, "Pridėti 0 darbų", "Įrašiau 0 darbų", "Siūloma 0 darbų"],
    [1, "Pridėti 1 darbą", "Įrašiau 1 darbą", "Siūlomas 1 darbas"],
    [2, "Pridėti 2 darbus", "Įrašiau 2 darbus", "Siūlomi 2 darbai"],
    [9, "Pridėti 9 darbus", "Įrašiau 9 darbus", "Siūlomi 9 darbai"],
    [10, "Pridėti 10 darbų", "Įrašiau 10 darbų", "Siūloma 10 darbų"],
    [11, "Pridėti 11 darbų", "Įrašiau 11 darbų", "Siūloma 11 darbų"],
    [21, "Pridėti 21 darbą", "Įrašiau 21 darbą", "Siūlomas 21 darbas"],
    [32, "Pridėti 32 darbus", "Įrašiau 32 darbus", "Siūlomi 32 darbai"],
    [100, "Pridėti 100 darbų", "Įrašiau 100 darbų", "Siūloma 100 darbų"],
    [101, "Pridėti 101 darbą", "Įrašiau 101 darbą", "Siūlomas 101 darbas"],
  ];
  for (const [n, add, saved, proposed] of cases) {
    it(`lt, ${n}`, () => {
      expect(tLt("add", { count: n })).toBe(add);
      expect(tLt("savedTitle", { count: n })).toBe(saved);
      expect(tLt("proposed", { count: n })).toBe(proposed);
    });
  }

  it("lt, already in the list: three forms", () => {
    expect(tLt("savedAlready", { count: 1 })).toBe("1 darbas jau buvo jūsų sąraše.");
    expect(tLt("savedAlready", { count: 3 })).toBe("3 darbai jau buvo jūsų sąraše.");
    expect(tLt("savedAlready", { count: 12 })).toBe("12 darbų jau buvo jūsų sąraše.");
  });

  it("en, singular and plural", () => {
    expect(tEn("add", { count: 1 })).toBe("Add 1 task");
    expect(tEn("add", { count: 2 })).toBe("Add 2 tasks");
    expect(tEn("savedTitle", { count: 1 })).toBe("Saved 1 task");
    expect(tEn("savedTitle", { count: 5 })).toBe("Saved 5 tasks");
  });

  it("both catalogs define the same keys under assistant.plan", () => {
    expect(Object.keys(lt.assistant.plan).sort()).toEqual(Object.keys(en.assistant.plan).sort());
  });
});
