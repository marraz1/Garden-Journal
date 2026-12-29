import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CARE_SPECIES, speciesRuleFileSchema, type SpeciesRuleFile } from "./schema";

/** AW-13: tomato, cucumber, potato and carrot. Loads exactly these files with the guarded schema. */
const SPECIES = ["tomato", "cucumber", "potato", "carrot"] as const;
const DIR = path.join(process.cwd(), "data", "care-rules");

function load(species: string): SpeciesRuleFile {
  const raw = readFileSync(path.join(DIR, `${species}.json`), "utf8");
  return speciesRuleFileSchema.parse(JSON.parse(raw));
}

// Doses, concentrations and intervals must never appear in rule text (README content-safety rules).
const DENY: RegExp[] = [
  /\b\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|%)(?![\p{L}\d])/iu,
  /\bper\s+10\s*l\b/i,
  /\bml\s*\/\s*l\b/i,
  /\bg\s*\/\s*(?:10\s*)?l\b/i,
  /\bevery\s+\d+\s+days?\b/i,
  /\bkas\s+\d+\s+dien/i,
];

describe.each(SPECIES)("%s care rules", (species) => {
  const file = load(species);

  it("is a known species and the filename matches", () => {
    expect(CARE_SPECIES).toContain(species);
    expect(file.species).toBe(species);
  });

  it("has unique ids with the species prefix", () => {
    const ids = file.rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith(`${species}.`)).toBe(true);
  });

  it("has an https source with a retrieval date on every rule", () => {
    for (const r of file.rules) {
      expect(r.source.url.startsWith("https://")).toBe(true);
      expect(r.source.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.source.title.length).toBeGreaterThan(0);
    }
  });

  it("flags exactly the spraying rules with the label notice", () => {
    for (const r of file.rules) {
      expect(r.safety).toBe(r.taskType === "spraying" ? "label-notice" : null);
    }
  });

  it("contains no doses, intervals or concentrations in title or reason", () => {
    for (const r of file.rules) {
      for (const text of [r.title.en, r.title.lt, r.reason.en, r.reason.lt]) {
        for (const re of DENY) expect(text, `${r.id}: ${re}`).not.toMatch(re);
      }
    }
  });
});

describe("denylist self-check", () => {
  it("catches dose-like text", () => {
    for (const bad of [
      "use 5 ml",
      "2 l water",
      "10 g",
      "3 kg",
      "0,5%",
      "per 10 l",
      "ml/l",
      "g/l",
      "every 7 days",
      "kas 7 dienas",
    ]) {
      expect(
        DENY.some((re) => re.test(bad)),
        bad,
      ).toBe(true);
    }
  });
  it("does not flag ordinary measurements", () => {
    for (const ok of ["10 cm deep", "7-8 laipsnių", "2 lapai", "12 degrees C"]) {
      expect(
        DENY.some((re) => re.test(ok)),
        ok,
      ).toBe(false);
    }
  });
});

describe("variety groups", () => {
  it("tomato and potato declare groups and have group-specific rules", () => {
    for (const species of ["tomato", "potato"] as const) {
      const file = load(species);
      expect(file.varietyGroups.length).toBeGreaterThanOrEqual(2);
      const groupRules = file.rules.filter((r) => !r.appliesTo.varietyGroups.includes("*"));
      expect(groupRules.length).toBeGreaterThan(0);
      // each group has at least one rule of its own
      for (const g of file.varietyGroups) {
        expect(
          groupRules.some((r) => r.appliesTo.varietyGroups.includes(g.id)),
          g.id,
        ).toBe(true);
      }
    }
  });
});

describe("coverage", () => {
  it("every species has a planting-or-sowing and a harvest rule", () => {
    for (const species of SPECIES) {
      const types = new Set(load(species).rules.map((r) => r.taskType));
      expect(types.has("harvest")).toBe(true);
      expect(types.has("sowing") || types.has("planting")).toBe(true);
    }
  });
  it("tomato and potato have a spraying rule", () => {
    for (const species of ["tomato", "potato"] as const) {
      expect(load(species).rules.some((r) => r.taskType === "spraying")).toBe(true);
    }
  });
});
