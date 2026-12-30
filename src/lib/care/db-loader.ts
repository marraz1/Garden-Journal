/**
 * AW-53: loads the care-rules dataset (data/care-rules/*.json + data/varieties.json)
 * into Postgres. Three layers so the risky parts are testable without a DB:
 *
 *  1. `readCareDataset`   reads and Zod-validates every file (throws, writes nothing).
 *  2. `buildCareRows`     pure mapping from validated data to table rows, keyed by stable ids.
 *  3. `writeCareRows`     one transaction of upserts (onConflictDoUpdate) plus pruning of
 *                         rows that no longer exist in the JSON, so a run mirrors the dataset
 *                         and a second run changes nothing.
 *
 * Run only through `npm run db:seed:care`; it is not part of the build or `db:seed`.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getTableColumns, notInArray, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { db as Db } from "@/db";
import {
  careRules,
  careSources,
  careSpecies,
  careVarieties,
  careVarietyGroups,
  type TaskType,
} from "@/db/schema";
import {
  careRuleSetSchema,
  checkVarietyGroups,
  normalizeVarietyName,
  varietiesFileSchema,
  type CareRuleSet,
  type VarietiesFile,
} from "./schema";

export type CareDataset = { ruleSet: CareRuleSet; varieties: VarietiesFile };

export type CareRows = {
  species: (typeof careSpecies.$inferInsert)[];
  groups: (typeof careVarietyGroups.$inferInsert)[];
  sources: (typeof careSources.$inferInsert)[];
  rules: (typeof careRules.$inferInsert)[];
  varieties: (typeof careVarieties.$inferInsert)[];
};

export class CareDatasetError extends Error {
  constructor(readonly problems: string[]) {
    super(`Care rules dataset is invalid (nothing was written):\n- ${problems.join("\n- ")}`);
    this.name = "CareDatasetError";
  }
}

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../../..");

/** Species files are `<species>.json`; `_*` are examples and rules.schema.json is generated. */
export function isRuleDataFile(name: string): boolean {
  return name.endsWith(".json") && !name.startsWith("_") && name !== "rules.schema.json";
}

/** Validates already-parsed JSON with the shared Zod schemas. Throws `CareDatasetError`. */
export function validateCareDataset(rawFiles: unknown[], rawVarieties: unknown): CareDataset {
  const problems: string[] = [];
  const ruleSet = careRuleSetSchema.safeParse(rawFiles);
  if (!ruleSet.success) {
    for (const i of ruleSet.error.issues) problems.push(`rules ${i.path.join(".")}: ${i.message}`);
  }
  const varieties = varietiesFileSchema.safeParse(rawVarieties);
  if (!varieties.success) {
    for (const i of varieties.error.issues) {
      problems.push(`varieties ${i.path.join(".")}: ${i.message}`);
    }
  }
  if (ruleSet.success && varieties.success) {
    problems.push(...checkVarietyGroups(varieties.data, ruleSet.data));
  }
  if (problems.length > 0 || !ruleSet.success || !varieties.success) {
    throw new CareDatasetError(problems);
  }
  return { ruleSet: ruleSet.data, varieties: varieties.data };
}

/** Reads and validates the dataset from disk. Unparseable JSON is reported like any other problem. */
export function readCareDataset(root: string = DEFAULT_ROOT): CareDataset {
  const dir = path.join(root, "data", "care-rules");
  const rawFiles: unknown[] = [];
  const parseProblems: string[] = [];
  const read = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as unknown;
    } catch (error) {
      parseProblems.push(`${path.basename(file)}: ${(error as Error).message}`);
      return null;
    }
  };
  for (const name of readdirSync(dir).filter(isRuleDataFile).sort()) {
    rawFiles.push(read(path.join(dir, name)));
  }
  const rawVarieties = read(path.join(root, "data", "varieties.json"));
  if (parseProblems.length > 0) throw new CareDatasetError(parseProblems);
  return validateCareDataset(rawFiles, rawVarieties);
}

/** Stable across runs: identical (url, title, retrieved) always yields the same id. */
export function sourceId(source: { url: string; title: string; retrieved: string }): string {
  return createHash("sha256")
    .update(JSON.stringify([source.url, source.title, source.retrieved]))
    .digest("hex")
    .slice(0, 24);
}

export function varietyId(species: string, name: string): string {
  return `${species}:${normalizeVarietyName(name)}`;
}

