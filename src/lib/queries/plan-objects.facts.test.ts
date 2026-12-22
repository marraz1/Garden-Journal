import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  calls: [] as string[],
  results: [] as unknown[][],
  wheres: [] as unknown[],
  guard: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => ({
  requireGardenAccess: (...a: unknown[]) => {
    h.calls.push("guard");
    return h.guard(...a);
  },
}));
vi.mock("@/db", () => {
  const chain = (rows: () => unknown[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "innerJoin", "groupBy", "limit", "orderBy"]) c[m] = () => c;
    c.where = (w: unknown) => {
      h.wheres.push(w);
      return c;
    };
    c.then = (res: (v: unknown) => unknown) => Promise.resolve(rows()).then(res);
    return c;
  };
  return {
    db: {
      select: () => {
        h.calls.push("select");
        const i = h.calls.filter((c) => c === "select").length - 1;
        return chain(() => h.results[i] ?? []);
      },
    },
  };
});

import { listPlanObjectFacts } from "./plan-objects";

const dialect = new PgDialect();

beforeEach(() => {
  h.calls = [];
  h.results = [];
  h.wheres = [];
  h.guard.mockReset();
  h.guard.mockResolvedValue(undefined);
});

describe("listPlanObjectFacts", () => {
  it("authorises (view) before any query and propagates a denial without querying", async () => {
    h.guard.mockRejectedValue(new Error("not found"));
    await expect(listPlanObjectFacts("g1", "lt")).rejects.toThrow("not found");
    expect(h.calls).toEqual(["guard"]);
    h.calls = [];
    h.guard.mockResolvedValue(undefined);
    await listPlanObjectFacts("g1", "lt");
    expect(h.calls[0]).toBe("guard");
    expect(h.guard).toHaveBeenLastCalledWith("g1", "view");
  });

  it("scopes every query to the garden id", async () => {
    await listPlanObjectFacts("garden-xyz", "en");
    expect(h.wheres).toHaveLength(4);
    for (const w of h.wheres) {
      const q = dialect.sqlToQuery(w as never);
      expect(q.params).toContain("garden-xyz");
    }
    // open tasks only
    expect(dialect.sqlToQuery(h.wheres[1] as never).params).toContain("open");
  });

  it("folds bed-row-linked tasks/logs onto the object and counts correctly", async () => {
    h.results = [
      [
        { id: "bedrow1", objectId: "obj1" },
        { id: "bedrow2", objectId: "obj2" },
      ],
      [
        { objectId: "obj1", bedId: null, n: 2 },
        { objectId: null, bedId: "bedrow1", n: 3 },
        { objectId: "obj1", bedId: "bedrow1", n: 1 },
        { objectId: null, bedId: "orphanBed", n: 9 },
        { objectId: null, bedId: null, n: 4 },
      ],
      [
        { objectId: "obj1", bedId: null, year: 2026, n: 1, kg: "1.5" },
        { objectId: null, bedId: "bedrow1", year: 2026, n: 1, kg: "2" },
        { objectId: null, bedId: "bedrow1", year: 2025, n: 4, kg: "9" },
        { objectId: null, bedId: "bedrow2", year: 2025, n: 1, kg: null },
        { objectId: null, bedId: null, year: 2025, n: 1, kg: null },
      ],
      [{ id: "obj3", name: "Obelis" }],
    ];
    const out = await listPlanObjectFacts("g1", "lt");
    expect(out.obj1.openTasks).toBe(6);
    expect(out.obj1.entries).toBe(6);
    expect(out.obj1.harvest).toEqual({ year: 2026, kg: 3.5 });
    expect(out.obj2.entries).toBe(1);
    expect(out.obj2.harvest).toBeNull();
    expect(out.obj3.catalogName).toBe("Obelis");
    expect(out.orphanBed).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual(["obj1", "obj2", "obj3"]);
  });

  it("does not share state between objects (EMPTY_FACTS is copied)", async () => {
    h.results = [
      [],
      [
        { objectId: "a", bedId: null, n: 1 },
        { objectId: "b", bedId: null, n: 1 },
      ],
      [],
      [],
    ];
    const out = await listPlanObjectFacts("g1", "lt");
    expect(out.a).not.toBe(out.b);
    expect(out.a.openTasks).toBe(1);
  });
});
