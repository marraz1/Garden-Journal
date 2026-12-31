/**
 * V2-34 acceptance probe (criteria 9 and 10) through the real server actions.
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on
 * the Neon DEV branch (host contains `ep-round-dawn`). Synthetic rows, removed
 * in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/acceptance41.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa41-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("V2-34 criteria 9+10 on the dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/objects");
  const userIds: Record<string, string> = {};
  let gardenId = "";
  const origin = { lat: 54.687, lng: 25.28 };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: userIds[who] } } : null;
  };
  const rows = () =>
    db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, gardenId));
  const snapshot = async () =>
    JSON.stringify(
      (await rows())
        .map((r) => [r.id, r.kind, r.name, r.geometry])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
  const lawn = async () =>
    JSON.stringify((await rows()).find((r) => r.kind === "lawn")?.geometry ?? null);

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/objects");
    for (const who of ["owner", "editor", "viewer", "stranger"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      userIds[who] = u.id;
    }
    const dlat = 0.00045;
    const dlng = 0.00077;
    const [g] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-g`,
        originLat: origin.lat,
        originLng: origin.lng,
        boundary: {
          type: "Polygon",
          coordinates: [
            [
              [origin.lng - dlng, origin.lat - dlat],
              [origin.lng + dlng, origin.lat - dlat],
              [origin.lng + dlng, origin.lat + dlat],
              [origin.lng - dlng, origin.lat + dlat],
              [origin.lng - dlng, origin.lat - dlat],
            ],
          ],
        },
      })
      .returning({ id: S.gardens.id });
    gardenId = g.id;
    await db.insert(S.gardenMembers).values([
      { gardenId, userId: userIds.owner, role: "owner" },
      { gardenId, userId: userIds.editor, role: "editor" },
      { gardenId, userId: userIds.viewer, role: "viewer" },
    ]);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
  }, 60_000);

  it("criterion 9: the stored lawn changes after create, move and delete, and returns after delete", async () => {
    as("editor");
    const rect = (x: number) => ({ type: "rect" as const, x, y: 3, w: 4, h: 3, rot: 0 });
    const c = await A.createObject(gardenId, { kind: "bed", geometry: rect(2) });
    expect(c.ok).toBe(true);
    const id = (c as { ok: true; data: { id: string } }).data.id;
    const afterCreate = await lawn();
    expect(afterCreate).not.toBe("null");

    const u = await A.updateObject(gardenId, id, { geometry: rect(10) });
    expect(u.ok).toBe(true);
    const afterMove = await lawn();
    expect(afterMove).not.toBe(afterCreate);

    const second = await A.createObject(gardenId, { kind: "greenhouse", geometry: rect(20) });
    expect(second.ok).toBe(true);
    const afterSecond = await lawn();
    expect(afterSecond).not.toBe(afterMove);

    const d = await A.deleteObject(gardenId, id);
    expect(d.ok).toBe(true);
    expect(await lawn()).not.toBe(afterSecond);
  }, 60_000);

  it("criterion 10: viewer, stranger and anonymous cannot create, batch-create, update or delete", async () => {
    as("owner");
    const o = await A.createObject(gardenId, {
      kind: "tree",
      geometry: { type: "point", x: 5, y: 5 },
    });
    expect(o.ok).toBe(true);
    const id = (o as { ok: true; data: { id: string } }).data.id;
    const before = await snapshot();
    const pt = { type: "point" as const, x: 1, y: 1 };
    for (const [who, err] of [
      ["viewer", "forbidden"],
      ["stranger", "notFound"],
      [null, undefined],
    ] as const) {
      as(who);
      const rs = [
        await A.createObject(gardenId, { kind: "tree", geometry: pt }),
        await A.createObjects(gardenId, [{ kind: "tree", geometry: pt }]),
        await A.updateObject(gardenId, id, { geometry: { type: "point", x: 9, y: 9 } }),
        await A.updateObject(gardenId, id, { name: "hacked" }),
        await A.deleteObject(gardenId, id),
      ];
      for (const r of rs) {
        expect(r.ok).toBe(false);
        if (err) expect(r).toMatchObject({ error: err });
      }
    }
    expect(await snapshot()).toBe(before);
  }, 60_000);
  it("criteria 7+8: a catalog fruit tree and a greenhouse take tasks and entries; the object page shows them", async () => {
    const [cat] = await db.select().from(S.plantCatalog).where(eq(S.plantCatalog.nameLt, "Obelis"));
    expect(cat?.category).toBe("fruit_tree");
    const T = await import("@/actions/tasks");
    const P = await import("@/actions/progress");
    const Q = await import("@/lib/queries/object-page");
    as("owner");
    const tree = await A.createObject(gardenId, {
      kind: "tree",
      catalogId: cat.id,
      geometry: { type: "point", x: -5, y: -5 },
    });
    const gh = await A.createObject(gardenId, {
      kind: "greenhouse",
      geometry: { type: "rect", x: -20, y: -20, w: 4, h: 3, rot: 0 },
    });
    expect(tree.ok && gh.ok).toBe(true);
    const ids = [tree, gh].map((r) => (r as { ok: true; data: { id: string } }).data.id);
    for (const [i, objectId] of ids.entries()) {
      const t = await T.createTask(gardenId, {
        title: `${TAG}-task-${i}`,
        type: "other",
        dueDate: "2027-05-01",
        objectId,
      });
      expect(t.ok).toBe(true);
      const e = await P.createProgressLog(gardenId, {
        note: `${TAG}-entry-${i}`,
        occurredAt: "2026-08-01",
        objectId,
        metrics: { harvestKg: "3,5" },
      });
      expect(e.ok).toBe(true);
    }
    for (const [i, objectId] of ids.entries()) {
      const page = await Q.getObjectPage(objectId, "lt");
      expect(page?.tasks.map((x) => x.title)).toEqual([`${TAG}-task-${i}`]);
      expect(page?.entries.map((x) => x.note)).toEqual([`${TAG}-entry-${i}`]);
      expect(page?.harvest).toEqual([{ year: 2026, kg: 3.5 }]);
      if (i === 0) expect(page?.catalogName).toBe("Obelis");
    }
  }, 60_000);
});
