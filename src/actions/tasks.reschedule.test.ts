import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  task: null as Record<string, unknown> | null,
  access: "editor" as "editor" | "viewer" | "none",
  guardCalls: [] as unknown[][],
  set: null as Record<string, unknown> | null,
  raced: false,
  where: null as unknown,
}));

// Plain descriptors instead of SQL, so the update's where clause can be inspected.
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  and: (...conds: unknown[]) => ({ and: conds }),
  eq: (col: { name?: string }, val: unknown) => ({ eq: [col?.name ?? "?", val] }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", async () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  const { can } = await import("@/lib/permissions");
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    // Same contract as the real guard: non-member -> not found, role too low -> forbidden.
    requireGardenAccess: vi.fn(async (...args: unknown[]) => {
      h.guardCalls.push(args);
      if (h.access === "none") throw new GardenNotFoundError();
      if (!can(h.access, args[1] as "editContent")) throw new ForbiddenError();
      return { user: { id: "u1" }, role: h.access };
    }),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async () => true,
}));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => (h.task ? [h.task] : []) }) }),
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        h.set = v;
        return {
          where: (w: unknown) => {
            h.where = w;
            return {
              returning: async () =>
                h.raced || !h.task
                  ? []
                  : [{ id: h.task.id, title: h.task.title, dueDate: v.dueDate }],
            };
          },
        };
      },
    }),
  },
}));

import { rescheduleTask } from "@/actions/tasks";
import { nextDueDate } from "@/lib/recurrence";

const OPEN = {
  id: "t1",
  gardenId: "g1",
  title: "Apipurkšti obelis",
  notes: "pastaba",
  type: "spraying",
  dueDate: "2026-05-01",
  status: "open",
  recurrence: { freq: "weekly", interval: 1 },
  seriesId: "t1",
};

beforeEach(() => {
  h.task = { ...OPEN };
  h.access = "editor";
  h.guardCalls = [];
  h.set = null;
  h.raced = false;
  h.where = null;
});

describe("rescheduleTask (AI-16)", () => {
  it("moves the date and writes nothing else", async () => {
    const r = await rescheduleTask("t1", "2026-05-09");
    expect(r).toEqual({
      ok: true,
      data: {
        id: "t1",
        title: "Apipurkšti obelis",
        dueDate: "2026-05-09",
        previousDueDate: "2026-05-01",
      },
    });
    // Notes, type, links, recurrence, series and status are not in the update at all.
    expect(h.set).toEqual({ dueDate: "2026-05-09" });
  });

  it("requires editContent on the task's own garden", async () => {
    await rescheduleTask("t1", "2026-05-09");
    expect(h.guardCalls).toEqual([["g1", "editContent"]]);
  });

  it("a viewer gets forbidden and nothing is written", async () => {
    h.access = "viewer";
    expect(await rescheduleTask("t1", "2026-05-09")).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.set).toBeNull();
  });

  it("a non-member gets notFound and nothing is written", async () => {
    h.access = "none";
    expect(await rescheduleTask("t1", "2026-05-09")).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.set).toBeNull();
  });

  it("a non-member learns nothing about the date: a bad date still says notFound", async () => {
    h.access = "none";
    expect(await rescheduleTask("t1", "nope")).toMatchObject({ ok: false, error: "notFound" });
  });

  it("an unknown task is notFound", async () => {
    h.task = null;
    expect(await rescheduleTask("missing", "2026-05-09")).toMatchObject({
      ok: false,
      error: "notFound",
    });
  });

  it.each([
    "",
    "tomorrow",
    "2026-5-9",
    "2026-02-30",
    "2026-13-01",
    "2026-05-09T10:00",
    " 2026-05-09",
  ])("refuses the invalid date %j with invalidDate", async (date) => {
    expect(await rescheduleTask("t1", date)).toMatchObject({ ok: false, error: "invalidDate" });
    expect(h.set).toBeNull();
  });

  it("refuses a non-string date", async () => {
    expect(await rescheduleTask("t1", undefined as unknown as string)).toMatchObject({
      ok: false,
      error: "invalidDate",
    });
  });

  it.each(["done", "skipped"])("refuses a task that is %s", async (status) => {
    h.task = { ...OPEN, status };
    expect(await rescheduleTask("t1", "2026-05-09")).toMatchObject({
      ok: false,
      error: "taskNotOpen",
    });
    expect(h.set).toBeNull();
  });

  it("refuses when the task was completed between the read and the write", async () => {
    h.raced = true;
    expect(await rescheduleTask("t1", "2026-05-09")).toMatchObject({
      ok: false,
      error: "taskNotOpen",
    });
  });

  it("moving to the same day is accepted (idempotent)", async () => {
    expect(await rescheduleTask("t1", "2026-05-01")).toMatchObject({ ok: true });
  });

  it("the write is limited to this task, this garden and an open status", async () => {
    await rescheduleTask("t1", "2026-05-09");
    // Dropping the status condition reopens the completion race; dropping the garden one widens the write.
    expect(h.where).toEqual({
      and: [{ eq: ["id", "t1"] }, { eq: ["garden_id", "g1"] }, { eq: ["status", "open"] }],
    });
  });

  it("a moved repeating task spawns its next occurrence from the new date", async () => {
    await rescheduleTask("t1", "2026-05-09");
    // completeTask derives the next date from the stored due date with this helper (not run
    // against a database here): the series follows the moved date, not the old one.
    const rule = OPEN.recurrence as { freq: "weekly"; interval: number };
    expect(nextDueDate(rule, "2026-05-09", null)).toBe("2026-05-16");
    expect(nextDueDate(rule, OPEN.dueDate, null)).toBe("2026-05-08");
  });
});
