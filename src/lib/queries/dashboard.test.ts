import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ joins: [] as { table: unknown; on: unknown }[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.from = self;
  chain.innerJoin = self;
  chain.leftJoin = (table: unknown, on: unknown) => {
    h.joins.push({ table, on });
    return chain;
  };
  chain.where = self;
  chain.orderBy = self;
  chain.limit = async () => [];
  // count() queries are awaited after .where(), so make the chain thenable.
  chain.then = (resolve: (v: unknown[]) => void) => resolve([]);
  return { db: { select: () => chain } };
});

import { PgDialect } from "drizzle-orm/pg-core";
import { getTableName } from "drizzle-orm";
import { beds } from "@/db/schema";
import { getDashboardData } from "./dashboard";

describe("getDashboardData task-bed join", () => {
  it("pins the bed join to the garden", async () => {
    h.joins = [];
    await getDashboardData("garden-1", "lt");
    const bedJoin = h.joins.find((j) => getTableName(j.table as never) === getTableName(beds));
    expect(bedJoin).toBeDefined();
    const q = new PgDialect().sqlToQuery(bedJoin!.on as never);
    expect(q.sql).toMatch(/"bed"\."id" = "task"\."bed_id"/);
    expect(q.sql).toMatch(/"bed"\."garden_id" = \$1/);
    expect(q.sql).toMatch(/ and /i);
    expect(q.params).toEqual(["garden-1"]);
  });
});
