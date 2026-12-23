import { describe, expect, it } from "vitest";
import {
  CATALOG_QUERY_MAX,
  FOLD_FROM,
  FOLD_TO,
  catalogPattern,
  escapeLike,
  foldText,
} from "@/lib/catalog-search";

describe("foldText", () => {
  it("folds Lithuanian letters so 'baklaz' matches 'baklaž'", () => {
    expect(foldText("Baklažanas")).toBe("baklazanas");
    expect(foldText("ĄČĘĖĮŠŲŪŽ")).toBe("aceeisuuz");
    expect(foldText("ąčęėįšųūž")).toBe("aceeisuuz");
  });
  it("folds other Latin accents and non-decomposing letters", () => {
    expect(foldText("Crème Brûlée Łódź Øre")).toBe("creme brulee lodz ore");
  });
  it("leaves plain text alone", () => {
    expect(foldText("tomato 42")).toBe("tomato 42");
  });
});

describe("translate table", () => {
  it("has equal-length from/to (Postgres translate drops extras silently otherwise)", () => {
    expect([...FOLD_FROM].length).toBe([...FOLD_TO].length);
  });
  it("maps every column character the same way the query is folded", () => {
    [...FOLD_FROM].forEach((ch, i) => expect([...FOLD_TO][i]).toBe(foldText(ch)));
  });
  it("covers uppercase Lithuanian letters", () => {
    for (const ch of "ĄČĘĖĮŠŲŪŽ") expect(FOLD_FROM).toContain(ch);
  });
  it("has no duplicate source characters", () => {
    expect(new Set(FOLD_FROM).size).toBe([...FOLD_FROM].length);
  });
});

describe("escapeLike", () => {
  it("escapes %, _ and the backslash", () => {
    expect(escapeLike("100%_a\\b")).toBe("100\\%\\_a\\\\b");
  });
});

describe("catalogPattern", () => {
  it("wraps the folded, escaped query", () => {
    expect(catalogPattern("  Baklaž ")).toBe("%baklaz%");
    expect(catalogPattern("a%b_c")).toBe("%a\\%b\\_c%");
  });
  it("is null for blank input", () => {
    expect(catalogPattern("   ")).toBeNull();
    expect(catalogPattern("")).toBeNull();
  });
  it("caps the length", () => {
    const p = catalogPattern("x".repeat(5000)) ?? "";
    expect(p).toBe(`%${"x".repeat(CATALOG_QUERY_MAX)}%`);
  });
  it("a lone wildcard is searched literally, not as match-all", () => {
    expect(catalogPattern("%")).toBe("%\\%%");
    expect(catalogPattern("_")).toBe("%\\_%");
  });
});
