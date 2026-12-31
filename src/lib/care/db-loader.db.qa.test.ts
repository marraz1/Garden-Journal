/**
 * DB-backed check for the care-rules loader (AW-53). NOT part of `npm test`:
 * runs only with RUN_DB_TESTS=1 and a DATABASE_URL on the Neon DEV branch
 * (host contains `ep-round-dawn`). Writes the real dataset (not user data).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/care/db-loader.db.qa.test.ts
 */
import { describe, expect, it } from "vitest";
import { count } from "drizzle-orm";

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");

describe.skipIf(!enabled)("care rules loader (dev branch)", () => {
  it("loading twice leaves identical row counts equal to the dataset", async () => {
    const { db } = await import("@/db");
    const S = await import("@/db/schema");
    const { loadCareRules } = await import("./db-loader");
    const tables = [
      S.careSpecies,
      S.careVarietyGroups,
      S.careSources,
      S.careRules,
      S.careVarieties,
    ] as const;
    const tally = async () =>
      Promise.all(tables.map(async (t) => (await db.select({ n: count() }).from(t))[0].n));

    const first = await loadCareRules(db);
    const afterFirst = await tally();
    const second = await loadCareRules(db);
    const afterSecond = await tally();

    expect(second).toEqual(first);
    expect(afterSecond).toEqual(afterFirst);
    expect(afterFirst).toEqual([
      first.species,
      first.groups,
      first.sources,
      first.rules,
      first.varieties,
    ]);
  }, 60_000);
});
