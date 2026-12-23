/**
 * DB-backed checks for `linkV1PlanToImage` (IMG-09). NOT part of `npm test`:
 * only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the Neon DEV branch
 * (host contains `ep-round-dawn`). Synthetic rows with a unique tag, deleted in
 * afterAll. No Blob call is made (the action only validates the URL).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/garden-image.link.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));

const enabled =
  process.env.RUN_DB_TESTS === "1" && (process.env.DATABASE_URL ?? "").includes("ep-round-dawn");
const TAG = `img09-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("linkV1PlanToImage against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/garden-image");
  let P: typeof import("@/lib/image-plan");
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
    }
    return { gardenId: g.id, bedIds: bedRows.map((b) => b.id) };
  }
  const row = async (id: string) =>
    (await db.select().from(S.gardens).where(eq(S.gardens.id, id)).limit(1))[0];
  async function contentCounts(gardenId: string) {
    const r = await db.execute(
      sql`select (select count(*)::int from plant p join bed b on b.id=p.bed_id where b.garden_id=${gardenId}) plants, (select count(*)::int from task where garden_id=${gardenId}) tasks`,
    );
    return r.rows[0];
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/garden-image");
    P = await import("@/lib/image-plan");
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
});
