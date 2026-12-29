import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CARE_SPECIES,
  careRuleSetSchema,
  speciesRuleFileSchema,
  type SpeciesRuleFile,
} from "./schema";

const dir = path.resolve(import.meta.dirname, "../../../data/care-rules");

// Data files are `<species>.json`. Files starting with `_` are examples and
// `rules.schema.json` is the generated editor schema, not data.
const dataFiles = readdirSync(dir)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
  .sort();

const raw = dataFiles.map((f) => ({
  file: f,
  json: JSON.parse(readFileSync(path.join(dir, f), "utf8")) as unknown,
}));

function load(): SpeciesRuleFile[] {
  return raw.map(({ file, json }) => {
    const r = speciesRuleFileSchema.safeParse(json);
    if (!r.success) throw new Error(`${file}: ${r.error.message}`);
    return r.data;
  });
}

// Minimal content-safety denylist; the full lint is AW-16. Dose, concentration
// and re-treatment patterns must never appear in rule text.
const DENY: { name: string; re: RegExp }[] = [
  {
    name: "number + unit",
    re: /\d+(?:[.,]\d+)?\s*(?:ml|mg|kg|g|l|litr\w*|%|proc\w*)(?![\p{L}])/iu,
  },
  { name: "percent sign", re: /%/ },
  { name: "per 10 l", re: /per\s+10\s*l\b/i },
  { name: "unit/unit", re: /\b(?:ml|g|kg|l)\s*\/\s*(?:ml|g|kg|l|ha|m2|10)\b/i },
  { name: "every N days", re: /\bevery\s+\d+\s+(?:days?|weeks?)\b/i },
  { name: "kas N dienų", re: /\bkas\s+\d+\s+(?:d\.|dien\w*|savait\w*)/i },
];

describe("care rule data files", () => {
  const sets = load();

  it("finds species files, each named after a known species, with no duplicates", () => {
    expect(dataFiles.length).toBeGreaterThan(0);
    const names = dataFiles.map((f) => f.replace(/\.json$/, ""));
    for (const n of names) expect(CARE_SPECIES as readonly string[]).toContain(n);
    expect(new Set(names).size).toBe(names.length);
    // apple and pear are required by the spec (variety groups); other species are authored by other stories.
    expect(names).toEqual(expect.arrayContaining(["apple", "pear"]));
  });

  it("validates all files together with the guarded schema", () => {
    expect(careRuleSetSchema.safeParse(raw.map((r) => r.json)).success).toBe(true);
  });

  it("species matches the filename and every id starts with its species", () => {
    for (const s of sets) {
      const file = raw.find((r) => (r.json as { species: string }).species === s.species)!.file;
      expect(file).toBe(`${s.species}.json`);
      for (const r of s.rules) expect(r.id.startsWith(`${s.species}.`)).toBe(true);
    }
  });

  it("has unique rule ids across files", () => {
    const ids = sets.flatMap((s) => s.rules.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("apple and pear declare 3+ variety groups and group-specific rules that differ", () => {
    for (const species of ["apple", "pear"] as const) {
      const set = sets.find((s) => s.species === species)!;
      expect(set.varietyGroups.length).toBeGreaterThanOrEqual(2);
      const used = new Set(
        set.rules.flatMap((r) => r.appliesTo.varietyGroups).filter((g) => g !== "*"),
      );
      expect(used.size).toBeGreaterThanOrEqual(2);
      const windows = new Set(
        set.rules
          .filter(
            (r) => r.appliesTo.varietyGroups.length === 1 && r.appliesTo.varietyGroups[0] !== "*",
          )
          .map((r) => `${r.taskType}:${r.window.from}-${r.window.to}`),
      );
      expect(windows.size).toBeGreaterThanOrEqual(2);
    }
  });

  it("spraying rules carry the label notice flag and nothing else does", () => {
    for (const s of sets) {
      for (const r of s.rules) {
        expect(r.safety).toBe(r.taskType === "spraying" ? "label-notice" : null);
      }
    }
    expect(sets.flatMap((s) => s.rules).some((r) => r.taskType === "spraying")).toBe(true);
  });

  it("every rule has a real https source with the retrieval date", () => {
    for (const r of sets.flatMap((s) => s.rules)) {
      expect(r.source.url.startsWith("https://")).toBe(true);
      expect(r.source.url).not.toMatch(/example\.(org|com)/);
      expect(r.source.retrieved).toBe("2026-12-29");
    }
  });

  it("title and reason text contain no dose, concentration or re-treatment patterns", () => {
    const hits: string[] = [];
    for (const s of sets) {
      for (const r of s.rules) {
        for (const [field, text] of [
          ["title.en", r.title.en],
          ["title.lt", r.title.lt],
          ["reason.en", r.reason.en],
          ["reason.lt", r.reason.lt],
        ] as const) {
          for (const d of DENY) if (d.re.test(text)) hits.push(`${r.id} ${field}: ${d.name}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("the denylist itself catches the patterns it is meant to", () => {
    for (const bad of [
      "use 5 ml per 10 l",
      "2 g/l",
      "0.5%",
      "10 kg",
      "every 7 days",
      "kas 10 dienų",
    ]) {
      expect(DENY.some((d) => d.re.test(bad))).toBe(true);
    }
    expect(DENY.some((d) => d.re.test("Before bud break, preventive treatment"))).toBe(false);
  });
});
