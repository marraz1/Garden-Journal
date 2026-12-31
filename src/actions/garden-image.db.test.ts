/**
 * DB-backed checks for the image-garden actions (IMG-05). NOT part of `npm test`:
 * only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the Neon DEV branch
 * (host contains `ep-round-dawn`). Synthetic rows with a unique tag, deleted in
 * afterAll. The Blob API is mocked: no network call to Vercel Blob.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/garden-image.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, like, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null, del: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@vercel/blob", () => ({ del: h.del }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `img05-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("image gardens against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/garden-image");
  let G: typeof import("@/actions/gardens");
  let P: typeof import("@/lib/image-plan");
  const userIds: Record<string, string> = {};
  const gardenIds: string[] = [];
  let host = "";

  const size = { widthPx: 1000, heightPx: 500 };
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
  const bgFor = (who: string, file: string, mPerPx = 0.1) => ({
    url: `https://${host}/backgrounds/${userIds[who]}/${file}.webp`,
    pathname: `backgrounds/${userIds[who]}/${file}.webp`,
    ...size,
    mPerPx,
  });
  const row = async (id: string) =>
    (await db.select().from(S.gardens).where(eq(S.gardens.id, id)).limit(1))[0];
  async function create(file: string) {
    as("owner");
    const r = await A.createGardenFromImage({
      name: `${TAG}-${file}`,
      boundary: { type: "Polygon", coordinates: [ring()] },
      background: bgFor("owner", file),
    });
    if (!r.ok) throw new Error(`create failed: ${r.error}`);
    gardenIds.push(r.data.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: r.data.id, userId: userIds.editor, role: "editor" },
      { gardenId: r.data.id, userId: userIds.viewer, role: "viewer" },
    ]);
    return r.data.id;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/garden-image");
    G = await import("@/actions/gardens");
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
    await db.delete(S.gardens).where(like(S.gardens.name, `${TAG}%`));
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
  }, 60_000);

  it("AC1/AC2: creates garden, owner, boundary, server area, lawn and background in one go; origin 0/0", async () => {
    const id = await create("a");
    const g = await row(id);
    expect(g).toMatchObject({
      ownerId: userIds.owner,
      originLat: 0,
      originLng: 0,
      backgroundWidthPx: 1000,
      backgroundHeightPx: 500,
      backgroundMPerPx: 0.1,
    });
    expect(g.backgroundUrl).toContain(`/backgrounds/${userIds.owner}/a.webp`);
    expect(Number(g.areaM2)).toBeCloseTo(800, 0); // 40 m x 20 m
    expect(g.boundary?.coordinates[0]).toHaveLength(5);
    const members = await db.select().from(S.gardenMembers).where(eq(S.gardenMembers.gardenId, id));
    expect(members.find((m) => m.userId === userIds.owner)?.role).toBe("owner");
    const lawn = await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, id));
    expect(lawn.filter((o) => o.kind === "lawn")).toHaveLength(1);
  }, 60_000);

  it("AC2: a later boundary edit keeps origin 0/0 and rejects a ring outside the image", async () => {
    const id = await create("b");
    as("owner");
    const smaller = [
      [400, 200],
      [600, 200],
      [600, 300],
      [400, 300],
    ].map((p) => P.pixelToLngLat(p as [number, number], size, 0.1));
    expect((await G.updateGardenBoundary(id, { type: "Polygon", coordinates: [smaller] })).ok).toBe(
      true,
    );
    expect(await row(id)).toMatchObject({ originLat: 0, originLng: 0 });
    const outside = [
      [300, 150],
      [1200, 150],
      [700, 350],
    ].map((p) => P.pixelToLngLat(p as [number, number], size, 0.1));
    const r = await G.updateGardenBoundary(id, { type: "Polygon", coordinates: [outside] });
    expect(r).toMatchObject({ ok: false, error: "ringOutsideImage" });
    expect(Number((await row(id)).areaM2)).toBeCloseTo(200 * 0.1 * 100 * 0.1, 0);
  }, 60_000);

  it("AC3: bad scale, outside ring, foreign URL and another user's path fail and create nothing", async () => {
    as("owner");
    const base = {
      name: `${TAG}-bad`,
      boundary: { type: "Polygon", coordinates: [ring()] },
      background: bgFor("owner", "x"),
    };
    const bad: [Record<string, unknown>, string][] = [
      [{ background: { ...base.background, mPerPx: 0 } }, "backgroundScaleInvalid"],
      [{ background: { ...base.background, mPerPx: 9 } }, "backgroundScaleInvalid"],
      [
        { background: { ...base.background, url: "https://evil.example.com/backgrounds/x.webp" } },
        "backgroundUrlInvalid",
      ],
      [{ background: bgFor("stranger", "x") }, "backgroundUrlInvalid"],
      [
        {
          boundary: {
            type: "Polygon",
            coordinates: [
              [
                P.pixelToLngLat([300, 150], size, 0.1),
                P.pixelToLngLat([1500, 150], size, 0.1),
                P.pixelToLngLat([700, 350], size, 0.1),
              ],
            ],
          },
        },
        "ringOutsideImage",
      ],
    ];
    for (const [patch, error] of bad) {
      expect(await A.createGardenFromImage({ ...base, ...patch })).toMatchObject({
        ok: false,
        error,
      });
    }
    const left = await db
      .select()
      .from(S.gardens)
      .where(eq(S.gardens.name, `${TAG}-bad`));
    expect(left).toHaveLength(0);
    as(null);
    expect(await A.createGardenFromImage(base)).toMatchObject({ error: "signInRequired" });
  }, 60_000);

  it("AC4: editor and viewer cannot change the background; a non-member sees not found", async () => {
    const id = await create("c");
    const before = await row(id);
    const attempt = { background: bgFor("owner", "c2", 0.12) };
    for (const [who, error] of [
      ["editor", "forbidden"],
      ["viewer", "forbidden"],
      ["stranger", "notFound"],
    ] as const) {
      as(who);
      expect(await A.updateGardenBackground(id, attempt)).toMatchObject({ ok: false, error });
    }
    expect(await row(id)).toMatchObject({
      backgroundUrl: before.backgroundUrl,
      backgroundMPerPx: before.backgroundMPerPx,
    });
  }, 60_000);

  it("owner replaces image and scale; old blob deleted after commit; too-small scale refused", async () => {
    const id = await create("d");
    as("owner");
    await db.insert(S.gardenObjects).values({
      gardenId: id,
      kind: "bed",
      geometry: { type: "rect", x: 30, y: 0, w: 4, h: 2, rot: 0 },
    });
    h.del.mockReset().mockResolvedValue(undefined);
    // 0.05 m/px -> 50 x 25 m frame: half-width 25 m < object edge at 32 m.
    expect(
      await A.updateGardenBackground(id, { background: bgFor("owner", "d2", 0.05) }),
    ).toMatchObject({
      ok: false,
      error: "backgroundTooSmall",
    });
    expect(h.del).not.toHaveBeenCalled();
    const ok = await A.updateGardenBackground(id, { background: bgFor("owner", "d2", 0.2) });
    expect(ok.ok).toBe(true);
    expect(await row(id)).toMatchObject({ originLat: 0, originLng: 0, backgroundMPerPx: 0.2 });
    expect(h.del).toHaveBeenCalledWith(expect.stringContaining("/d.webp"));
    // Failing blob delete must not fail the action.
    h.del.mockRejectedValue(new Error("blob down"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await A.updateGardenBackground(id, { background: bgFor("owner", "d3", 0.2) })).ok).toBe(
      true,
    );
  }, 60_000);

  it("deleteGarden removes the row and best-effort deletes the blob", async () => {
    const id = await create("e");
    as("owner");
    h.del.mockReset().mockResolvedValue(undefined);
    expect((await G.deleteGarden(id)).ok).toBe(true);
    expect(await db.select().from(S.gardens).where(eq(S.gardens.id, id))).toHaveLength(0);
    expect(h.del).toHaveBeenCalledWith(expect.stringContaining("/e.webp"));
  }, 60_000);

  it("AC5: map and V1 gardens keep all background columns null and are refused by updateGardenBackground", async () => {
    const [v1] = await db
      .insert(S.gardens)
      .values({ ownerId: userIds.owner, name: `${TAG}-v1` })
      .returning({ id: S.gardens.id });
    const [map] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-map`,
        boundary: { type: "Polygon", coordinates: [ring().map((p) => [p[0], p[1]])] },
        originLat: 54.687,
        originLng: 25.28,
        areaM2: "100",
      })
      .returning({ id: S.gardens.id });
    gardenIds.push(v1.id, map.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: v1.id, userId: userIds.owner, role: "owner" },
      { gardenId: map.id, userId: userIds.owner, role: "owner" },
    ]);
    for (const id of [v1.id, map.id]) {
      const g = await row(id);
      expect([
        g.backgroundUrl,
        g.backgroundPathname,
        g.backgroundWidthPx,
        g.backgroundHeightPx,
        g.backgroundMPerPx,
      ]).toEqual([null, null, null, null, null]);
      as("owner");
      expect(await A.updateGardenBackground(id, { background: bgFor("owner", "z") })).toMatchObject(
        {
          ok: false,
          error: "notImageGarden",
        },
      );
    }
    expect((await row(map.id)).originLat).toBe(54.687);
  }, 60_000);

  it("the check constraint is table-driven: only all-null or fully valid rows pass", async () => {
    const full = {
      backgroundUrl: "u",
      backgroundPathname: "p",
      backgroundWidthPx: 10,
      backgroundHeightPx: 10,
      backgroundMPerPx: 0.1,
    };
    const rows: [string, Record<string, unknown>, boolean][] = [
      ["all null", {}, true],
      ["valid", full, true],
      ["url only", { backgroundUrl: "u" }, false],
      ["url+pathname, numbers null", { backgroundUrl: "u", backgroundPathname: "p" }, false],
      [
        "numbers without url",
        { backgroundWidthPx: 10, backgroundHeightPx: 10, backgroundMPerPx: 1 },
        false,
      ],
      ["width null", { ...full, backgroundWidthPx: null }, false],
      ["height null", { ...full, backgroundHeightPx: null }, false],
      ["mpp null", { ...full, backgroundMPerPx: null }, false],
      ["pathname null", { ...full, backgroundPathname: null }, false],
      ["width 0", { ...full, backgroundWidthPx: 0 }, false],
      ["height -1", { ...full, backgroundHeightPx: -1 }, false],
      ["mpp 0", { ...full, backgroundMPerPx: 0 }, false],
      ["mpp negative", { ...full, backgroundMPerPx: -0.1 }, false],
      ["mpp NaN", { ...full, backgroundMPerPx: NaN }, false],
      ["mpp Infinity", { ...full, backgroundMPerPx: Infinity }, false],
    ];
    for (const [label, v, valid] of rows) {
      const attempt = db.transaction(async (tx) => {
        await tx.insert(S.gardens).values({ ownerId: userIds.owner, name: `${TAG}-chk`, ...v });
        // Always roll back so nothing is left behind, even for valid rows.
        throw new Error("rollback");
      });
      const err = (await attempt.then(
        () => new Error("no error"),
        (e: unknown) => e,
      )) as Error & { cause?: { message?: string } };
      const text = `${err.message} ${err.cause?.message ?? ""}`;
      expect(text, label).toContain(valid ? "rollback" : "garden_background_chk");
    }
    const left = await db.execute(
      sql`select count(*)::int as n from garden where name = ${`${TAG}-chk`}`,
    );
    expect((left.rows[0] as { n: number }).n).toBe(0);
  }, 120_000);

  it("keeps a blob that another garden references by pathname (different URL string)", async () => {
    const id = await create("f");
    const [other] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-sharer`,
        backgroundUrl: `https://${host}/backgrounds/${userIds.owner}/f.webp?alias=1`,
        backgroundPathname: `backgrounds/${userIds.owner}/f.webp`,
        backgroundWidthPx: 10,
        backgroundHeightPx: 10,
        backgroundMPerPx: 0.1,
      })
      .returning({ id: S.gardens.id });
    gardenIds.push(other.id);
    as("owner");
    h.del.mockReset().mockResolvedValue(undefined);
    expect((await G.deleteGarden(id)).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  }, 60_000);
});
