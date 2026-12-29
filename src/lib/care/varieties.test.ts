import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCarePlan } from "./plan";
import { UNMAPPED, createVarietyResolver } from "./rules";
import {
  checkVarietyGroups,
  normalizeVarietyName,
  speciesRuleFileSchema,
  varietiesFileSchema,
  type CareRuleSet,
  type VarietiesFile,
} from "./schema";

const ROOT = process.cwd();
const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const varieties: VarietiesFile = varietiesFileSchema.parse(readJson("data/varieties.json"));

// Rule files are authored in separate stories (AW-11/12/13); check whichever are present.
const RULE_SPECIES = [
  "apple",
  "pear",
  "plum",
  "cherry",
  "raspberry",
  "strawberry",
  "tomato",
  "potato",
];
const ruleSet: CareRuleSet = RULE_SPECIES.filter((s) =>
  existsSync(join(ROOT, `data/care-rules/${s}.json`)),
).map((s) => speciesRuleFileSchema.parse(readJson(`data/care-rules/${s}.json`)));
const hasFruitRules = ["apple", "pear"].every((s) => ruleSet.some((f) => f.species === s));

const resolve = createVarietyResolver(varieties);

describe("data/varieties.json", () => {
  it("passes the guarded schema (no alias collisions per species after normalisation)", () => {
    expect(varietiesFileSchema.safeParse(readJson("data/varieties.json")).success).toBe(true);
  });

  it("covers the AW-14 minimums for apple and pear", () => {
    const count = (species: string) => varieties.varieties.filter((v) => v.species === species);
    const byGroup = (species: string, group: string) =>
      count(species).filter((v) => v.group === group).length;
    expect(count("apple")).toHaveLength(58);
    expect(count("pear")).toHaveLength(20);
    expect([
      byGroup("apple", "summer"),
      byGroup("apple", "autumn"),
      byGroup("apple", "winter"),
    ]).toEqual([14, 16, 28]);
    expect([byGroup("pear", "summer"), byGroup("pear", "autumn")]).toEqual([10, 10]);
    for (const group of ["summer", "autumn", "winter"]) {
      expect(count("apple").some((v) => v.group === group)).toBe(true);
    }
  });

  it("covers the AW-14b berry and vegetable mappings (counts per species and group)", () => {
    const n = (species: string, group: string) =>
      varieties.varieties.filter((v) => v.species === species && v.group === group).length;
    expect([n("raspberry", "summer"), n("raspberry", "autumn")]).toEqual([4, 4]);
    expect([n("strawberry", "june-bearing"), n("strawberry", "everbearing")]).toEqual([4, 2]);
    expect([n("tomato", "determinate"), n("tomato", "indeterminate")]).toEqual([7, 6]);
    expect([n("potato", "early"), n("potato", "maincrop")]).toEqual([4, 2]);
  });

  it("declares every mapped group in the species rule file (all four species present)", () => {
    for (const species of ["raspberry", "strawberry", "tomato", "potato"]) {
      const file = ruleSet.find((f) => f.species === species);
      expect(file, species).toBeDefined();
      const ids = new Set(file?.varietyGroups.map((g) => g.id));
      const used = varieties.varieties.filter((v) => v.species === species);
      expect(used.length, species).toBeGreaterThan(0);
      for (const v of used) expect(ids.has(v.group), `${species}:${v.name}`).toBe(true);
    }
  });

  it("uses only groups that exist in the species rule files that are present", () => {
    const present = new Set(ruleSet.map((f) => f.species));
    const scoped: VarietiesFile = {
      ...varieties,
      varieties: varieties.varieties.filter((v) => present.has(v.species)),
    };
    expect(checkVarietyGroups(scoped, ruleSet)).toEqual([]);
  });

  it("flags a group that the rule file does not declare", () => {
    const bad: VarietiesFile = {
      schemaVersion: 1,
      varieties: [{ name: "X", species: "apple", group: "no-such-group", aliases: [] }],
    };
    const apple = ruleSet.find((f) => f.species === "apple");
    if (apple) expect(checkVarietyGroups(bad, [apple])).toHaveLength(1);
  });
});

