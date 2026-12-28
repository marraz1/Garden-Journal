import { beforeEach, describe, expect, it, vi } from "vitest";

// Records, per query, the table it reads FROM and the WHERE / JOIN ON it uses,
// so each garden pin can be asserted on the generated SQL.
const h = vi.hoisted(() => ({
  queries: [] as { table: unknown; where: unknown; joins: { table: unknown; on: unknown }[] }[],
  rows: new Map<unknown, unknown[]>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  db: {
    select: () => {
      const q = { table: null as unknown, where: null as unknown, joins: [] as never[] };
      h.queries.push(q);
      const rows = () => h.rows.get(q.table) ?? [];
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
      chain.limit = async () => rows();
      chain.then = (resolve: (v: unknown[]) => void) => resolve(rows());
      return chain;
    },
  },
}));

import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { gardenObjects, beds, progressLogs, tasks } from "@/db/schema";
import { getBedDetail } from "./bed-detail";
import { getObjectPage } from "./object-page";
import { listProgress } from "./progress";

const sql = (x: unknown) => new PgDialect().sqlToQuery(x as never);
const reading = (table: unknown) => h.queries.filter((q) => q.table === table);

beforeEach(() => {
  h.queries = [];
  h.rows = new Map();
});

describe("listProgress pins every join to the garden", () => {
  it("pins the garden_object join (name never leaks across gardens)", async () => {
    await listProgress("G1", "lt");
    const [main] = reading(progressLogs);
    const objOn = sql(
      main.joins.find((j) => getTableName(j.table as never) === "garden_object")!.on,
    );
    expect(objOn.sql).toBe(
      '("garden_object"."id" = "progress_log"."object_id" and "garden_object"."garden_id" = $1)',
    );
    expect(objOn.params).toEqual(["G1"]);
  });

  it("pins beds and plants (via its bed or its object)", async () => {
    await listProgress("G1", "lt");
    const [main] = reading(progressLogs);
    const on = (name: string) =>
      sql(main.joins.find((j) => getTableName(j.table as never) === name)!.on);

    const bedOn = on("bed");
    expect(bedOn.sql).toMatch(/"bed"\."garden_id" = \$\d/);
    expect(bedOn.params).toContain("G1");

    const plantOn = on("plant");
    expect(plantOn.sql).toMatch(/"plant"\."id" = "progress_log"\."plant_id"/);
    // Exact shape: the id match AND (in this garden's beds OR in its objects).
    expect(plantOn.sql).toBe(
      '("plant"."id" = "progress_log"."plant_id" and ("plant"."bed_id" in $1 or "plant"."object_id" in $2))',
    );
    // The two IN lists are subqueries over this garden's beds and objects.
    const bedSub = reading(beds).map((q) => sql(q.where));
    expect(bedSub).toHaveLength(1);
    expect(bedSub[0].sql).toMatch(/"bed"\."garden_id" = \$\d/);
    expect(bedSub[0].params).toEqual(["G1"]);
    const objSub = reading(gardenObjects).map((q) => sql(q.where));
    expect(objSub).toHaveLength(1);
    expect(objSub[0].sql).toMatch(/"garden_object"\."garden_id" = \$\d/);
    expect(objSub[0].params).toEqual(["G1"]);
  });
});

describe("getBedDetail pins the bed's tasks and entries to the bed's garden", () => {
  it("adds task.garden_id and progress_log.garden_id", async () => {
    h.rows.set(beds, [{ id: "bed1", gardenId: "G1", name: "b", gridW: 1, gridH: 1 }]);
    await getBedDetail("bed1", "lt");
    const t = sql(reading(tasks)[0].where);
    expect(t.sql).toMatch(/"task"\."bed_id" = \$\d/);
    expect(t.sql).toMatch(/"task"\."garden_id" = \$\d/);
    expect(t.params).toContain("G1");
    const l = sql(reading(progressLogs)[0].where);
    expect(l.sql).toMatch(/"progress_log"\."bed_id" = \$\d/);
    expect(l.sql).toMatch(/"progress_log"\."garden_id" = \$\d/);
    expect(l.params).toContain("G1");
  });
});

describe("getObjectPage pins tasks and entries to the object's garden", () => {
  it("adds garden_id to the task, entry and harvest-metrics queries", async () => {
    h.rows.set(gardenObjects, [
      {
        id: "o1",
        gardenId: "G1",
        kind: "bed",
        name: "n",
        catalogId: null,
        geometry: {},
        attributes: {},
      },
    ]);
    h.rows.set(beds, [{ id: "bed1", gardenId: "G1", name: "b", gridW: 1, gridH: 1 }]);
    await getObjectPage("o1", "lt");

    // The page's own tasks query is the one that also filters on object_id.
    const taskQs = reading(tasks).filter((q) => sql(q.where).sql.includes('"task"."object_id"'));
    expect(taskQs).toHaveLength(1);
    expect(sql(taskQs[0].where).sql).toMatch(/"task"\."garden_id" = \$\d/);

    const logQs = reading(progressLogs).filter((q) =>
      sql(q.where).sql.includes('"progress_log"."object_id"'),
    );
    expect(logQs).toHaveLength(2); // entries + harvest metrics
    for (const q of logQs) {
      const s = sql(q.where);
      expect(s.sql).toMatch(/"progress_log"\."garden_id" = \$\d/);
      expect(s.params).toContain("G1");
    }
  });
});
