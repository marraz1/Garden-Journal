import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #259: completing a repeating task must be atomic and conditional. The scripted database
 * records which handle ran each statement (the pool `db` or the transaction `tx`) and the
 * WHERE clause of the status update, and can simulate the race: another completion won first.
 */
const h = vi.hoisted(() => ({
  task: null as Record<string, unknown> | null,
  /** First due date of the series, as the anchor lookup returns it. */
  seriesFirst: null as string | null,
  /** True when the conditional update finds the row no longer open (the race was lost). */
  lost: false,
  log: [] as string[],
  inserted: [] as Record<string, unknown>[],
  setCalls: [] as Record<string, unknown>[],
  wheres: [] as unknown[],
  txFails: false,
  /** When set, only the first conditional update finds the row open (a real race). */
  singleWinner: false,
  updates: 0,
}));

vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  and: (...conds: unknown[]) => ({ and: conds }),
  or: (...conds: unknown[]) => ({ or: conds }),
  eq: (col: { name?: string }, val: unknown) => ({ eq: [col?.name ?? "?", val] }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async () => ({ user: { id: "u1" }, role: "editor" })),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async () => true,
}));

function handle(name: string) {
  return {
    select: (cols?: unknown) => ({
      from: () => ({
        where: (w: unknown) => {
          h.wheres.push(w);
          const rows = async () =>
            cols ? (h.seriesFirst ? [{ dueDate: h.seriesFirst }] : []) : h.task ? [h.task] : [];
          return { limit: rows, orderBy: () => ({ limit: rows }) };
        },
      }),
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => ({
        where: (w: unknown) => {
          h.log.push(`${name}:update`);
          h.setCalls.push(v);
          h.wheres.push(w);
          return {
            returning: async () =>
              h.lost || (h.singleWinner && ++h.updates > 1) ? [] : [{ id: "t1" }],
          };
        },
      }),
    }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        h.log.push(`${name}:insert`);
        h.inserted.push(v);
        return { returning: async () => [{ id: "next1" }] };
      },
    }),
  };
}
vi.mock("@/db", () => {
  const db = {
    ...handle("db"),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      h.log.push("begin");
      const r = await fn(handle("tx"));
      if (h.txFails) throw new Error("rolled back");
      h.log.push("commit");
      return r;
    },
  };
  return { db };
});

import { completeTask, reopenTask } from "./tasks";

const OPEN = {
  id: "t1",
  gardenId: "g1",
  objectId: null,
  bedId: null,
  plantId: null,
  title: "Pay",
  notes: null,
  type: "other",
  dueDate: "2026-01-31",
  status: "open",
  recurrence: { freq: "monthly", interval: 1 },
  recurrenceEndsAt: null,
  seriesId: "t1",
  createdBy: "u1",
};

beforeEach(() => {
  h.task = { ...OPEN };
  h.seriesFirst = "2026-01-31";
  h.lost = false;
  h.txFails = false;
  h.singleWinner = false;
  h.updates = 0;
  h.log = [];
  h.inserted = [];
  h.setCalls = [];
  h.wheres = [];
});

describe("completeTask atomicity (#259 a)", () => {
  it("runs the status update and the insert inside one transaction", async () => {
    const r = await completeTask("t1");
    expect(r).toEqual({
      ok: true,
      data: { spawnedId: "next1", nextDate: "2026-02-28", alreadyDone: false },
    });
    expect(h.log).toEqual(["begin", "tx:update", "tx:insert", "commit"]);
  });

  it("the update is conditional on status = open (and on this task)", async () => {
    await completeTask("t1");
    const upd = h.wheres.find((w) => JSON.stringify(w).includes('"status"'));
    expect(upd).toEqual({ and: [{ eq: ["id", "t1"] }, { eq: ["status", "open"] }] });
  });

  it("losing the race inserts nothing and reports the already-done outcome", async () => {
    h.lost = true;
    const r = await completeTask("t1");
    expect(r).toEqual({ ok: true, data: { spawnedId: null, nextDate: null, alreadyDone: true } });
    expect(h.inserted).toEqual([]);
  });

  it("a failed insert rolls the completion back (no half-done state)", async () => {
    h.txFails = true;
    await expect(completeTask("t1")).resolves.toMatchObject({ ok: false });
    expect(h.log).not.toContain("commit");
  });

  it("two parallel completions of one task create exactly one occurrence", async () => {
    h.singleWinner = true;
    const results = await Promise.all([completeTask("t1"), completeTask("t1")]);
    expect(h.inserted).toHaveLength(1);
    expect(results.filter((r) => r.ok && r.data.spawnedId).length).toBe(1);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("an already-done task is a no-op as before", async () => {
    h.task = { ...OPEN, status: "done" };
    expect(await completeTask("t1")).toEqual({
      ok: true,
      data: { spawnedId: null, nextDate: null, alreadyDone: true },
    });
    expect(h.log).toEqual([]);
  });
});

describe("completeTask monthly anchor (#259 b)", () => {
  it("Jan 31 -> Feb 28", async () => {
    await completeTask("t1");
    expect(h.inserted[0]).toMatchObject({ dueDate: "2026-02-28", seriesId: "t1" });
  });

  it("the Feb 28 occurrence goes on to 31 Mar (anchor from the series start)", async () => {
    h.task = { ...OPEN, id: "t2", dueDate: "2026-02-28", seriesId: "t1" };
    await completeTask("t2");
    expect(h.inserted[0]).toMatchObject({ dueDate: "2026-03-31" });
  });

  it("leap year: 31 Jan 2028 -> 29 Feb 2028", async () => {
    h.task = { ...OPEN, dueDate: "2028-01-31" };
    h.seriesFirst = "2028-01-31";
    await completeTask("t1");
    expect(h.inserted[0]).toMatchObject({ dueDate: "2028-02-29" });
  });

  it("a moved occurrence recurs from its new day", async () => {
    h.task = { ...OPEN, id: "t3", dueDate: "2026-03-10", seriesId: "t1" };
    await completeTask("t3");
    expect(h.inserted[0]).toMatchObject({ dueDate: "2026-04-10" });
  });

  it("weekly tasks do not look up an anchor", async () => {
    h.task = { ...OPEN, recurrence: { freq: "weekly", interval: 1 }, dueDate: "2026-05-01" };
    await completeTask("t1");
    expect(h.inserted[0]).toMatchObject({ dueDate: "2026-05-08" });
  });
});

describe("reopenTask only removes a spawned row of the same series (#259)", () => {
  it("the delete is limited to an open occurrence of this task's series", async () => {
    h.task = { ...OPEN, status: "done" };
    const deleteWheres: unknown[] = [];
    const { db } = await import("@/db");
    (db as unknown as { delete: unknown }).delete = () => ({
      where: async (w: unknown) => {
        deleteWheres.push(w);
      },
    });
    await reopenTask("t1", "next1");
    expect(deleteWheres[0]).toEqual({
      and: [
        { eq: ["id", "next1"] },
        { eq: ["garden_id", "g1"] },
        { eq: ["status", "open"] },
        { eq: ["series_id", "t1"] },
        expect.anything(),
      ],
    });
  });
});
