import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildCareRows,
  CareDatasetError,
  countCareRows,
  isRuleDataFile,
  loadCareRules,
  readCareDataset,
  sourceId,
  validateCareDataset,
  varietyId,
} from "./db-loader";

const realRoot = path.resolve(import.meta.dirname, "../../..");

const src = { title: "Source title", url: "https://example.org/a", retrieved: "2026-01-02" };
const rule = (over: Record<string, unknown> = {}) => ({
  id: "apple.prune.formative",
  taskType: "pruning",
  appliesTo: { varietyGroups: ["summer"], ageYears: { min: 1, max: 4 } },
  window: { from: "03-01", to: "03-31" },
  recurrence: null,
  title: { en: "Prune", lt: "Genėti" },
  reason: { en: "Because", lt: "Nes" },
  springShiftable: true,
  source: src,
  ...over,
});
const file = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  species: "apple",
  names: { en: "Apple", lt: "Obelis" },
  latin: "Malus domestica",
  catalogName: null,
  varietyGroups: [{ id: "summer", label: { en: "Summer", lt: "Vasarinės" } }],
  rules: [
    rule(),
    rule({ id: "apple.harvest.any", taskType: "harvest", appliesTo: undefined, source: src }),
  ],
  ...over,
});
const varieties = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  varieties: [{ name: "Žaliasis  Kauliukas", species: "apple", group: "summer", aliases: ["ZK"] }],
  ...over,
});

