/**
 * DB-backed volume checks of the plan loaders (#131, #126 item 1): `listPlanObjectFacts`
 * with more than 5000 progress logs (SQL aggregate, no row cap) and `listPlanObjects` with
 * 1000 objects. Aggregates are asserted exactly; timing is a generous sanity bound for a
 * remote dev branch, not a benchmark.
 * NOT part of `npm test`: it only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the
 * Neon DEV branch (host contains `ep-round-dawn`, never `ep-broad-poetry`). Synthetic rows
 * carry a unique tag and are deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/plan-objects.volume.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");
const TAG = `qa202-vol-${Date.now().toString(36)}`;
/** Generous: the dev branch is remote and may cold-start. A scan bug would blow far past it. */
const MAX_MS = 15_000;

describe.skipIf(!enabled)("plan loaders at volume against the Neon dev branch", () => {
  vi.setConfig({ testTimeout: 120_000 });
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let Q: typeof import("@/lib/queries/plan-objects");
  let userId = "";
  let otherUserId = "";
  let gardenId = "";
  let otherGardenId = "";
  const rect = { type: "rect", x: 3, y: 3, w: 2, h: 1, rot: 0 };

  const newGarden = async (label: string, owner: string) => {
    const [row] = await db
      .insert(S.gardens)
      .values({ ownerId: owner, name: `${TAG}-${label}` })
      .returning({ id: S.gardens.id });
    await db.insert(S.gardenMembers).values({ gardenId: row.id, userId: owner, role: "owner" });
    return row.id;
  };
  const object = async (gid: string, kind: "bed" | "tree", name: string) =>
    (
      await db
        .insert(S.gardenObjects)
        .values({
          gardenId: gid,
          kind,
          name: `${TAG}-${name}`,
          geometry: kind === "bed" ? rect : { type: "point", x: 1, y: 1, r: 1 },
        })
        .returning({ id: S.gardenObjects.id })
    )[0].id;
  /** Inserts `count` identical logs in chunks (stays far below the bind-parameter limit). */
  async function logs(
    gid: string,
    author: string,
    link: { objectId?: string; bedId?: string },
    count: number,
    at: string,
    metrics: Record<string, unknown> | null,
  ) {
    for (let done = 0; done < count; done += 500) {
      await db.insert(S.progressLogs).values(
        Array.from({ length: Math.min(500, count - done) }, () => ({
          gardenId: gid,
          authorId: author,
          ...link,
          occurredAt: new Date(at),
          note: `${TAG}-log`,
          metrics: metrics as never,
        })),
      );
    }
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    Q = await import("@/lib/queries/plan-objects");
    const mk = async (who: string) =>
      (
        await db
          .insert(S.users)
          .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
          .returning({ id: S.users.id })
      )[0].id;
    userId = await mk("owner");
    otherUserId = await mk("other");
    gardenId = await newGarden("main", userId);
    otherGardenId = await newGarden("other", otherUserId);
    h.session = { user: { id: userId } };
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await db.delete(S.gardens).where(like(S.gardens.name, `${TAG}%`));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
    if (otherUserId) await db.delete(S.users).where(eq(S.users.id, otherUserId));
  }, 60_000);

  it("aggregates 5401 logs exactly: sums, entries, year bucketing in Europe/Vilnius, bed-link folding", async () => {
    const a = await object(gardenId, "bed", "a");
    const b = await object(gardenId, "bed", "b");
    const [bBed] = await db
      .insert(S.beds)
      .values({
        gardenId,
        name: `${TAG}-b`,
        objectId: b,
        objectKind: "bed",
        gridX: 0,
        gridY: 0,
        gridW: 0,
        gridH: 0,
      })
      .returning({ id: S.beds.id });
    const foreign = await object(otherGardenId, "bed", "foreign");

    // A: 3000 x 0.5 kg in 2026, one log at 22:30Z on 31 Dec (already 1 Jan in Vilnius) with 10 kg,
    // 50 x 1 kg in 2025 (older year, must not be summed into the shown year).
    await logs(gardenId, userId, { objectId: a }, 3000, "2026-06-15T09:00:00Z", { harvestKg: 0.5 });
    await logs(gardenId, userId, { objectId: a }, 1, "2025-12-31T22:30:00Z", { harvestKg: 10 });
    await logs(gardenId, userId, { objectId: a }, 50, "2025-06-01T09:00:00Z", { harvestKg: 1 });
    // B: 2000 string "1,5" kg, 100 logs reached through the bed row (objectId null) with 2 kg,
    // 200 without metrics, 50 negative (ignored).
    await logs(gardenId, userId, { objectId: b }, 2000, "2026-07-01T09:00:00Z", {
      harvestKg: "1,5",
    });
    await logs(gardenId, userId, { bedId: bBed.id }, 100, "2026-07-02T09:00:00Z", { harvestKg: 2 });
    await logs(gardenId, userId, { objectId: b }, 200, "2026-07-03T09:00:00Z", null);
    await logs(gardenId, userId, { objectId: b }, 50, "2026-07-04T09:00:00Z", { harvestKg: -3 });
    // Another garden's logs must never be counted.
    await logs(otherGardenId, otherUserId, { objectId: foreign }, 10, "2026-06-15T09:00:00Z", {
      harvestKg: 100,
    });
    const total = (
      await db
        .select({ id: S.progressLogs.id })
        .from(S.progressLogs)
        .where(eq(S.progressLogs.gardenId, gardenId))
    ).length;
    expect(total).toBe(5401);

    const t0 = performance.now();
    const facts = await Q.listPlanObjectFacts(gardenId, "en");
    const ms = performance.now() - t0;

    expect(facts[a]).toMatchObject({ entries: 3051, harvest: { year: 2026, kg: 1510 } });
    expect(facts[b]).toMatchObject({ entries: 2350, harvest: { year: 2026, kg: 3200 } });
    expect(Object.keys(facts).sort()).toEqual([a, b].sort());
    expect(facts[foreign]).toBeUndefined();
    expect(ms, `listPlanObjectFacts took ${Math.round(ms)} ms`).toBeLessThan(MAX_MS);
  });

  it("lists 1000 objects (all drawable, one garden) within the sanity bound", async () => {
    const gid = await newGarden("many", userId);
    for (let done = 0; done < 1000; done += 500) {
      await db.insert(S.gardenObjects).values(
        Array.from({ length: 500 }, (_, k) => ({
          gardenId: gid,
          kind: "tree" as const,
          name: `${TAG}-t${done + k}`,
          geometry: { type: "point", x: (done + k) % 50, y: Math.floor((done + k) / 50), r: 1 },
        })),
      );
    }
    const t0 = performance.now();
    const [objects, info] = await Promise.all([
      Q.listPlanObjects(gid),
      Q.listPlanObjectInfo(gid, "lt"),
    ]);
    const ms = performance.now() - t0;
    expect(objects).toHaveLength(1000);
    expect(new Set(objects.map((o) => o.id)).size).toBe(1000);
    expect(Object.keys(info).length).toBeLessThanOrEqual(1000);
    expect(ms, `listPlanObjects+Info took ${Math.round(ms)} ms`).toBeLessThan(MAX_MS);
  });
});
