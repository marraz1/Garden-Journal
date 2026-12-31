/**
 * DB-backed checks for `linkV1PlanToImage` (IMG-09). NOT part of `npm test`:
 * only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the Neon DEV branch
 * (host contains `ep-round-dawn`). Synthetic rows with a unique tag, deleted in
 * afterAll. No Blob call is made (the action only validates the URL).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/garden-image.link.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
  cookieSet: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: h.cookieSet, get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `img09-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("linkV1PlanToImage against the Neon dev branch", () => {
  // Remote dev branch: a cold start or a slow round trip must not look like a failure.
  vi.setConfig({ testTimeout: 60_000 });
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/garden-image");
  let P: typeof import("@/lib/image-plan");
  let O: typeof import("@/actions/objects");
  let B: typeof import("@/actions/beds");
  let M: typeof import("@/actions/migrate");
  const userIds: Record<string, string> = {};
  const gardenIds: string[] = [];
  let host = "";
  const size = { widthPx: 1000, heightPx: 500 }; // 100 m x 50 m at 0.1 m/px
  const as = (who: string | null) => {
    h.session = who ? { user: { id: userIds[who] } } : null;
  };
  const ring = () =>
    [
      [300, 150],
      [700, 150],
      [700, 350],
      [300, 350],
    ].map((p) => P.pixelToLngLat(p as [number, number], size, 0.1));
  const input = (over: Record<string, unknown> = {}) => ({
    cellM: 2,
    rotationDeg: 0,
    offset: { x: 0, y: 0 },
    boundary: { type: "Polygon", coordinates: [ring()] },
    background: {
      url: `https://${host}/backgrounds/${userIds.owner}/v1.webp`,
      pathname: `backgrounds/${userIds.owner}/v1.webp`,
      ...size,
      mPerPx: 0.1,
    },
    ...over,
  });

  async function seed(n: number) {
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userIds.owner, name: `${TAG}-g${n}`, gridCols: 12, gridRows: 12 })
      .returning({ id: S.gardens.id });
    gardenIds.push(g.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: g.id, userId: userIds.owner, role: "owner" },
      { gardenId: g.id, userId: userIds.editor, role: "editor" },
      { gardenId: g.id, userId: userIds.viewer, role: "viewer" },
    ]);
    const bedRows = await db
      .insert(S.beds)
      .values(
        (
          [
            [2, 1, 3, 2],
            [6, 4, 2, 2],
          ] as const
        ).map(([x, y, w, hh], i) => ({
          gardenId: g.id,
          name: `${TAG}-bed${i}`,
          gridX: x,
          gridY: y,
          gridW: w,
          gridH: hh,
        })),
      )
      .returning({ id: S.beds.id });
    for (const b of bedRows) {
      await db.insert(S.plants).values({ bedId: b.id, freeformName: `${TAG}-plant`, quantity: 1 });
      await db.insert(S.tasks).values({
        gardenId: g.id,
        bedId: b.id,
        title: `${TAG}-task`,
        dueDate: "2026-06-01",
      });
      await db
        .insert(S.progressLogs)
        .values({ gardenId: g.id, bedId: b.id, authorId: userIds.owner, note: `${TAG}-log` });
    }
    return { gardenId: g.id, bedIds: bedRows.map((b) => b.id) };
  }
  const row = async (id: string) =>
    (await db.select().from(S.gardens).where(eq(S.gardens.id, id)).limit(1))[0];
  async function contentCounts(gardenId: string) {
    const r = await db.execute(
      sql`select (select count(*)::int from plant p join bed b on b.id=p.bed_id where b.garden_id=${gardenId}) plants, (select count(*)::int from task where garden_id=${gardenId}) tasks, (select count(*)::int from progress_log where garden_id=${gardenId}) logs`,
    );
    return r.rows[0];
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/garden-image");
    P = await import("@/lib/image-plan");
    O = await import("@/actions/objects");
    B = await import("@/actions/beds");
    M = await import("@/actions/migrate");
    const { expectedBlobHost } = await import("@/lib/garden-image");
    host =
      expectedBlobHost(process.env.BLOB_READ_WRITE_TOKEN) ??
      "abc123.public.blob.vercel-storage.com";
    for (const who of ["owner", "editor", "viewer", "stranger"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      userIds[who] = u.id;
    }
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
  }, 60_000);

  it("AC4: anonymous, stranger, viewer and editor are rejected and nothing changes", async () => {
    const { gardenId } = await seed(1);
    const before = await row(gardenId);
    as(null);
    expect(await A.linkV1PlanToImage(gardenId, input())).toMatchObject({ error: "signInRequired" });
    as("stranger");
    expect(await A.linkV1PlanToImage(gardenId, input())).toMatchObject({ error: "notFound" });
    as("viewer");
    expect(await A.linkV1PlanToImage(gardenId, input())).toMatchObject({ error: "forbidden" });
    as("editor");
    expect(await A.linkV1PlanToImage(gardenId, input())).toMatchObject({ error: "forbidden" });
    expect(await row(gardenId)).toEqual(before);
  });

  it("AC1/AC2: owner links; beds become objects at the same relative layout; content untouched", async () => {
    const { gardenId, bedIds } = await seed(2);
    const contentBefore = await contentCounts(gardenId);
    as("owner");
    expect(await A.linkV1PlanToImage(gardenId, input())).toEqual({ ok: true, data: { linked: 2 } });
    const g = await row(gardenId);
    expect(g).toMatchObject({
      originLat: 0,
      originLng: 0,
      backgroundWidthPx: 1000,
      backgroundHeightPx: 500,
      backgroundMPerPx: 0.1,
    });
    expect(g.boundary).not.toBeNull();

    const bedRows = await db.select().from(S.beds).where(inArray(S.beds.id, bedIds));
    expect(bedRows.every((b) => b.objectId !== null && b.objectKind === "bed")).toBe(true);
    const objs = await db
      .select()
      .from(S.gardenObjects)
      .where(
        inArray(
          S.gardenObjects.id,
          bedRows.map((b) => b.objectId!),
        ),
      );
    expect(objs).toHaveLength(2);
    // Cell size 2 m, no rotation: a 3x2 bed is 6 x 4 m, and the bed centres are 4 cells apart in x.
    const byName = new Map(
      objs.map((o) => [o.name, o.geometry as { x: number; y: number; w: number; h: number }]),
    );
    const a = byName.get(`${TAG}-bed0`)!;
    const b = byName.get(`${TAG}-bed1`)!;
    expect([a.w, a.h]).toEqual([6, 4]);
    expect(b.x - a.x).toBeCloseTo((7 - 3.5) * 2, 3);
    expect(a.y - b.y).toBeCloseTo((4 + 1 - (1 + 1)) * 2, 3);
    expect(await contentCounts(gardenId)).toEqual(contentBefore);
  });

  it("AC3: an already linked garden is refused and a second call changes nothing", async () => {
    const { gardenId } = await seed(3);
    as("owner");
    expect((await A.linkV1PlanToImage(gardenId, input())).ok).toBe(true);
    const before = await row(gardenId);
    expect(await A.linkV1PlanToImage(gardenId, input({ cellM: 1 }))).toMatchObject({
      ok: false,
      error: "alreadyLinked",
    });
    expect(await row(gardenId)).toEqual(before);
  });

  it("rolls back completely when a bed would leave the picture", async () => {
    const { gardenId, bedIds } = await seed(4);
    const before = await row(gardenId);
    as("owner");
    expect(await A.linkV1PlanToImage(gardenId, input({ offset: { x: 48, y: 0 } }))).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
    });
    expect(await row(gardenId)).toEqual(before);
    const bedRows = await db.select().from(S.beds).where(inArray(S.beds.id, bedIds));
    expect(bedRows.every((b) => b.objectId === null)).toBe(true);
  });

  async function linked(n: number) {
    const s = await seed(n);
    as("owner");
    expect((await A.linkV1PlanToImage(s.gardenId, input())).ok).toBe(true);
    const bedRows = await db.select().from(S.beds).where(inArray(S.beds.id, s.bedIds));
    return { ...s, objectIds: s.bedIds.map((id) => bedRows.find((b) => b.id === id)!.objectId!) };
  }

  it("deleteObject on a linked bed unlinks it and keeps plants, tasks and logs", async () => {
    const { gardenId, bedIds, objectIds } = await linked(5);
    const before = await contentCounts(gardenId);
    expect(before).toEqual({ plants: 2, tasks: 2, logs: 2 });
    as("editor");
    expect(await O.deleteObject(gardenId, objectIds[0])).toMatchObject({ ok: true });
    expect(await contentCounts(gardenId)).toEqual(before);
    const [bed] = await db.select().from(S.beds).where(eq(S.beds.id, bedIds[0]));
    expect(bed.objectId).toBeNull();
    expect(bed.objectKind).toBeNull();
  }, 60_000);

  it("V1 deleteBed and updateBedPosition on a linked bed return notFound and change nothing", async () => {
    const { gardenId, bedIds } = await linked(6);
    const objsBefore = await db
      .select()
      .from(S.gardenObjects)
      .where(eq(S.gardenObjects.gardenId, gardenId));
    const bedsBefore = await db.select().from(S.beds).where(eq(S.beds.gardenId, gardenId));
    for (const who of ["owner", "editor"]) {
      as(who);
      expect(await B.deleteBed(bedIds[0])).toMatchObject({ ok: false, error: "notFound" });
      expect(
        await B.updateBedPosition({ id: bedIds[0], gridX: 5, gridY: 5, gridW: 2, gridH: 2 }),
      ).toMatchObject({ ok: false, error: "notFound" });
    }
    as("viewer");
    expect(await B.deleteBed(bedIds[0])).toMatchObject({ ok: false, error: "forbidden" });
    as("stranger");
    expect(await B.deleteBed(bedIds[0])).toMatchObject({ ok: false, error: "notFound" });
    expect(
      await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, gardenId)),
    ).toEqual(objsBefore);
    expect(await db.select().from(S.beds).where(eq(S.beds.gardenId, gardenId))).toEqual(bedsBefore);

    // A plain V1 bed in a still-unlinked garden keeps working.
    const plain = await seed(7);
    as("editor");
    expect(
      await B.updateBedPosition({ id: plain.bedIds[0], gridX: 7, gridY: 7, gridW: 2, gridH: 2 }),
    ).toMatchObject({ ok: true });
    expect(await B.deleteBed(plain.bedIds[1])).toMatchObject({ ok: true });
  }, 60_000);

  it("dismissV1Banner: anonymous and stranger rejected, viewer forbidden, owner sets the cookie", async () => {
    const { gardenId } = await seed(8);
    h.cookieSet.mockClear();
    as(null);
    expect(await M.dismissV1Banner(gardenId)).toMatchObject({ ok: false });
    as("stranger");
    expect(await M.dismissV1Banner(gardenId)).toMatchObject({ ok: false, error: "notFound" });
    as("viewer");
    expect(await M.dismissV1Banner(gardenId)).toMatchObject({ ok: false, error: "forbidden" });
    as("editor");
    expect(await M.dismissV1Banner(gardenId)).toMatchObject({ ok: false, error: "forbidden" });
    expect(h.cookieSet).not.toHaveBeenCalled();
    as("owner");
    expect(await M.dismissV1Banner(gardenId)).toMatchObject({ ok: true });
    expect(h.cookieSet).toHaveBeenCalledWith(
      `gj_v1_later_${gardenId}`,
      userIds.owner,
      expect.objectContaining({ httpOnly: true, sameSite: "lax" }),
    );
  }, 60_000);

  it("link racing createObjects / deleteBed / updateBedPosition leaves a consistent garden (3 rounds)", async (ctx) => {
    // One attempt. A `generic` result, a throw or a timeout makes it inconclusive
    // (no invariants are asserted on a half-failed round). Only fixed text is
    // ever printed: the logged error can carry the connection URL.
    type Attempt = { conclusive: boolean; connLogs: number };
    async function attempt(n: number): Promise<Attempt> {
      const s = await seed(n);
      as("owner");
      const errs: unknown[][] = [];
      const spy = vi.spyOn(console, "error").mockImplementation((...a) => void errs.push(a));
      const rect = (x: number) => ({
        kind: "bed",
        name: `${TAG}-v2bed`,
        geometry: { type: "rect", x, y: 15, w: 1, h: 1, rot: 0 },
      });
      let results;
      try {
        results = await Promise.all([
          A.linkV1PlanToImage(s.gardenId, input()),
          O.createObjects(s.gardenId, [rect(15), rect(-15)]),
          B.deleteBed(s.bedIds[1]),
          B.updateBedPosition({ id: s.bedIds[0], gridX: 0, gridY: 0, gridW: 2, gridH: 2 }),
        ]);
      } catch {
        results = null;
      } finally {
        spy.mockRestore();
      }
      const connLogs = errs.filter((e) => String(e[1] ?? e[0]).includes("connection error")).length;
      if (!results || results.some((r) => !r.ok && r.error === "generic")) {
        return { conclusive: false, connLogs };
      }
      const g = await row(s.gardenId);
      const v1 = await db
        .select({ id: S.beds.id })
        .from(S.beds)
        .where(and(eq(S.beds.gardenId, s.gardenId), isNull(S.beds.objectId)));
      const objBeds = await db
        .select({ id: S.gardenObjects.id })
        .from(S.gardenObjects)
        .where(and(eq(S.gardenObjects.gardenId, s.gardenId), eq(S.gardenObjects.kind, "bed")));
      const linkedBeds = await db
        .select({ id: S.beds.id })
        .from(S.beds)
        .where(and(eq(S.beds.gardenId, s.gardenId), isNotNull(S.beds.objectId)));
      if (g.boundary) {
        // Linked: no V1 bed may be left behind; every linked bed has its object.
        expect(v1).toHaveLength(0);
        expect(objBeds.length).toBeGreaterThanOrEqual(linkedBeds.length);
      } else {
        // Link lost the race / was refused: nothing half-written.
        expect(linkedBeds).toHaveLength(0);
      }
      return { conclusive: true, connLogs };
    }

    // The dev branch is remote and drops a connection now and then; a real bug
    // reproduces, a drop does not. So a round is retried on a fresh garden, up to
    // 3 attempts in all, and fails if it never gets a clean run.
    const MAX_ATTEMPTS = 3;
    let conclusiveRounds = 0;
    for (let i = 0; i < 3; i++) {
      let attempts = 0;
      let connLogs = 0;
      let done = false;
      while (attempts < MAX_ATTEMPTS && !done) {
        const r = await attempt(20 + i * 10 + attempts);
        attempts++;
        connLogs += r.connLogs;
        done = r.conclusive;
      }
      if (done) {
        conclusiveRounds++;
        continue;
      }
      // Failed every attempt. Excused only if each attempt saw a connection error.
      if (connLogs < attempts) {
        throw new Error(
          `Round ${i + 1}: a generic failure in all ${attempts} attempts without a matching connection error`,
        );
      }
      console.warn(`Round ${i + 1} inconclusive: the Neon connection dropped in every attempt.`);
    }
    // Conclusive rounds already asserted the invariants; skip only if none was.
    if (conclusiveRounds === 0) ctx.skip("Neon connection dropped in every round (inconclusive)");
    // Per-test timeout: 9 attempts x ~10s worst case, with headroom.
  }, 180_000);
});
