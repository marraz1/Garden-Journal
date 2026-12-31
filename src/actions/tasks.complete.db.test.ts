/**
 * DB-backed race test for #259: two parallel completions of one open recurring task must create
 * exactly one next occurrence, and a monthly series started on the 31st must not drift.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on the Neon DEV branch
 * (host contains `ep-round-dawn`). All rows are synthetic, tagged, and deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/tasks.complete.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa259${Date.now().toString(36)}`;

describe.skipIf(!enabled)("completeTask race and monthly anchor (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let T: typeof import("./tasks");
  let userId = "";
  let gardenId = "";

  async function make(title: string, dueDate: string, rule: object) {
    const [row] = await db
      .insert(S.tasks)
      .values({
        gardenId,
        title: `${TAG}-${title}`,
        type: "other",
        dueDate,
        recurrence: rule as never,
        createdBy: userId,
      })
      .returning({ id: S.tasks.id });
    await db.update(S.tasks).set({ seriesId: row.id }).where(eq(S.tasks.id, row.id));
    return row.id;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    T = await import("./tasks");
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
    h.session = { user: { id: userId } };
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userId, name: `${TAG}-garden` })
      .returning({ id: S.gardens.id });
    gardenId = g.id;
    await db.insert(S.gardenMembers).values({ gardenId, userId, role: "owner" });
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
    if (gardenId) {
      const left = await db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId));
      expect(left).toHaveLength(0);
    }
  }, 60_000);

  it("ten parallel completions create exactly one next occurrence", async () => {
    const id = await make("race", "2026-05-01", { freq: "weekly", interval: 1 });
    const results = await Promise.all(Array.from({ length: 10 }, () => T.completeTask(id)));
    expect(results.every((r) => r.ok)).toBe(true);
    const rows = await db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId));
    const series = rows.filter((r) => r.title === `${TAG}-race`);
    expect(series.filter((r) => r.status === "open")).toHaveLength(1);
    expect(series).toHaveLength(2);
  }, 60_000);

  it("a series started on 31 Jan walks 28 Feb -> 31 Mar -> 30 Apr, and undo removes only the spawn", async () => {
    let id = await make("monthly", "2026-01-31", { freq: "monthly", interval: 1 });
    const dates: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await T.completeTask(id);
      if (!r.ok || !r.data.spawnedId) throw new Error("no spawn");
      dates.push(r.data.nextDate!);
      id = r.data.spawnedId;
    }
    expect(dates).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);

    const open = await db.select().from(S.tasks).where(eq(S.tasks.id, id));
    expect(open[0].status).toBe("open");
    // Undo the last completion: previous occurrence reopens, spawned one disappears, older stay done.
    const prev = (await db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId))).find(
      (r) => r.dueDate === "2026-03-31",
    )!;
    await T.reopenTask(prev.id, id);
    const after = await db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId));
    const monthly = after.filter((r) => r.title === `${TAG}-monthly`);
    expect(monthly.map((r) => `${r.dueDate}:${r.status}`).sort()).toEqual([
      "2026-01-31:done",
      "2026-02-28:done",
      "2026-03-31:open",
    ]);
  }, 60_000);

  it("a hand uncheck passes the spawned id; an id of another series is never deleted; a race loser is alreadyDone", async () => {
    const a = await make("pair-a", "2026-06-01", { freq: "weekly", interval: 1 });
    const other = await make("pair-b", "2026-06-02", { freq: "weekly", interval: 1 });
    const done = await T.completeTask(a);
    if (!done.ok || !done.data.spawnedId) throw new Error("no spawn");
    expect((await T.completeTask(a)).ok && (await T.completeTask(a))).toMatchObject({
      data: { alreadyDone: true, spawnedId: null },
    });
    // Foreign open task id as `spawnedId`: reopen works, the foreign task survives.
    await T.reopenTask(a, other);
    expect(await db.select().from(S.tasks).where(eq(S.tasks.id, other))).toHaveLength(1);
    // The real spawned occurrence is removed (what the checkbox now sends on uncheck).
    await T.reopenTask(a, done.data.spawnedId);
    const final = (await db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId))).filter(
      (r) => r.title === `${TAG}-pair-a`,
    );
    expect(final.map((r) => `${r.dueDate}:${r.status}`)).toEqual(["2026-06-01:open"]);
  }, 60_000);
});
