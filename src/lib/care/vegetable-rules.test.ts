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
