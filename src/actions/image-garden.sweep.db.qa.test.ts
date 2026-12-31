/**
 * IMG-10 acceptance sweep: DB-backed QA on the Neon DEV branch only. NOT part of
 * `npm test`: runs only with RUN_DB_TESTS=1 and DATABASE_URL on `ep-round-dawn`.
 * Fills the gaps left by garden-image.db.test.ts and objects.image.db.qa.test.ts:
 * role/IDOR matrix on boundary + background edits, scale edit, and the lawn
 * re-sync after boundary / scale / background edits. Synthetic rows, tagged and
 * deleted in afterAll. Vercel Blob is mocked.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/image-garden.sweep.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null, del: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@vercel/blob", () => ({ del: h.del }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad");
const TAG = `img10-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("IMG-10 image-garden sweep on the dev DB", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/garden-image");
  let G: typeof import("@/actions/gardens");
  let O: typeof import("@/actions/objects");
  let P: typeof import("@/lib/image-plan");
  const users: Record<string, string> = {};
  const gardenIds: string[] = [];
  let host = "";
  const size = { widthPx: 1000, heightPx: 500 };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: users[who] } } : null;
  };
  const ringPx = (pts: [number, number][], mpp = 0.1) => ({
    type: "Polygon" as const,
    coordinates: [[...pts, pts[0]].map((p) => P.pixelToLngLat(p, size, mpp))],
  });
  const big = (): [number, number][] => [
    [300, 150],
    [700, 150],
    [700, 350],
    [300, 350],
  ];
  const bg = (file: string, mPerPx = 0.1) => ({
    url: `https://${host}/backgrounds/${users.owner}/${file}.webp`,
    pathname: `backgrounds/${users.owner}/${file}.webp`,
    ...size,
    mPerPx,
  });
  const gardenRow = async (id: string) =>
    (await db.select().from(S.gardens).where(eq(S.gardens.id, id)).limit(1))[0];
  const lawnRows = async (id: string) =>
    (await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, id))).filter(
      (o) => o.kind === "lawn",
    );
  /** What the lawn must be, recomputed independently from the stored rows. */
  const expectedLawn = async (id: string) => {
    const { computeLawn } = await import("@/lib/lawn");
    const { toLocal } = await import("@/lib/geo");
    const { canonicalJson, lawnToGeometry } = await import("@/lib/lawn-store");
    const g = await gardenRow(id);
    const ring = g.boundary!.coordinates[0].map((p) =>
      toLocal([p[0], p[1]] as [number, number], { lat: g.originLat!, lng: g.originLng! }),
    );
    const objs = (await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, id)))
      .filter((o) => o.kind !== "lawn")
      .map((o) => ({ id: o.id, kind: o.kind, geometry: o.geometry as never }));
    const r = computeLawn(ring, objs);
    return { json: canonicalJson(lawnToGeometry(r)), area: r.areaM2 };
  };
  async function create(file: string) {
    as("owner");
    const r = await A.createGardenFromImage({
      name: `${TAG}-${file}`,
      boundary: ringPx(big()),
      background: bg(file),
    });
    if (!r.ok) throw new Error(`create failed: ${r.error}`);
    gardenIds.push(r.data.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: r.data.id, userId: users.editor, role: "editor" },
      { gardenId: r.data.id, userId: users.viewer, role: "viewer" },
    ]);
    return r.data.id;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/garden-image");
    G = await import("@/actions/gardens");
    O = await import("@/actions/objects");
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
      users[who] = u.id;
    }
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await db.delete(S.gardens).where(like(S.gardens.name, `${TAG}%`));
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(users)));
  }, 60_000);

  it("create: lawn exists and equals the independently recomputed lawn (area 800 m2)", async () => {
    const id = await create("a");
    const lawn = await lawnRows(id);
    expect(lawn).toHaveLength(1);
    const exp = await expectedLawn(id);
    expect(exp.area).toBeCloseTo(800, 0);
    const { canonicalJson } = await import("@/lib/lawn-store");
    expect(canonicalJson(lawn[0].geometry)).toBe(exp.json);
  }, 60_000);

  it("boundary edit: owner re-syncs the lawn; editor/viewer forbidden, stranger notFound, nothing changes", async () => {
    const id = await create("b");
    const before = await gardenRow(id);
    const lawnBefore = JSON.stringify((await lawnRows(id))[0].geometry);
    const smaller = ringPx([
      [400, 200],
      [600, 200],
      [600, 300],
      [400, 300],
    ]);
    for (const [who, error] of [
      ["editor", "forbidden"],
      ["viewer", "forbidden"],
      ["stranger", "notFound"],
    ] as const) {
      as(who);
      expect(await G.updateGardenBoundary(id, smaller)).toMatchObject({ ok: false, error });
    }
    as(null);
    expect(await G.updateGardenBoundary(id, smaller)).toMatchObject({ ok: false });
    const same = await gardenRow(id);
    expect(same.areaM2).toBe(before.areaM2);
    expect(JSON.stringify((await lawnRows(id))[0].geometry)).toBe(lawnBefore);

    as("owner");
    expect((await G.updateGardenBoundary(id, smaller)).ok).toBe(true);
    const lawn = await lawnRows(id);
    expect(lawn).toHaveLength(1);
    expect(JSON.stringify(lawn[0].geometry)).not.toBe(lawnBefore);
    const exp = await expectedLawn(id);
    expect(exp.area).toBeCloseTo(200, 0); // 20 m x 10 m
    const { canonicalJson } = await import("@/lib/lawn-store");
    expect(canonicalJson(lawn[0].geometry)).toBe(exp.json);
  }, 60_000);

  it("rejected boundary edit (ring outside image) leaves boundary and lawn untouched", async () => {
    const id = await create("c");
    const lawnBefore = JSON.stringify((await lawnRows(id))[0].geometry);
    const areaBefore = (await gardenRow(id)).areaM2;
    as("owner");
    const out = ringPx([
      [300, 150],
      [1400, 150],
      [700, 350],
    ]);
    expect(await G.updateGardenBoundary(id, out)).toMatchObject({
      ok: false,
      error: "ringOutsideImage",
    });
    expect((await gardenRow(id)).areaM2).toBe(areaBefore);
    expect(JSON.stringify((await lawnRows(id))[0].geometry)).toBe(lawnBefore);
  }, 60_000);

  it("scale edit: owner only; a stale or missing lawn is re-synced; bed is carved out of the lawn", async () => {
    const id = await create("d");
    as("owner");
    const bed = await O.createObject(id, {
      kind: "bed",
      geometry: { type: "rect", x: 0, y: 0, w: 6, h: 4, rot: 0 },
    });
    expect(bed.ok).toBe(true);
    const withBed = await expectedLawn(id);
    expect(withBed.area).toBeCloseTo(800 - 24, 0);

    // Simulate drift: delete the lawn row. A scale-only edit must restore it.
    await db
      .delete(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, id), eq(S.gardenObjects.kind, "lawn")));
    expect(await lawnRows(id)).toHaveLength(0);

    for (const [who, error] of [
      ["editor", "forbidden"],
      ["viewer", "forbidden"],
      ["stranger", "notFound"],
    ] as const) {
      as(who);
      expect(await A.updateGardenBackground(id, { background: bg("d", 0.2) })).toMatchObject({
        ok: false,
        error,
      });
    }
    expect((await gardenRow(id)).backgroundMPerPx).toBe(0.1);
    expect(await lawnRows(id)).toHaveLength(0); // refusals must not sync

    as("owner");
    h.del.mockReset().mockResolvedValue(undefined);
    // Same file, new scale: blob must NOT be deleted (scale-only edit reuses it).
    expect((await A.updateGardenBackground(id, { background: bg("d", 0.2) })).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
    expect(await gardenRow(id)).toMatchObject({
      backgroundMPerPx: 0.2,
      originLat: 0,
      originLng: 0,
    });
    const lawn = await lawnRows(id);
    expect(lawn).toHaveLength(1);
    const exp = await expectedLawn(id);
    expect(exp.area).toBeCloseTo(800 - 24, 0);
    const { canonicalJson } = await import("@/lib/lawn-store");
    expect(canonicalJson(lawn[0].geometry)).toBe(exp.json);
  }, 90_000);

  it("replace image: new file, blob of the old file deleted after commit, lawn still present", async () => {
    const id = await create("e");
    as("owner");
    h.del.mockReset().mockResolvedValue(undefined);
    expect((await A.updateGardenBackground(id, { background: bg("e2", 0.1) })).ok).toBe(true);
    expect(h.del).toHaveBeenCalledTimes(1);
    expect(h.del).toHaveBeenCalledWith(expect.stringContaining("/e.webp"));
    expect((await gardenRow(id)).backgroundUrl).toContain("/e2.webp");
    expect(await lawnRows(id)).toHaveLength(1);
  }, 60_000);

  it("scale too small for the boundary is refused and the lawn is not touched", async () => {
    const id = await create("f");
    as("owner");
    const lawnBefore = JSON.stringify((await lawnRows(id))[0].geometry);
    // 0.03 m/px -> frame 30 x 15 m; boundary is 40 x 20 m centred -> outside.
    expect(await A.updateGardenBackground(id, { background: bg("f", 0.03) })).toMatchObject({
      ok: false,
      error: "backgroundTooSmall",
    });
    expect((await gardenRow(id)).backgroundMPerPx).toBe(0.1);
    expect(JSON.stringify((await lawnRows(id))[0].geometry)).toBe(lawnBefore);
  }, 60_000);

  it("object writes on an image garden: editor ok inside the frame, viewer forbidden, stranger notFound", async () => {
    const id = await create("g");
    const tree = { kind: "tree", geometry: { type: "point", x: 5, y: 5, r: 1 } };
    as("editor");
    expect((await O.createObject(id, tree)).ok).toBe(true);
    as("viewer");
    expect(await O.createObject(id, tree)).toMatchObject({ ok: false, error: "forbidden" });
    as("stranger");
    expect(await O.createObject(id, tree)).toMatchObject({ ok: false, error: "notFound" });
  }, 60_000);
});