/** Pure: validated dataset in, rows keyed by stable ids out. Deterministic and sorted. */
export function buildCareRows({ ruleSet, varieties }: CareDataset): CareRows {
  const files = [...ruleSet].sort((a, b) => a.species.localeCompare(b.species));
  const sources = new Map<string, typeof careSources.$inferInsert>();
  const rows: CareRows = { species: [], groups: [], sources: [], rules: [], varieties: [] };

  for (const file of files) {
    rows.species.push({
      id: file.species,
      nameEn: file.names.en,
      nameLt: file.names.lt,
      latin: file.latin,
      catalogName: file.catalogName,
    });
    for (const g of file.varietyGroups) {
      rows.groups.push({
        speciesId: file.species,
        groupId: g.id,
        labelEn: g.label.en,
        labelLt: g.label.lt,
      });
    }
    for (const r of file.rules) {
      const sid = sourceId(r.source);
      if (!sources.has(sid)) sources.set(sid, { id: sid, ...r.source });
      rows.rules.push({
        id: r.id,
        speciesId: file.species,
        taskType: r.taskType as TaskType,
        varietyGroups: r.appliesTo.varietyGroups,
        ageMinYears: r.appliesTo.ageYears?.min ?? null,
        ageMaxYears: r.appliesTo.ageYears?.max ?? null,
        regions: r.appliesTo.regions,
        windowFrom: r.window.from,
        windowTo: r.window.to,
        recurrence: r.recurrence,
        titleEn: r.title.en,
        titleLt: r.title.lt,
        reasonEn: r.reason.en,
        reasonLt: r.reason.lt,
        springShiftable: r.springShiftable,
        sourceId: sid,
        safety: r.safety,
      });
    }
  }
  rows.sources = [...sources.values()].sort((a, b) => a.id.localeCompare(b.id));
  rows.varieties = varieties.varieties
    .map((v) => ({
      id: varietyId(v.species, v.name),
      speciesId: v.species,
      name: v.name,
      groupId: v.group,
      aliases: v.aliases,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return rows;
}

export type CareCounts = Record<keyof CareRows, number>;

export function countCareRows(rows: CareRows): CareCounts {
  return {
    species: rows.species.length,
    groups: rows.groups.length,
    sources: rows.sources.length,
    rules: rows.rules.length,
    varieties: rows.varieties.length,
  };
}

const CHUNK = 200;
function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}
/** Overwrites every non-key column from the incoming row: `excluded.<col>`. */
function excludedSet(table: PgTable, keys: string[]): Record<string, ReturnType<typeof sql.raw>> {
  const set: Record<string, ReturnType<typeof sql.raw>> = {};
  for (const [prop, col] of Object.entries(getTableColumns(table))) {
    const name = (col as { name?: string })?.name;
    if (typeof name === "string" && !keys.includes(prop)) {
      set[prop] = sql.raw(`excluded."${name}"`);
    }
  }
  return set;
}

/**
 * One transaction: upsert parents before children, then prune what the JSON no
 * longer contains. Re-running with the same rows is a no-op in effect.
 */
export async function writeCareRows(db: typeof Db, rows: CareRows): Promise<void> {
  await db.transaction(async (tx) => {
    for (const part of chunks(rows.species)) {
      await tx
        .insert(careSpecies)
        .values(part)
        .onConflictDoUpdate({ target: careSpecies.id, set: excludedSet(careSpecies, ["id"]) });
    }
    for (const part of chunks(rows.groups)) {
      await tx
        .insert(careVarietyGroups)
        .values(part)
        .onConflictDoUpdate({
          target: [careVarietyGroups.speciesId, careVarietyGroups.groupId],
          set: excludedSet(careVarietyGroups, ["speciesId", "groupId"]),
        });
    }
    for (const part of chunks(rows.sources)) {
      await tx
        .insert(careSources)
        .values(part)
        .onConflictDoUpdate({ target: careSources.id, set: excludedSet(careSources, ["id"]) });
    }
    for (const part of chunks(rows.rules)) {
      await tx
        .insert(careRules)
        .values(part)
        .onConflictDoUpdate({ target: careRules.id, set: excludedSet(careRules, ["id"]) });
    }
    for (const part of chunks(rows.varieties)) {
      await tx
        .insert(careVarieties)
        .values(part)
        .onConflictDoUpdate({ target: careVarieties.id, set: excludedSet(careVarieties, ["id"]) });
    }

    // Prune: the DB mirrors the dataset. Children first; species cascade the rest.
    await tx.delete(careVarieties).where(
      notInArray(
        careVarieties.id,
        rows.varieties.map((v) => v.id),
      ),
    );
    await tx.delete(careRules).where(
      notInArray(
        careRules.id,
        rows.rules.map((r) => r.id),
      ),
    );
    await tx.delete(careVarietyGroups).where(
      notInArray(
        sql`${careVarietyGroups.speciesId} || ':' || ${careVarietyGroups.groupId}`,
        rows.groups.map((g) => `${g.speciesId}:${g.groupId}`),
      ),
    );
    await tx.delete(careSpecies).where(
      notInArray(
        careSpecies.id,
        rows.species.map((s) => s.id),
      ),
    );
    await tx.delete(careSources).where(
      notInArray(
        careSources.id,
        rows.sources.map((s) => s.id),
      ),
    );
  });
}

/** Read, validate, then write. Validation failures throw before any DB call. */
export async function loadCareRules(db: typeof Db, root?: string): Promise<CareCounts> {
  const rows = buildCareRows(readCareDataset(root));
  await writeCareRows(db, rows);
  return countCareRows(rows);
}
