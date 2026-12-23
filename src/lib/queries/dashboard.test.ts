import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  joins: [] as { table: unknown; on: unknown }[],
  froms: [] as unknown[],
  wheres: [] as { table: unknown; where: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  let current: unknown;
  chain.from = (t: unknown) => {
    current = t;
    h.froms.push(t);
    return chain;
  };
  chain.innerJoin = self;
  chain.leftJoin = (table: unknown, on: unknown) => {
    h.joins.push({ table, on });
    return chain;
  };
  chain.where = (w: unknown) => {
    h.wheres.push({ table: current, where: w });
    return chain;
  };
  chain.orderBy = self;
  chain.limit = async () => [];
  // count() queries are awaited after .where(), so make the chain thenable.
  chain.then = (resolve: (v: unknown[]) => void) => resolve([]);
  return { db: { select: () => chain } };
});

import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beds, plants, tasks } from "@/db/schema";
import { getDashboardData } from "./dashboard";

// The Home page reads only the counts, the week/overdue totals and the latest photo
// from here; the today list and harvest tiles come from getHomeData. Reading them again
// here was wasted work (#148), so pin that no such query comes back.
describe("getDashboardData runs only what the page uses", () => {
  it("issues no joins (today-tasks and harvest lists are gone)", async () => {
    h.joins = [];
    h.froms = [];
    const data = await getDashboardData("garden-1");
    const bedJoins = h.joins.filter((j) =>
      ["bed", "plant_catalog"].includes(getTableName(j.table as never)),
    );
    expect(bedJoins).toEqual([]);
    expect(Object.keys(data).sort()).toEqual([
      "counts",
      "latestPhoto",
      "overdueCount",
      "today",
      "weekTaskCount",
    ]);
    // five queries: overdue, week, latest photo, bed count, plant count.
    expect(h.froms).toHaveLength(5);
    expect(h.froms.filter((t) => t === tasks)).toHaveLength(2);
    expect(h.froms.filter((t) => t === plants)).toHaveLength(1);
  });

  // #193: a V2 bed detail row (beds.object_id set) is a map object, not a V1 bed. Both counts
  // exclude it, scoped to the garden; V1 rows (object_id null) are counted as before.
  it("counts only V1 beds and their plants: object_id IS NULL, scoped to the garden", async () => {
    h.wheres = [];
    h.froms = [];
    await getDashboardData("garden-1");
    const dialect = new PgDialect();
    const bedCount = h.wheres.find((w) => w.table === beds);
    const plantCount = h.wheres.find((w) => w.table === plants);
    expect(bedCount).toBeDefined();
    expect(plantCount).toBeDefined();
    for (const { where } of [bedCount!, plantCount!]) {
      const q = dialect.sqlToQuery(where as never);
      expect(q.sql).toContain('"bed"."object_id" is null');
      expect(q.sql).toContain('"bed"."garden_id" = $1');
      expect(q.params).toContain("garden-1");
    }
    expect(dialect.sqlToQuery(plantCount!.where as never).sql).toContain('"plant"."status" <> ');
  });
});
