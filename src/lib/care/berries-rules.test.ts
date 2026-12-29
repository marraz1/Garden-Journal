import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { speciesRuleFileSchema } from "./schema";

const root = path.resolve(import.meta.dirname, "../../..");
const BERRIES = ["red-currant", "black-currant", "gooseberry", "raspberry", "strawberry"] as const;

function load(species: string) {
  const raw = JSON.parse(readFileSync(path.join(root, `data/care-rules/${species}.json`), "utf8"));
  return speciesRuleFileSchema.parse(raw);
}

describe.each(BERRIES)("berry rules: %s", (species) => {
  const file = load(species);

  it("filename equals species and has the expected names", () => {
    expect(file.species).toBe(species);
    expect(file.rules.length).toBeGreaterThanOrEqual(5);
  });

  it("rule ids are unique and prefixed with the species", () => {
    const ids = file.rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith(`${species}.`)).toBe(true);
  });

  it("every rule has a source with the agreed retrieval date", () => {
    for (const r of file.rules) {
      expect(r.source.title.length).toBeGreaterThan(2);
      expect(r.source.url).toMatch(/^https:\/\//);
      expect(r.source.retrieved).toBe("2026-12-29");
    }
  });

  it("only spring-driven rules are springShiftable (no autumn or harvest-end shifts)", () => {
    for (const r of file.rules) {
      if (r.springShiftable) expect(r.window.from <= "06-30").toBe(true);
    }
  });
});

describe("berry spraying and catalog links", () => {
  it("only the raspberry bud-moth rule is a spraying rule", () => {
    const sprays = BERRIES.flatMap((sp) =>
      load(sp)
        .rules.filter((r) => r.taskType === "spraying")
        .map((r) => r.id),
    );
    expect(sprays).toEqual(["raspberry.spray.bud-moth"]);
  });

  it("sets catalogName only where the plant catalog has an entry", () => {
    expect(load("red-currant").catalogName).toBeNull();
    expect(load("strawberry").catalogName).toBe("Braškės");
    expect(load("raspberry").catalogName).toBe("Avietės");
    expect(load("black-currant").catalogName).toBe("Juodieji serbentai");
    expect(load("gooseberry").catalogName).toBe("Agrastai");
  });
});

describe("berry variety groups", () => {
  it.each([
    ["raspberry", ["summer", "autumn"]],
    ["strawberry", ["june-bearing", "everbearing"]],
  ] as const)("%s declares groups and has rules that differ by group", (species, groups) => {
    const file = load(species);
    expect(file.varietyGroups.map((g) => g.id)).toEqual(groups);
    for (const g of groups) {
      expect(file.rules.some((r) => r.appliesTo.varietyGroups.includes(g))).toBe(true);
    }
  });

  it.each(["red-currant", "black-currant", "gooseberry"] as const)(
    "%s declares no groups",
    (species) => {
      expect(load(species).varietyGroups).toEqual([]);
    },
  );
});
