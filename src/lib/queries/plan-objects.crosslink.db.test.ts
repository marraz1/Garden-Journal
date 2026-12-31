/**
 * DB-backed check of #131: a task/log linking an object AND another object's bed row counts
 * for both objects in `listPlanObjectFacts`, matching the object page. NOT part of `npm test`:
 * runs only with RUN_DB_TESTS=1 and DATABASE_URL on the Neon DEV branch (ep-round-dawn).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/plan-objects.crosslink.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");
const TAG = `qa131-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("listPlanObjectFacts cross-link vs object page (dev branch)", () => {
  vi.setConfig({ testTimeout: 60_000 });
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let Q: typeof import("@/lib/queries/plan-objects");
  let OP: typeof import("@/lib/queries/object-page");
  let userId = "";
  let other = "";
  const gardens: string[] = [];
  let g = "";
  let A = "";
  let B = "";
  let C = "";
  let bedA = "";
  let bedB = "";
  const rect = { type: "rect", x: 3, y: 3, w: 2, h: 1, rot: 0 };

  const obj = async (gardenId: string, name: string) => {
    const [o] = await db
      .insert(S.gardenObjects)
      .values({ gardenId, kind: "bed", name: `${TAG}-${name}`, geometry: rect })
      .returning({ id: S.gardenObjects.id });
    return o.id;
  };
  const bedRow = async (gardenId: string, objectId: string) => {
    const [b] = await db
      .insert(S.beds)
      .values({ gardenId, name: `${TAG}-b`, objectId, objectKind: "bed" })
      .returning({ id: S.beds.id });
    return b.id;
  };
  const task = (
    gardenId: string,
    v: { objectId?: string; bedId?: string; status?: "open" | "done" },
  ) =>
    db.insert(S.tasks).values({
      gardenId,
      title: `${TAG}-t`,
      dueDate: "2026-07-01",
      status: v.status ?? "open",
      objectId: v.objectId ?? null,
      bedId: v.bedId ?? null,
    });
  const log = (
    gardenId: string,
    v: { objectId?: string; bedId?: string; at: string; metrics?: Record<string, unknown> | null },
  ) =>
    db.insert(S.progressLogs).values({
      gardenId,
      objectId: v.objectId ?? null,
      bedId: v.bedId ?? null,
      authorId: userId,
      occurredAt: new Date(v.at),
      note: `${TAG}-l`,
      metrics: (v.metrics ?? null) as never,
    });

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    Q = await import("@/lib/queries/plan-objects");
    OP = await import("@/lib/queries/object-page");
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
    const mk = async (name: string) => {
      const [r] = await db
        .insert(S.gardens)
        .values({ ownerId: userId, name: `${TAG}-${name}` })
        .returning({ id: S.gardens.id });
      await db.insert(S.gardenMembers).values({ gardenId: r.id, userId, role: "owner" });
      gardens.push(r.id);
      return r.id;
    };
    g = await mk("g");
    other = await mk("other");
    A = await obj(g, "A");
    B = await obj(g, "B");
    C = await obj(g, "C");
    bedA = await bedRow(g, A);
    bedB = await bedRow(g, B);
    h.session = { user: { id: userId } };

    // tasks
    await task(g, { objectId: A, bedId: bedB }); // cross: A and B
    await task(g, { objectId: A, bedId: bedA }); // same object: once
    await task(g, { objectId: B }); // B only
    await task(g, { bedId: bedA }); // V1 style: A only
    await task(g, { objectId: A, bedId: bedB, status: "done" }); // closed: ignored
    // logs
    await log(g, {
      objectId: A,
      bedId: bedB,
      at: "2026-06-15T09:00:00Z",
      metrics: { harvestKg: 3 },
    });
    await log(g, {
      objectId: A,
      bedId: bedA,
      at: "2025-06-15T09:00:00Z",
      metrics: { harvestKg: 2 },
    });
    await log(g, { objectId: B, at: "2026-06-16T09:00:00Z", metrics: { harvestKg: -5 } });
    await log(g, { objectId: B, at: "2026-06-17T09:00:00Z", metrics: { harvestKg: "1,5" } });
    await log(g, { bedId: bedB, at: "2026-06-18T09:00:00Z" });
    await log(g, { objectId: C, at: "2026-06-18T09:00:00Z", metrics: { harvestKg: 1 } });
    // garden isolation: rows in another garden pointing at this garden's object/bed
    await task(other, { objectId: A, bedId: bedB });
    await log(other, {
      objectId: A,
      bedId: bedB,
      at: "2026-06-15T09:00:00Z",
      metrics: { harvestKg: 100 },
    });
  }, 90_000);

  afterAll(async () => {
    if (!db) return;
    if (gardens.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardens));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
  }, 60_000);

  it("counts cross-linked rows for both objects, same-object once, per-year harvest", async () => {
    const f = await Q.listPlanObjectFacts(g, "en");
    // A: cross task + same-object task + V1 bed task = 3 ; B: cross + B-only = 2
    expect(f[A].openTasks).toBe(3);
    expect(f[B].openTasks).toBe(2);
    expect(f[C].openTasks).toBe(0);
    // A: cross log, same-object log = 2 ; B: cross log, -5, "1,5", bed-only = 4
    expect(f[A].entries).toBe(2);
    expect(f[B].entries).toBe(4);
    // A newest year 2026: 3 (cross); 2025: 2 ignored as older. B 2026: 3 (cross) + 1.5, negative ignored
    expect(f[A].harvest).toEqual({ year: 2026, kg: 3 });
    expect(f[B].harvest).toEqual({ year: 2026, kg: 4.5 });
    expect(f[C].harvest).toEqual({ year: 2026, kg: 1 });
  });

  it("matches the object page for every object", async () => {
    const f = await Q.listPlanObjectFacts(g, "en");
    for (const id of [A, B, C]) {
      const page = await OP.getObjectPage(id, "en");
      expect(page).not.toBeNull();
      expect(f[id].openTasks).toBe(page!.tasks.length);
      expect(f[id].entries).toBe(page!.entries.length);
      expect(f[id].harvest).toEqual(page!.harvest[0] ?? null);
    }
  });

  it("never counts another garden's rows (garden g unaffected by rows in `other`)", async () => {
    const f = await Q.listPlanObjectFacts(g, "en");
    // `other` holds a task/log pointing at A/bedB with 100 kg; none of it may leak into g.
    expect(f[A].harvest?.kg).toBe(3);
    expect(f[A].openTasks).toBe(3);
    expect(Object.keys(f).sort()).toEqual([A, B, C].sort());
  });
});
