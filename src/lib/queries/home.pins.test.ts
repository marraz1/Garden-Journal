import { beforeEach, describe, expect, it, vi } from "vitest";

// #148 / #190: SQL-shape pins for `getHomeData`, in the style of pins.test.ts.
// The DB is replaced by a recorder so each query's WHERE / JOIN ON can be asserted.
const h = vi.hoisted(() => ({
  queries: [] as { table: unknown; where: unknown; joins: { table: unknown; on: unknown }[] }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  db: {
    select: () => {
      const q = { table: null as unknown, where: null as unknown, joins: [] as never[] };
      h.queries.push(q);
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      chain.from = (t: unknown) => {
        q.table = t;
        return chain;
      };
      chain.innerJoin = self;
      chain.leftJoin = (table: unknown, on: unknown) => {
        (q.joins as { table: unknown; on: unknown }[]).push({ table, on });
        return chain;
      };
      chain.where = (w: unknown) => {
        q.where = w;
        return chain;
      };
      chain.orderBy = self;
      chain.limit = async () => [];
      chain.then = (resolve: (v: unknown[]) => void) => resolve([]);
      return chain;
    },
  },
}));
vi.mock("@/lib/guards", () => ({ requireGardenAccess: async () => ({ role: "owner" }) }));
vi.mock("@/lib/queries/members", () => ({ getGarden: async () => null }));
vi.mock("@/lib/queries/plan-objects", () => ({ listPlanObjects: async () => [] }));
vi.mock("@/lib/dates", async (orig) => ({
  ...(await orig<typeof import("@/lib/dates")>()),
  todayInAppZone: () => "2026-12-22",
}));

import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { gardenObjects, plants, tasks } from "@/db/schema";
import { getHomeData } from "./home";

const sql = (x: unknown) => new PgDialect().sqlToQuery(x as never);
const reading = (table: unknown) => h.queries.filter((q) => q.table === table);
const joinOn = (q: (typeof h.queries)[number], name: string) =>
  sql(q.joins.find((j) => getTableName(j.table as never) === name)!.on);

beforeEach(() => {
  h.queries = [];
});

describe("getHomeData pins every query to the garden", () => {
  it("runs exactly the three expected queries (a new one needs its own pin)", async () => {
    await getHomeData("G1", "en");
    expect(h.queries).toHaveLength(3);
    expect(reading(tasks)).toHaveLength(1);
    expect(reading(plants)).toHaveLength(1);
    expect(reading(gardenObjects)).toHaveLength(1);
  });

  it("tasks: this garden, open only, due today or earlier; bed and object joins carry the garden", async () => {
    await getHomeData("G1", "en");
    const [q] = reading(tasks);
    const w = sql(q.where);
    expect(w.sql).toMatch(/"task"\."garden_id" = \$\d/);
    expect(w.sql).toMatch(/"task"\."status" = \$\d/);
    expect(w.sql).toMatch(/"task"\."due_date" <= \$\d/);
    expect(w.params).toEqual(["G1", "open", "2026-12-22"]);

    const bed = joinOn(q, "bed");
    expect(bed.sql).toMatch(/"bed"\."id" = "task"\."bed_id"/);
    expect(bed.sql).toMatch(/"bed"\."garden_id" = \$\d/);
    expect(bed.params).toEqual(["G1"]);

    const obj = joinOn(q, "garden_object");
    expect(obj.sql).toMatch(/"garden_object"\."id" = "task"\."object_id"/);
    expect(obj.sql).toMatch(/"garden_object"\."garden_id" = \$\d/);
    expect(obj.params).toEqual(["G1"]);
  });

  it("plants: reachable only through THIS garden's bed or object, not removed, dated from today", async () => {
    await getHomeData("G1", "en");
    const [q] = reading(plants);

    const bed = joinOn(q, "bed");
    expect(bed.sql).toMatch(/"bed"\."id" = "plant"\."bed_id"/);
    expect(bed.sql).toMatch(/"bed"\."garden_id" = \$\d/);
    expect(bed.params).toEqual(["G1"]);

    const obj = joinOn(q, "garden_object");
    expect(obj.sql).toMatch(/"garden_object"\."id" = "plant"\."object_id"/);
    expect(obj.sql).toMatch(/"garden_object"\."garden_id" = \$\d/);
    expect(obj.params).toEqual(["G1"]);

    // The plant has no garden_id of its own: a plant whose bed and object both
    // fall outside the garden must be dropped by the WHERE.
    const w = sql(q.where);
    expect(w.sql).toContain('"bed"."id" is not null or "garden_object"."id" is not null');
    expect(w.sql).toMatch(/"plant"\."status" <> \$\d/);
    expect(w.sql).toContain('"plant"."expected_harvest_date" is not null');
    expect(w.sql).toMatch(/"plant"\."expected_harvest_date" >= \$\d/);
    expect(w.params).toEqual(["removed", "2026-12-22"]);
  });

  it("trees and shrubs: this garden only, kind tree/bush, with a harvest window", async () => {
    await getHomeData("G1", "en");
    const [q] = reading(gardenObjects);
    const w = sql(q.where);
    expect(w.sql).toMatch(/"garden_object"\."garden_id" = \$\d/);
    expect(w.sql).toMatch(/"garden_object"\."kind" in \(\$\d, \$\d\)/);
    expect(w.sql).toContain('"plant_catalog"."harvest_from_month" is not null');
    expect(w.sql).toContain('"plant_catalog"."harvest_to_month" is not null');
    expect(w.params).toEqual(["G1", "tree", "bush"]);
  });
});