describe("variety resolver on the real data", () => {
  it("maps cultivars from the LAMMC list to their group", () => {
    expect(resolve("apple", "Poema")).toBe("summer");
    expect(resolve("apple", "Alemanda")).toBe("summer");
    expect(resolve("apple", "Bosanova")).toBe("autumn");
    expect(resolve("apple", "Lauda")).toBe("winter");
  });

  it("is case and diacritic insensitive, including Lithuanian letters", () => {
    expect(resolve("apple", "ANTONOVKA")).toBe("autumn");
    expect(resolve("apple", "antonovka")).toBe("autumn");
    expect(resolve("apple", "Paprastasis antaninis")).toBe("autumn");
    expect(resolve("apple", "  zemaiciu   grietininis ")).toBe("autumn");
    expect(resolve("apple", "ŽEMAIČIŲ GRIETININIS")).toBe("autumn");
    expect(resolve("pear", "jurate")).toBe("summer");
    expect(resolve("pear", "Konferencija")).toBe("autumn");
    expect(resolve("pear", "conference")).toBe("autumn");
  });

  it("returns unmapped for unknown cultivars, null, and a cultivar of the wrong species", () => {
    expect(resolve("apple", "Nonexistent Beauty")).toBe(UNMAPPED);
    expect(resolve("apple", null)).toBe(UNMAPPED);
    expect(resolve("pear", "Poema")).toBe(UNMAPPED);
    expect(resolve("plum", "Melba")).toBe(UNMAPPED);
  });

  it("resolves the berry and vegetable cultivars used by the demo garden", () => {
    expect(resolve("tomato", "Slapukai BS")).toBe("determinate");
    expect(resolve("tomato", "Dručiai")).toBe("indeterminate");
    expect(resolve("tomato", "druciai")).toBe("indeterminate");
    expect(resolve("potato", "VB Venta")).toBe("early");
    expect(resolve("potato", "rodeo")).toBe("maincrop");
    expect(resolve("raspberry", "Glen Ample")).toBe("summer");
    expect(resolve("raspberry", "Polka")).toBe("autumn");
    expect(resolve("strawberry", "Polka")).toBe("june-bearing");
    expect(resolve("strawberry", "Murano")).toBe("everbearing");
  });

  it("keeps same-named cultivars of different species apart", () => {
    expect(resolve("potato", "Polka")).toBe(UNMAPPED);
    expect(resolve("tomato", "Venta")).toBe(UNMAPPED);
  });

  it("every name and alias resolves to its own entry's group", () => {
    for (const v of varieties.varieties) {
      for (const label of [v.name, ...v.aliases]) {
        expect(resolve(v.species, label), `${v.species}:${label}`).toBe(v.group);
        expect(resolve(v.species, label.toUpperCase())).toBe(v.group);
        expect(resolve(v.species, normalizeVarietyName(label))).toBe(v.group);
      }
    }
  });
});

describe.skipIf(!hasFruitRules)("care plan with real apple/pear rules and varieties", () => {
  const garden = {
    region: "LT-central",
    beds: [{ id: "bed1", name: "Orchard" }],
    plants: [
      {
        id: "a-summer",
        species: "apple",
        variety: "Melba",
        plantedYear: 2015,
        bedId: "bed1",
        quantity: 1,
      },
      {
        id: "a-winter",
        species: "apple",
        variety: "Lauda",
        plantedYear: 2015,
        bedId: "bed1",
        quantity: 1,
      },
      {
        id: "a-unknown",
        species: "apple",
        variety: "Mystery",
        plantedYear: 2015,
        bedId: "bed1",
        quantity: 1,
      },
      {
        id: "p-autumn",
        species: "pear",
        variety: "Conference",
        plantedYear: 2015,
        bedId: "bed1",
        quantity: 1,
      },
    ],
    tasks: [],
  };

  const out = buildCarePlan({
    garden,
    rules: ruleSet,
    today: "2026-01-15",
    resolveVariety: resolve,
  });

  const harvestFor = (plantId: string) =>
    out.proposed.filter((p) => p.plantId === plantId && p.ruleId.includes(".harvest."));

  it("gives each mapped plant only the harvest rule of its own group", () => {
    expect(harvestFor("a-summer").map((p) => p.ruleId)).toEqual(["apple.harvest.summer"]);
    expect(harvestFor("a-winter").map((p) => p.ruleId)).toEqual(["apple.harvest.winter"]);
    expect(harvestFor("p-autumn").map((p) => p.ruleId)).toEqual(["pear.harvest.autumn"]);
  });

  it("skips other groups' harvest rules as variety-group-mismatch", () => {
    const skipped = out.skipped.filter(
      (s) => s.plantId === "a-summer" && s.ruleId?.includes(".harvest."),
    );
    expect(skipped.map((s) => s.ruleId)).toEqual(
      expect.arrayContaining(["apple.harvest.autumn", "apple.harvest.winter"]),
    );
    expect(skipped.every((s) => s.reason === "variety-group-mismatch")).toBe(true);
  });

  it("gives an unmapped cultivar no group-specific harvest rule and a warning", () => {
    expect(harvestFor("a-unknown")).toEqual([]);
    expect(out.warnings.some((w) => w.includes("Mystery"))).toBe(true);
  });
});
