import { describe, expect, it } from "vitest";
import { languageInstruction, withLanguageInstruction } from "./language";

describe("languageInstruction", () => {
  it("returns a Lithuanian instruction for lt", () => {
    const s = languageInstruction("lt");
    expect(s).toMatch(/Lithuanian/);
    expect(s).toMatch(/\(lt\)/);
  });

  it("returns an English instruction for en", () => {
    const s = languageInstruction("en");
    expect(s).toMatch(/English/);
    expect(s).toMatch(/\(en\)/);
  });

  it("differs per locale", () => {
    expect(languageInstruction("lt")).not.toBe(languageInstruction("en"));
  });

  it("is prepended to the user's message, which stays intact", () => {
    const text = withLanguageInstruction("en", "When do I prune the apple?");
    expect(text.startsWith(languageInstruction("en"))).toBe(true);
    expect(text.endsWith("When do I prune the apple?")).toBe(true);
  });
});
