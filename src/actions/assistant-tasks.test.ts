import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AI-15 (#341): the assistant's task actions, run against the REAL createTask / completeTask /
 * reopenTask with a scripted database, so the access check, the garden scoping, the link checks
 * and the recurrence are all exercised. No network, no real database.
 */
const h = vi.hoisted(() => ({
  /** Rows returned by successive `select ... limit(1)` calls, in order. */
  selects: [] as unknown[][],
  inserted: [] as unknown[],
  updated: [] as unknown[],
  deleted: 0,
  /** The conditional completion update finds the row no longer open. */
  lostRace: false,
  linksOk: true,
  /** The `where` predicate of every select, to prove the garden scoping is in the query. */
  wheres: [] as unknown[],
  linkArgs: [] as unknown[][],
  guard: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return { AuthError, ForbiddenError, GardenNotFoundError, requireGardenAccess: h.guard };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async (...args: unknown[]) => {
    h.linkArgs.push(args);
    return h.linksOk;
  },
}));
vi.mock("@/db", () => {
  const db = {
    select: () => ({
      from: () => ({
        where: (w: unknown) => {
          h.wheres.push(w);
          return { limit: async () => h.selects.shift() ?? [] };
        },
      }),
    }),
    insert: () => ({
      values: (v: unknown) => {
        h.inserted.push(v);
        return { returning: async () => [{ id: `new${h.inserted.length}` }] };
      },
    }),
    update: () => ({
      set: (v: unknown) => {
        h.updated.push(v);
        // Awaitable (reopen) and `.returning()` (the conditional completion update) alike.
        return {
          where: () => ({
            then: (res: (v: undefined) => void) => res(undefined),
            returning: async () => (h.lostRace ? [] : [{ id: "t1" }]),
          }),
        };
      },
    }),
    delete: () => ({
      where: async () => {
        h.deleted += 1;
      },
    }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db };
});

import { PgDialect } from "drizzle-orm/pg-core";
import { AuthError, ForbiddenError } from "@/lib/guards";
import {
  completeTaskForAssistant,
  createTaskForAssistant,
  undoCompleteTaskForAssistant,
} from "./assistant-tasks";

const task = {
  id: "t1",
  gardenId: "g1",
  objectId: null,
  bedId: null,
  plantId: null,
  title: "Water the apple tree",
  notes: null,
  type: "watering",
  dueDate: "2026-12-31",
  status: "open",
  recurrence: null,
  recurrenceEndsAt: null,
  seriesId: null,
  createdBy: "u1",
};
const weekly = {
  ...task,
  recurrence: { freq: "weekly", interval: 1 },
  seriesId: "t1",
};

const where = (i: number) => new PgDialect().sqlToQuery(h.wheres[i] as never);

beforeEach(() => {
  h.wheres = [];
  h.linkArgs = [];
  h.selects = [];
  h.inserted = [];
  h.updated = [];
  h.deleted = 0;
  h.lostRace = false;
  h.linksOk = true;
  h.guard.mockReset();
  h.guard.mockResolvedValue({ user: { id: "u1" }, role: "editor" });
});

describe("createTaskForAssistant", () => {
  const input = { title: "Water the apple tree", dueDate: "2027-01-02", type: "watering" };

  it("saves one task and returns what was saved", async () => {
    const r = await createTaskForAssistant("g1", input);
    expect(r).toEqual({
      ok: true,
      data: { id: "new1", title: "Water the apple tree", dueDate: "2027-01-02", type: "watering" },
    });
    expect(h.guard).toHaveBeenCalledWith("g1", "editContent");
    expect(h.inserted).toEqual([
      expect.objectContaining({ gardenId: "g1", title: "Water the apple tree", recurrence: null }),
    ]);
  });

  it("defaults the type to other", async () => {
    await createTaskForAssistant("g1", { title: "Tidy", dueDate: "2027-01-02" });
    expect(h.inserted[0]).toMatchObject({ type: "other" });
  });

  it("asks for a date instead of guessing: a missing date saves nothing", async () => {
    expect(await createTaskForAssistant("g1", { title: "Water" })).toMatchObject({
      ok: false,
      error: "invalidDate",
    });
    expect(h.inserted).toEqual([]);
  });

  it.each(["tomorrow", "2027-1-2", "2026-02-31", "2027-13-01", ""])(
    "refuses the date %j (the model must send a real yyyy-MM-dd)",
    async (dueDate) => {
      expect(await createTaskForAssistant("g1", { ...input, dueDate })).toMatchObject({
        ok: false,
        error: "invalidDate",
      });
      expect(h.inserted).toEqual([]);
    },
  );

  it("refuses a missing or blank title, and a title or note that is too long", async () => {
    for (const title of [undefined, "", "   "]) {
      expect(await createTaskForAssistant("g1", { ...input, title })).toMatchObject({
        ok: false,
        error: "required",
      });
    }
    expect(await createTaskForAssistant("g1", { ...input, title: "x".repeat(121) })).toMatchObject({
      ok: false,
      error: "fieldTooLong",
    });
    expect(h.inserted).toEqual([]);
  });

  it("refuses an unknown type and a key it does not know (no recurrence, no garden id)", async () => {
    expect((await createTaskForAssistant("g1", { ...input, type: "dancing" })).ok).toBe(false);
    expect(
      (await createTaskForAssistant("g1", { ...input, recurrence: { freq: "daily" } })).ok,
    ).toBe(false);
    expect((await createTaskForAssistant("g1", { ...input, gardenId: "g2" })).ok).toBe(false);
    expect(h.inserted).toEqual([]);
  });

  it("links a bed, plant or object that belongs to the garden", async () => {
    const r = await createTaskForAssistant("g1", {
      ...input,
      bedId: "b1",
      plantId: "p1",
      objectId: "o1",
    });
    expect(r.ok).toBe(true);
    expect(h.inserted[0]).toMatchObject({ bedId: "b1", plantId: "p1", objectId: "o1" });
  });

  it("refuses a bed or plant of another garden and stores nothing (follow-up #360)", async () => {
    h.linksOk = false;
    expect(
      await createTaskForAssistant("g1", { ...input, bedId: "foreign", plantId: "foreign" }),
    ).toMatchObject({ ok: false, error: "notFound" });
    expect(h.inserted).toEqual([]);
  });

  it("checks access before anything else: a viewer or a stranger saves nothing", async () => {
    h.guard.mockRejectedValue(new ForbiddenError());
    expect(await createTaskForAssistant("g1", input)).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    h.guard.mockRejectedValue(new AuthError());
    expect(await createTaskForAssistant("g1", input)).toMatchObject({
      ok: false,
      error: "signInRequired",
    });
    expect(h.inserted).toEqual([]);
  });
});

describe("completeTaskForAssistant", () => {
  it("a caller that loses the completion race is told the task was already done (#259)", async () => {
    h.selects = [[weekly], [weekly]];
    h.lostRace = true;
    const r = await completeTaskForAssistant("g1", { taskId: "t1" });
    expect(r).toMatchObject({ ok: true, data: { alreadyDone: true, next: null } });
    expect(h.inserted).toEqual([]);
  });

  it("marks the task done and reports no next occurrence for a one-off", async () => {
    h.selects = [[task], [task]];
    const r = await completeTaskForAssistant("g1", { taskId: "t1" });
    expect(r).toEqual({
      ok: true,
      data: {
        taskId: "t1",
        title: "Water the apple tree",
        dueDate: "2026-12-31",
        alreadyDone: false,
        next: null,
      },
    });
    expect(h.guard).toHaveBeenCalledWith("g1", "editContent");
    expect(h.updated).toEqual([expect.objectContaining({ status: "done", completedBy: "u1" })]);
    expect(h.inserted).toEqual([]);
  });

  it("creates the next occurrence of a repeating task and names its date", async () => {
    h.selects = [[weekly], [weekly]];
    const r = await completeTaskForAssistant("g1", { taskId: "t1" });
    expect(r).toMatchObject({
      ok: true,
      data: { alreadyDone: false, next: { id: "new1", dueDate: "2027-01-07" } },
    });
    expect(h.inserted[0]).toMatchObject({ dueDate: "2027-01-07", seriesId: "t1", gardenId: "g1" });
  });

  it("a task of another garden is not found, even for a member of both; nothing changes", async () => {
    h.selects = [[]]; // the lookup is scoped to the active garden
    expect(await completeTaskForAssistant("g1", { taskId: "elsewhere" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.updated).toEqual([]);
    expect(h.inserted).toEqual([]);
  });

  it("an already finished task is left alone, with no second occurrence", async () => {
    h.selects = [[{ ...weekly, status: "done" }]];
    const r = await completeTaskForAssistant("g1", { taskId: "t1" });
    expect(r).toMatchObject({ ok: true, data: { alreadyDone: true, next: null } });
    expect(h.updated).toEqual([]);
    expect(h.inserted).toEqual([]);
  });

  it("refuses a missing task id and extra keys", async () => {
    expect(await completeTaskForAssistant("g1", {})).toMatchObject({
      ok: false,
      error: "required",
    });
    expect(await completeTaskForAssistant("g1", { taskId: "t1", gardenId: "g2" })).toMatchObject({
      ok: false,
    });
    expect(h.updated).toEqual([]);
  });

  it("checks access first: a viewer changes nothing", async () => {
    h.guard.mockRejectedValue(new ForbiddenError());
    expect(await completeTaskForAssistant("g1", { taskId: "t1" })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.updated).toEqual([]);
  });
});

describe("undoCompleteTaskForAssistant", () => {
  const done = { ...weekly, status: "done" };
  const next = { ...weekly, id: "t2", status: "open", dueDate: "2027-01-07" };

  it("reopens the task and removes the occurrence that completing it created", async () => {
    h.selects = [[done], [next], [done]];
    const r = await undoCompleteTaskForAssistant("g1", "t1", "t2");
    expect(r).toEqual({ ok: true, data: { removedNext: true } });
    expect(h.guard).toHaveBeenCalledWith("g1", "editContent");
    expect(h.updated).toEqual([
      expect.objectContaining({ status: "open", completedAt: null, completedBy: null }),
    ]);
    expect(h.deleted).toBe(1);
  });

  it("reopens a one-off task (nothing to remove)", async () => {
    h.selects = [[{ ...task, status: "done" }], [{ ...task, status: "done" }]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", null)).toEqual({
      ok: true,
      data: { removedNext: false },
    });
    expect(h.updated).toHaveLength(1);
    expect(h.deleted).toBe(0);
  });

  it("refuses when the next occurrence was already finished, and changes nothing", async () => {
    h.selects = [[done], [{ ...next, status: "done" }]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toMatchObject({
      ok: false,
      error: "undoUnavailable",
    });
    expect(h.updated).toEqual([]);
    expect(h.deleted).toBe(0);
  });

  it("never deletes a task that is not in the series (a forged next id)", async () => {
    h.selects = [[done], [{ ...next, seriesId: "other-series" }]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toMatchObject({
      ok: false,
      error: "undoUnavailable",
    });
    expect(h.deleted).toBe(0);
  });

  it("a repeating task whose next occurrence cannot be found is not reopened (no two open copies)", async () => {
    h.selects = [[done], []];
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toMatchObject({
      ok: false,
      error: "undoUnavailable",
    });
    expect(h.updated).toEqual([]);
    expect(h.deleted).toBe(0);
  });

  it("a one-off task has no next occurrence to find: a stray next id does not block the undo", async () => {
    const oneOff = { ...task, status: "done" };
    h.selects = [[oneOff], [], [oneOff]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toEqual({
      ok: true,
      data: { removedNext: false },
    });
    expect(h.updated).toHaveLength(1);
    expect(h.deleted).toBe(0);
  });

  it("a task that is already open is left alone (second press, or reopened by hand)", async () => {
    h.selects = [[{ ...weekly, status: "open" }]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toEqual({
      ok: true,
      data: { removedNext: false },
    });
    expect(h.updated).toEqual([]);
    expect(h.deleted).toBe(0);
  });

  it("a task of another garden is not found", async () => {
    h.selects = [[]];
    expect(await undoCompleteTaskForAssistant("g1", "t1", null)).toMatchObject({
      ok: false,
      error: "notFound",
    });
  });

  it("checks access first: a viewer cannot undo", async () => {
    h.guard.mockRejectedValue(new ForbiddenError());
    expect(await undoCompleteTaskForAssistant("g1", "t1", "t2")).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.updated).toEqual([]);
    expect(h.deleted).toBe(0);
  });
});

describe("garden scoping is part of every lookup (the scripted DB cannot see it, so the SQL is checked)", () => {
  it("complete: the task is looked up by id AND garden", async () => {
    h.selects = [[task], [task]];
    await completeTaskForAssistant("g1", { taskId: "t1" });
    const q = where(0);
    expect(q.sql).toMatch(/"task"\."id" = \$1/);
    expect(q.sql).toMatch(/"task"\."garden_id" = \$2/);
    expect(q.sql).toMatch(/ and /i);
    expect(q.params).toEqual(["t1", "g1"]);
  });

  it("undo: both the task and the next occurrence are looked up by id AND garden", async () => {
    const done = { ...weekly, status: "done" };
    h.selects = [[done], [{ ...weekly, id: "t2", status: "open" }], [done]];
    await undoCompleteTaskForAssistant("g1", "t1", "t2");
    for (const [i, id] of [
      [0, "t1"],
      [1, "t2"],
    ] as const) {
      const q = where(i);
      expect(q.sql).toMatch(/"task"\."garden_id" = \$2/);
      expect(q.params).toEqual([id, "g1"]);
    }
  });

  it("create: the bed, plant and object checks run for THIS garden (their SQL is pinned in object-link.links.test.ts)", async () => {
    await createTaskForAssistant("g1", { ...input(), bedId: "b1", plantId: "p1" });
    expect(h.linkArgs).toEqual([["g1", expect.objectContaining({ bedId: "b1", plantId: "p1" })]]);
  });
});

function input() {
  return { title: "Water", dueDate: "2027-01-02" };
}
