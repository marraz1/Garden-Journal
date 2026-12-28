import { beforeEach, describe, expect, it, vi } from "vitest";

// #148 / #190: SQL-shape pins for `getHomeData`, in the style of pins.test.ts.
// The DB is replaced by a recorder so each query's WHERE / JOIN ON can be asserted.
const h = vi.hoisted(() => ({
  queries: [] as {
    table: unknown;
    where: unknown;
    joins: { table: unknown; on: unknown }[];
    legacy?: boolean;
    distinct?: boolean;
  }[],
  taskRows: [] as unknown[],
  legacyRows: [] as unknown[],
  datedRows: [] as unknown[],
  treeRows: [] as unknown[],
  gardenObjectsTable: null as unknown,
  tasksTable: null as unknown,
  plantsTable: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => {
  const start = (distinct: boolean) => () => {
    const q = {
      table: null as unknown,
      where: null as unknown,
      joins: [] as { table: unknown; on: unknown }[],
      legacy: false,
      distinct,
    };
    h.queries.push(q);
    // Only the tasks query and the legacy plant-name query (first join is an inner join on bed)
    // return rows; the others return nothing.
    const rows = (): unknown[] => {
      if (q.table === h.tasksTable) return h.taskRows;
      if (q.table === h.plantsTable && q.legacy) return h.legacyRows;
      if (q.table === h.plantsTable && q.distinct) return h.datedRows;
      if (q.table === h.gardenObjectsTable) return h.treeRows;
      return [];
    };
    const chain: Record<string, unknown> = {};
    const join = (inner: boolean) => (table: unknown, on: unknown) => {
      if (inner && q.joins.length === 0 && table === beds) q.legacy = true;
      q.joins.push({ table, on });
      return chain;
    };
    chain.from = (t: unknown) => {
      q.table = t;
      return chain;
    };
    chain.innerJoin = join(true);
    chain.leftJoin = join(false);
    chain.where = (w: unknown) => {
      q.where = w;
      return chain;
    };
    chain.orderBy = () => chain;
    chain.limit = async () => rows();
    chain.then = (resolve: (v: unknown[]) => void) => resolve(rows());
    return chain;
  };
  return { db: { select: start(false), selectDistinct: start(true) } };
});
vi.mock("@/lib/guards", () => ({ requireGardenAccess: async () => ({ role: "owner" }) }));
vi.mock("@/lib/queries/members", () => ({ getGarden: async () => null }));
vi.mock("@/lib/queries/plan-objects", () => ({ listPlanObjects: async () => [] }));
vi.mock("@/lib/dates", async (orig) => ({
  ...(await orig<typeof import("@/lib/dates")>()),
  todayInAppZone: () => "2026-12-22",
}));

import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beds, gardenObjects, plants, tasks } from "@/db/schema";
import { getHomeData } from "./home";

const sql = (x: unknown) => new PgDialect().sqlToQuery(x as never);
const reading = (table: unknown) => h.queries.filter((q) => q.table === table);
const joinOn = (q: (typeof h.queries)[number], name: string) =>
  sql(q.joins.find((j) => getTableName(j.table as never) === name)!.on);

beforeEach(() => {
  h.queries = [];
  h.taskRows = [];
  h.legacyRows = [];
  h.datedRows = [];
  h.treeRows = [];
  h.gardenObjectsTable = gardenObjects;
  h.tasksTable = tasks;
  h.plantsTable = plants;
});

describe("getHomeData pins every query to the garden", () => {
  it("runs exactly the four expected queries (a new one needs its own pin)", async () => {
    await getHomeData("G1", "en");
    expect(h.queries).toHaveLength(4);
    expect(reading(tasks)).toHaveLength(1);
    expect(reading(plants)).toHaveLength(2);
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

  it("dated objects: uncapped, pinned to this garden's object, not removed, dated from today", async () => {
    await getHomeData("G1", "en");
    const q = reading(plants)[1];
    const obj = joinOn(q, "garden_object");
    expect(obj.sql).toMatch(/"garden_object"\."id" = "plant"\."object_id"/);
    expect(obj.sql).toMatch(/"garden_object"\."garden_id" = \$\d/);
    expect(obj.params).toEqual(["G1"]);
    const w = sql(q.where);
    expect(w.sql).toMatch(/"plant"\."status" <> \$\d/);
    expect(w.sql).toMatch(/"plant"\."expected_harvest_date" >= \$\d/);
    expect(w.params).toEqual(["removed", "2026-12-22"]);
  });

  it("plant-only tasks: the legacy plant name comes through THIS garden's bed and tags the task", async () => {
    h.taskRows = [
      {
        id: "t1",
        title: "Water",
        dueDate: "2026-12-21",
        plantId: "P1",
        bedName: null,
        objectKind: null,
        objectName: null,
        objectCatalogName: null,
      },
    ];
    h.legacyRows = [{ id: "P1", catalogName: null, freeformName: "Carrot" }];
    const data = await getHomeData("G1", "en");
    expect(data.todayTasks[0].tag).toEqual({ kind: "plant", name: "Carrot" });

    const legacy = h.queries.find((q) => q.table === plants && q.legacy && q.joins.length === 2)!;
    const bed = joinOn(legacy, "bed");
    expect(bed.sql).toMatch(/"bed"\."id" = "plant"\."bed_id"/);
    expect(bed.sql).toMatch(/"bed"\."garden_id" = \$\d/);
    expect(bed.params).toEqual(["G1"]);
  });

  it("does not look plants up for tasks that already have a bed or an object", async () => {
    h.taskRows = [
      {
        id: "t1",
        title: "Water",
        dueDate: "2026-12-21",
        plantId: "P1",
        bedName: "Bed 1",
        objectKind: null,
        objectName: null,
        objectCatalogName: null,
      },
    ];
    await getHomeData("G1", "en");
    expect(h.queries).toHaveLength(4);
  });

  it("a tree whose dated plant is outside the display rows is not also listed by its season", async () => {
    h.treeRows = [{ id: "T1", kind: "tree", name: "Apple", catalogName: "Apple", from: 1, to: 2 }];
    // Control: no dated plant on the tree, so it is listed by its season.
    const before = await getHomeData("G1", "en");
    expect(before.harvest.map((x) => x.id)).toContain("T1");

    // The dated plant is NOT among the (limit 8) display rows, only in the uncapped set.
    h.queries = [];
    h.datedRows = [{ objectId: "T1" }];
    const after = await getHomeData("G1", "en");
    expect(after.harvest.map((x) => x.id)).not.toContain("T1");
  });
});
