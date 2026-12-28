import { beforeEach, describe, expect, it, vi } from "vitest";

// SQL-shape pins for the V1 bed list, the "inside" species query and the cached
// getGarden. Records each select's FROM / WHERE / ORDER BY without a database.
const h = vi.hoisted(() => ({
  queries: [] as { table: unknown; where: unknown; order: unknown[] }[],
  selects: 0,
  rows: [] as unknown[][],
  cached: [] as unknown[],
  wrappers: new Map<unknown, unknown>(),
}));

vi.mock("react", () => ({
  cache: (fn: unknown) => {
    const wrapped = (...a: unknown[]) => (fn as (...x: unknown[]) => unknown)(...a);
    h.cached.push(fn);
    h.wrappers.set(fn, wrapped);
    return wrapped;
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => ({ requireGardenAccess: vi.fn() }));
vi.mock("@/db", () => ({
  db: {
    select: () => {
      const q = { table: null as unknown, where: null as unknown, order: [] as unknown[] };
      h.queries.push(q);
      const i = h.selects++;
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      chain.from = (t: unknown) => {
        q.table = t;
        return chain;
      };
      chain.innerJoin = self;
      chain.leftJoin = self;
      chain.where = (w: unknown) => {
        q.where = w;
        return chain;
      };
      chain.orderBy = (...o: unknown[]) => {
        q.order = o;
        return chain;
      };
      chain.limit = async () => h.rows[i] ?? [];
      chain.then = (resolve: (v: unknown[]) => void) => resolve(h.rows[i] ?? []);
      return chain;
    },
  },
}));

import { PgDialect } from "drizzle-orm/pg-core";
import { requireGardenAccess } from "@/lib/guards";
import { beds, plants } from "@/db/schema";
import { listBedsWithPlants } from "./beds";
import { listV1GridBeds } from "./v1-beds";
import { getGarden } from "./members";
import { listPlanObjectInfo } from "./plan-objects";

const sql = (x: unknown) => new PgDialect().sqlToQuery(x as never);

beforeEach(() => {
  h.queries = [];
  h.selects = 0;
  h.rows = [];
  vi.mocked(requireGardenAccess).mockReset();
});

describe("listBedsWithPlants", () => {
  it("authorises (view) before any query, and a non-member reads nothing", async () => {
    await listBedsWithPlants("G1", "lt");
    expect(requireGardenAccess).toHaveBeenCalledWith("G1", "view");

    h.selects = 0;
    vi.mocked(requireGardenAccess).mockRejectedValueOnce(new Error("Garden not found"));
    await expect(listBedsWithPlants("G2", "lt")).rejects.toThrow("Garden not found");
    expect(h.selects).toBe(0);
  });

  it("excludes V2 bed detail rows from both the beds and the plants query", async () => {
    await listBedsWithPlants("G1", "lt");
    const [bedsQ, plantsQ] = h.queries;
    expect(bedsQ.table).toBe(beds);
    expect(sql(bedsQ.where).sql).toMatch(/"bed"\."object_id" is null/i);
    expect(sql(bedsQ.where).params).toEqual(["G1"]);
    expect(plantsQ.table).toBe(plants);
    expect(sql(plantsQ.where).sql).toMatch(/"bed"\."object_id" is null/i);
  });
});

describe("listV1GridBeds", () => {
  it("lists only this garden's V1 grid beds (object_id is null), never V2 bed detail rows", async () => {
    await listV1GridBeds("G1");
    const [q] = h.queries;
    expect(q.table).toBe(beds);
    expect(sql(q.where).sql).toMatch(/"garden_id" = \$1/);
    expect(sql(q.where).sql).toMatch(/"object_id" is null/i);
    expect(sql(q.where).params).toEqual(["G1"]);
  });
});

describe("listPlanObjectInfo inside-species query", () => {
  it("orders deterministically (created_at, then id)", async () => {
    await listPlanObjectInfo("G1", "lt");
    const inside = h.queries.find((q) => q.table === plants)!;
    expect(inside.order).toHaveLength(2);
    expect(inside.order).toEqual([plants.createdAt, plants.id]);
  });
});

describe("getGarden", () => {
  it("is wrapped in React cache() so one render pass runs it once", async () => {
    expect(h.cached).toHaveLength(1);
    const wrapped = h.cached[0] as (id: string) => Promise<unknown>;
    expect(getGarden).toBe(h.wrappers.get(wrapped));
    h.rows = [[{ id: "G1" }]];
    expect(await getGarden("G1")).toEqual({ id: "G1" });
    h.rows = [[]];
    h.selects = 0;
    expect(await getGarden("G2")).toBeNull();
  });

  it("authorises (view) before the query, and a non-member never reaches the row", async () => {
    h.rows = [[{ id: "G1" }]];
    await getGarden("G1");
    expect(requireGardenAccess).toHaveBeenCalledWith("G1", "view");

    h.selects = 0;
    vi.mocked(requireGardenAccess).mockRejectedValueOnce(new Error("Garden not found"));
    await expect(getGarden("G3")).rejects.toThrow("Garden not found");
    expect(h.selects).toBe(0);
  });
});