describe("validateCareDataset", () => {
  it("accepts valid data", () => {
    const d = validateCareDataset([file()], varieties());
    expect(d.ruleSet).toHaveLength(1);
  });

  it("fails with all problems and does not return data", () => {
    expect(() =>
      validateCareDataset([file({ latin: "x" })], varieties({ schemaVersion: 2 })),
    ).toThrow(CareDatasetError);
    try {
      validateCareDataset([file({ latin: "x" })], varieties({ schemaVersion: 2 }));
    } catch (e) {
      expect((e as CareDatasetError).problems.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("rejects a variety mapped to an undeclared group", () => {
    expect(() =>
      validateCareDataset(
        [file()],
        varieties({ varieties: [{ name: "X", species: "apple", group: "winter" }] }),
      ),
    ).toThrow(CareDatasetError);
  });

  it("rejects duplicate species and unknown keys", () => {
    expect(() => validateCareDataset([file(), file()], varieties())).toThrow(CareDatasetError);
    expect(() => validateCareDataset([file({ extra: 1 })], varieties())).toThrow(CareDatasetError);
  });
});

describe("buildCareRows", () => {
  const ds = validateCareDataset([file()], varieties());

  it("maps rules, groups, sources and varieties to rows with stable ids", () => {
    const rows = buildCareRows(ds);
    expect(rows.species).toEqual([
      {
        id: "apple",
        nameEn: "Apple",
        nameLt: "Obelis",
        latin: "Malus domestica",
        catalogName: null,
      },
    ]);
    expect(rows.groups).toEqual([
      { speciesId: "apple", groupId: "summer", labelEn: "Summer", labelLt: "Vasarinės" },
    ]);
    const prune = rows.rules.find((r) => r.id === "apple.prune.formative")!;
    expect(prune).toMatchObject({
      speciesId: "apple",
      taskType: "pruning",
      varietyGroups: ["summer"],
      ageMinYears: 1,
      ageMaxYears: 4,
      windowFrom: "03-01",
      windowTo: "03-31",
      recurrence: null,
      springShiftable: true,
      safety: null,
    });
    const any = rows.rules.find((r) => r.id === "apple.harvest.any")!;
    expect(any).toMatchObject({ varietyGroups: ["*"], ageMinYears: null, ageMaxYears: null });
    expect(any.regions).toEqual(["LT-central"]);
    expect(rows.varieties).toEqual([
      {
        id: "apple:zaliasis kauliukas",
        speciesId: "apple",
        name: "Žaliasis  Kauliukas",
        groupId: "summer",
        aliases: ["ZK"],
      },
    ]);
  });

  it("collapses identical sources into one row referenced by every rule", () => {
    const rows = buildCareRows(ds);
    expect(rows.sources).toHaveLength(1);
    expect(rows.rules.every((r) => r.sourceId === rows.sources[0].id)).toBe(true);
  });

  it("is deterministic and idempotent: same input, same rows, unique keys", () => {
    const a = buildCareRows(ds);
    const b = buildCareRows(validateCareDataset([file()], varieties()));
    expect(b).toEqual(a);
    for (const ids of [a.rules.map((r) => r.id), a.sources.map((s) => s.id)]) {
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("derives ids only from content", () => {
    expect(sourceId(src)).toBe(sourceId({ ...src }));
    expect(sourceId(src)).not.toBe(sourceId({ ...src, retrieved: "2026-01-03" }));
    expect(varietyId("apple", " Žaliasis  KAULIUKAS")).toBe("apple:zaliasis kauliukas");
  });
});

describe("the real dataset", () => {
  it("loads, maps to unique stable ids and matches the file contents", () => {
    const ds = readCareDataset(realRoot);
    const rows = buildCareRows(ds);
    const counts = countCareRows(rows);
    expect(counts.species).toBe(ds.ruleSet.length);
    expect(counts.rules).toBe(ds.ruleSet.reduce((n, f) => n + f.rules.length, 0));
    expect(counts.varieties).toBe(ds.varieties.varieties.length);
    expect(new Set(rows.rules.map((r) => r.id)).size).toBe(counts.rules);
    expect(new Set(rows.varieties.map((v) => v.id)).size).toBe(counts.varieties);
    expect(buildCareRows(readCareDataset(realRoot))).toEqual(rows);
  });

  it("skips example and generated json files", () => {
    expect(isRuleDataFile("_example.json")).toBe(false);
    expect(isRuleDataFile("rules.schema.json")).toBe(false);
    expect(isRuleDataFile("CHANGELOG.md")).toBe(false);
    expect(isRuleDataFile("apple.json")).toBe(true);
  });
});

describe("loadCareRules failure behaviour", () => {
  function tempRoot(files: Record<string, string>, varietiesJson: string) {
    const root = mkdtempSync(path.join(tmpdir(), "care-"));
    mkdirSync(path.join(root, "data", "care-rules"), { recursive: true });
    for (const [n, c] of Object.entries(files)) {
      writeFileSync(path.join(root, "data", "care-rules", n), c);
    }
    writeFileSync(path.join(root, "data", "varieties.json"), varietiesJson);
    return root;
  }
  const dbSpy = () => {
    const transaction = vi.fn();
    return { transaction } as unknown as Parameters<typeof loadCareRules>[0] & {
      transaction: typeof transaction;
    };
  };

  it("throws on invalid data and never touches the database", async () => {
    const db = dbSpy();
    const root = tempRoot(
      { "apple.json": JSON.stringify(file({ latin: "x" })) },
      JSON.stringify(varieties()),
    );
    await expect(loadCareRules(db, root)).rejects.toBeInstanceOf(CareDatasetError);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("throws on malformed JSON and never touches the database", async () => {
    const db = dbSpy();
    const root = tempRoot({ "apple.json": "{ nope" }, JSON.stringify(varieties()));
    await expect(loadCareRules(db, root)).rejects.toThrow(/apple\.json/);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("writes through exactly one transaction for valid data", async () => {
    const calls: string[] = [];
    const chain: Record<string, unknown> = {};
    const tx = {
      insert: () => ({
        values: () => ({ onConflictDoUpdate: async () => void calls.push("upsert") }),
      }),
      delete: () => ({ where: async () => void calls.push("prune") }),
    };
    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)),
    } as unknown as Parameters<typeof loadCareRules>[0];
    void chain;
    const root = tempRoot({ "apple.json": JSON.stringify(file()) }, JSON.stringify(varieties()));
    const counts = await loadCareRules(db, root);
    expect(counts).toEqual({ species: 1, groups: 1, sources: 1, rules: 2, varieties: 1 });
    expect(
      (db as unknown as { transaction: ReturnType<typeof vi.fn> }).transaction,
    ).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c === "upsert")).toHaveLength(5);
    expect(calls.filter((c) => c === "prune")).toHaveLength(5);
  });
});
