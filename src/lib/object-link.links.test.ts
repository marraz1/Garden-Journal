import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rowsQueue: [] as unknown[][],
  wheres: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  db: {
    select: () => {
      const chain = {
        from: () => chain,
        leftJoin: () => chain,
        where: (w: unknown) => {
          h.wheres.push(w);
          return chain;
        },
        limit: async () => h.rowsQueue.shift() ?? [],
      };
      return chain;
    },
  },
}));

import { PgDialect } from "drizzle-orm/pg-core";
import { bedInGarden, plantInGarden, taskLinksInGarden } from "./object-link";

const sql = (i: number) => new PgDialect().sqlToQuery(h.wheres[i] as never);

beforeEach(() => {
  h.rowsQueue = [];
  h.wheres = [];
});

describe("bedInGarden", () => {
  it("ANDs the bed id with the garden id", async () => {
    h.rowsQueue = [[{ id: "b1" }]];
    expect(await bedInGarden("b1", "g1")).toBe(true);
    const q = sql(0);
    expect(q.sql).toMatch(/"bed"\."id" = \$1/);
    expect(q.sql).toMatch(/"bed"\."garden_id" = \$2/);
    expect(q.sql).toMatch(/ and /i);
    expect(q.params).toEqual(["b1", "g1"]);
  });

  it("is false for a foreign or stale id", async () => {
    expect(await bedInGarden("b1", "g1")).toBe(false);
  });
});

describe("plantInGarden", () => {
  it("pins the plant to the garden through its bed or its object", async () => {
    h.rowsQueue = [[{ id: "p1" }]];
    expect(await plantInGarden("p1", "g1")).toBe(true);
    const q = sql(0);
    expect(q.sql).toMatch(/"plant"\."id" = \$1/);
    expect(q.sql).toMatch(/"bed"\."garden_id" = \$2/);
    expect(q.sql).toMatch(/"garden_object"\."garden_id" = \$3/);
    expect(q.sql).toMatch(/ or /i);
    expect(q.params).toEqual(["p1", "g1", "g1"]);
  });

  it("is false for a foreign or stale id", async () => {
    expect(await plantInGarden("p1", "g1")).toBe(false);
  });
});

describe("taskLinksInGarden", () => {
  it("accepts nothing-to-check (null, undefined) without querying", async () => {
    expect(await taskLinksInGarden("g1", { bedId: null, plantId: undefined })).toBe(true);
    expect(h.wheres).toHaveLength(0);
  });

  it("rejects a foreign bed", async () => {
    h.rowsQueue = [[]];
    expect(await taskLinksInGarden("g1", { bedId: "foreign" })).toBe(false);
  });

  it("rejects a foreign plant even when the bed is fine", async () => {
    h.rowsQueue = [[{ id: "b1" }], []];
    expect(await taskLinksInGarden("g1", { bedId: "b1", plantId: "foreign" })).toBe(false);
  });

  it("accepts own bed and plant", async () => {
    h.rowsQueue = [[{ id: "b1" }], [{ id: "p1" }]];
    expect(await taskLinksInGarden("g1", { bedId: "b1", plantId: "p1" })).toBe(true);
  });

  it("skips ids the row already stores (legacy link echoed back by the form)", async () => {
    expect(
      await taskLinksInGarden(
        "g1",
        { bedId: "old", plantId: "oldp" },
        { bedId: "old", plantId: "oldp" },
      ),
    ).toBe(true);
    expect(h.wheres).toHaveLength(0);
  });
});
