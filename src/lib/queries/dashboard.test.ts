import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  joins: [] as { table: unknown; on: unknown }[],
  froms: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.from = (t: unknown) => {
    h.froms.push(t);
    return chain;
  };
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

import { getTableName } from "drizzle-orm";
import { plants, tasks } from "@/db/schema";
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
});
