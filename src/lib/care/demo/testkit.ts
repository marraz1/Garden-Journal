/** Test helpers (not a test file; Vitest only collects `*.test.ts`). */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  careRuleSetSchema,
  varietiesFileSchema,
  type CareRuleSet,
  type VarietiesFile,
} from "../schema";
import { createDemoState, type DemoState, type DemoStateOptions } from "./store";
import type { DemoStorage } from "./storage";

const dataDir = path.resolve(import.meta.dirname, "../../../../data");

export const seedJson: unknown = JSON.parse(
  readFileSync(path.join(dataDir, "demo-garden.json"), "utf8"),
);

export function loadRules(): CareRuleSet {
  const files = readdirSync(path.join(dataDir, "care-rules"))
    .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
    .sort();
  return careRuleSetSchema.parse(
    files.map((f) => JSON.parse(readFileSync(path.join(dataDir, "care-rules", f), "utf8"))),
  );
}

/** `data/varieties.json` lands with AW-14; null until it is on this branch. */
export function loadVarieties(): VarietiesFile | null {
  const file = path.join(dataDir, "varieties.json");
  return existsSync(file)
    ? varietiesFileSchema.parse(JSON.parse(readFileSync(file, "utf8")))
    : null;
}

export class MemoryStorage implements DemoStorage {
  readonly data = new Map<string, string>();
  failWrites = false;
  failReads = false;
  getItem(key: string): string | null {
    if (this.failReads) throw new Error("denied");
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new DOMException("quota", "QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

export const TODAY = "2026-06-10";

export function makeState(over: Partial<DemoStateOptions> & { now?: { value: string } } = {}): {
  state: DemoState;
  storage: MemoryStorage;
  now: { value: string };
} {
  const storage = new MemoryStorage();
  const now = over.now ?? { value: TODAY };
  const state = createDemoState({
    seed: seedJson,
    today: () => now.value,
    storage,
    ...over,
  });
  return { state, storage, now };
}
