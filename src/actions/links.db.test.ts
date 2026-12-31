/**
 * DB-backed suite for the cross-garden link checks (#134 / #190): the real
 * `objectInGarden` and the task / progress write paths that call it. A foreign,
 * stale or lawn object id is refused and nothing is stored; a valid one is saved.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on
 * the Neon DEV branch (host contains `ep-round-dawn`). Synthetic rows tagged
 * and deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/links.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa190-links-${Date.now().toString(36)}`;
const GEOM = { type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 };

describe.skipIf(!enabled)("objectInGarden and the task/progress write paths (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let link: typeof import("@/lib/object-link");
  let T: typeof import("./tasks");
  let P: typeof import("./progress");
  let userId = "";
  const gardenIds: string[] = [];
  let gA = "";
  let gB = "";
  let objA = ""; // tree in garden A
  let objB = ""; // tree in garden B
  let lawnA = "";
  let bedB = "";
  const missing = "00000000-0000-4000-8000-000000000000";

  async function garden(label: string) {
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userId, name: `${TAG}-${label}` })
      .returning({ id: S.gardens.id });
    gardenIds.push(g.id);
    await db.insert(S.gardenMembers).values({ gardenId: g.id, userId, role: "owner" });
    return g.id;
  }
  async function object(gardenId: string, kind: "tree" | "lawn") {
    const [o] = await db
      .insert(S.gardenObjects)
      .values({ gardenId, kind, name: `${TAG}-${kind}`, geometry: GEOM })
      .returning({ id: S.gardenObjects.id });
    return o.id;
  }
  const task = (extra: Record<string, unknown> = {}) => ({
    title: `${TAG} task`,
    dueDate: "2026-12-24",
    type: "other",
    ...extra,
  });
  const entry = (extra: Record<string, unknown> = {}) => ({ note: `${TAG} note`, ...extra });
  const taskRows = (gardenId: string) =>
    db.select().from(S.tasks).where(eq(S.tasks.gardenId, gardenId));
  const logRows = (gardenId: string) =>
    db.select().from(S.progressLogs).where(eq(S.progressLogs.gardenId, gardenId));

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    link = await import("@/lib/object-link");
    T = await import("./tasks");
    P = await import("./progress");
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
    h.session = { user: { id: userId } };
    gA = await garden("a");
    gB = await garden("b");
    objA = await object(gA, "tree");
    objB = await object(gB, "tree");
    lawnA = await object(gA, "lawn");
    const [b] = await db
      .insert(S.beds)
      .values({ gardenId: gB, name: `${TAG}-bed` })
      .returning({ id: S.beds.id });
    bedB = b.id;
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Gardens cascade to objects, beds, tasks, progress logs and memberships.
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
  }, 60_000);

  describe("objectInGarden", () => {
    it("accepts an object of this garden", async () => {
      expect(await link.objectInGarden(objA, gA)).toBe(true);
    });
    it("refuses an object of another garden, in both directions", async () => {
      expect(await link.objectInGarden(objB, gA)).toBe(false);
      expect(await link.objectInGarden(objA, gB)).toBe(false);
    });
    it("refuses an id that does not exist", async () => {
      expect(await link.objectInGarden(missing, gA)).toBe(false);
    });
    it("refuses the derived lawn even in its own garden", async () => {
      expect(await link.objectInGarden(lawnA, gA)).toBe(false);
    });
  });

  describe("createTask", () => {
    it("stores a task linked to an object of the garden", async () => {
      const res = await T.createTask(gA, task({ objectId: objA }));
      expect(res.ok).toBe(true);
      const rows = (await taskRows(gA)).filter((r) => r.objectId === objA);
      expect(rows).toHaveLength(1);
    }, 30_000);

    it("refuses a foreign, missing or lawn object id and stores nothing", async () => {
      const before = (await taskRows(gA)).length;
      for (const objectId of [objB, missing, lawnA]) {
        const res = await T.createTask(gA, task({ objectId }));
        expect(res, objectId).toMatchObject({ ok: false, error: "notFound" });
      }
      expect((await taskRows(gA)).length).toBe(before);
    }, 30_000);

    it("refuses a bed of another garden", async () => {
      const before = (await taskRows(gA)).length;
      expect(await T.createTask(gA, task({ bedId: bedB }))).toMatchObject({
        ok: false,
        error: "notFound",
      });
      expect((await taskRows(gA)).length).toBe(before);
    }, 30_000);
  });

  describe("updateTask", () => {
    it("relinks to a valid object, refuses a foreign one and keeps the stored link", async () => {
      const made = await T.createTask(gA, task());
      expect(made.ok).toBe(true);
      const id = (made as { data: { id: string } }).data.id;

      expect((await T.updateTask(id, task({ objectId: objA }))).ok).toBe(true);
      expect((await db.select().from(S.tasks).where(eq(S.tasks.id, id)))[0].objectId).toBe(objA);

      const res = await T.updateTask(id, task({ objectId: objB }));
      expect(res).toMatchObject({ ok: false, error: "notFound" });
      expect((await db.select().from(S.tasks).where(eq(S.tasks.id, id)))[0].objectId).toBe(objA);
    }, 60_000);
  });

  describe("createProgressLog", () => {
    it("stores an entry linked to an object of the garden", async () => {
      const res = await P.createProgressLog(gA, entry({ objectId: objA }));
      expect(res.ok).toBe(true);
      expect((await logRows(gA)).filter((r) => r.objectId === objA)).toHaveLength(1);
    }, 30_000);

    it("refuses a foreign, missing or lawn object id and stores nothing", async () => {
      const before = (await logRows(gA)).length;
      for (const objectId of [objB, missing, lawnA]) {
        const res = await P.createProgressLog(gA, entry({ objectId }));
        expect(res, objectId).toMatchObject({ ok: false, error: "notFound" });
      }
      expect((await logRows(gA)).length).toBe(before);
    }, 30_000);

    it("refuses a bed of another garden", async () => {
      const before = (await logRows(gA)).length;
      expect(await P.createProgressLog(gA, entry({ bedId: bedB }))).toMatchObject({
        ok: false,
        error: "notFound",
      });
      expect((await logRows(gA)).length).toBe(before);
    }, 30_000);
  });
});
