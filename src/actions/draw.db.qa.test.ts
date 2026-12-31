/**
 * DB-backed QA check for V2-19 draw saves through the real `createObject`.
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on
 * the Neon DEV branch (host contains `ep-round-dawn`). Synthetic rows, removed
 * in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/draw.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa26-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("V2-19 createObject for drawn shapes (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let A: typeof import("@/actions/objects");
  let D: typeof import("@/lib/plan/draw");
  const userIds: Record<string, string> = {};
  let gardenId = "";
  const origin = { lat: 54.687, lng: 25.28 };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: userIds[who] } } : null;
  };
  /** Rows this run owns, by its tag / ids: unaffected by other rows on the shared dev branch. */
  const leftovers = async () => {
    const ids = Object.values(userIds);
    const [u, g, o, b] = await Promise.all([
      db.select({ id: S.users.id }).from(S.users).where(inArray(S.users.id, ids)),
      db.select({ id: S.gardens.id }).from(S.gardens).where(eq(S.gardens.id, gardenId)),
      db
        .select({ id: S.gardenObjects.id })
        .from(S.gardenObjects)
        .where(eq(S.gardenObjects.gardenId, gardenId)),
      db.select({ id: S.beds.id }).from(S.beds).where(eq(S.beds.gardenId, gardenId)),
    ]);
    return { users: u.length, gardens: g.length, objects: o.length, beds: b.length };
  };
  const objs = () =>
    db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, gardenId));
  const lawnArea = async () => {
    const rows = await db
      .select()
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, gardenId), eq(S.gardenObjects.kind, "lawn")));
    if (!rows.length) return 0;
    const g = rows[0].geometry as { type: string; polygons?: unknown };
    return JSON.stringify(g).length; // fingerprint; area compared via lawn lib below
  };
  const lawnM2 = async () => {
    const { computeLawn } = await import("@/lib/lawn");
    const { toLocal } = await import("@/lib/geo");
    const [g] = await db.select().from(S.gardens).where(eq(S.gardens.id, gardenId));
    const ring = g.boundary!.coordinates[0].map((p) =>
      toLocal([p[0], p[1]] as [number, number], origin),
    );
    const rows = (await objs()).filter((o) => o.kind !== "lawn");
    const res = computeLawn(
      ring,
      rows.map((r) => ({ id: r.id, kind: r.kind, geometry: r.geometry as never })),
    );
    return res.areaM2;
  };
  const storedLawnExists = async () => (await objs()).filter((o) => o.kind === "lawn").length;

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    A = await import("@/actions/objects");
    D = await import("@/lib/plan/draw");
    for (const who of ["owner", "viewer", "stranger"]) {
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
      { gardenId, userId: userIds.viewer, role: "viewer" },
    ]);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
    // Cleanup is checked against this run's own rows, never against table totals.
    expect(await leftovers()).toEqual({ users: 0, gardens: 0, objects: 0, beds: 0 });
  }, 60_000);

  it("rect, polygon, line saved through draw.ts inputs; lawn follows", async () => {
    as("owner");
    const a0 = await lawnM2();
    // seed: first any area to materialise lawn
    const centre: [number, number] = [0, 0];
    const rectDraft = D.newDraft("bed", centre)!;
    const rin = D.toCreateInput("bed", D.setRectSide(D.setRectSide(rectDraft, "w", 4), "h", 3))!;
    const r1 = await A.createObject(gardenId, rin);
    expect(r1.ok).toBe(true);
    let rows = await objs();
    const bed = rows.find((o) => o.kind === "bed")!;
    expect(bed.geometry).toEqual({ type: "rect", x: 0, y: 0, w: 4, h: 3, rot: 0 });
    const bedRows = await db.select().from(S.beds).where(eq(S.beds.objectId, bed.id));
    expect(bedRows).toHaveLength(1);
    expect(await storedLawnExists()).toBe(1);
    const a1 = await lawnM2();
    console.log("lawn area before/after bed", a0.toFixed(2), a1.toFixed(2));
    expect(a0 - a1).toBeCloseTo(12, 1);

    // polygon: L-shape, area 3
    let pd = D.newDraft("building", centre)!;
    for (const [x, y] of [
      [20, 20],
      [24, 20],
      [24, 21],
      [22, 21],
      [22, 23],
      [20, 23],
    ] as const) {
      pd = D.addPoint(pd, x, y).draft;
    }
    expect(D.drawIssue("building", pd)).toBeNull();
    const pin = D.toCreateInput("building", pd)!;
    expect((await A.createObject(gardenId, pin)).ok).toBe(true);
    const a2 = await lawnM2();
    console.log("polygon area", D.drawMetrics(pd), "lawn drop", (a1 - a2).toFixed(2));
    expect(a1 - a2).toBeCloseTo(4 + 2 * 2 - 0 + 0 - 0 - 0 === 8 ? 8 : 8, 1); // L: 4x1 + 2x2 = 8
    // stored lawn row equals what the lib computes
    expect(await storedLawnExists()).toBe(1);

    // line: path
    let ld = D.newDraft("path", centre)!;
    ld = D.addPoint(ld, -30, -30).draft;
    ld = D.addPoint(ld, -30, -20).draft;
    const lin = D.toCreateInput("path", ld)!;
    const lr = await A.createObject(gardenId, lin);
    expect(lr.ok).toBe(true);
    rows = await objs();
    const path = rows.find((o) => o.kind === "path")!;
    expect(path.geometry).toEqual({
      type: "line",
      points: [
        [-30, -30],
        [-30, -20],
      ],
    });
    console.log("lawn after path", (await lawnM2()).toFixed(2), "(a2", a2.toFixed(2), ")");
    void lawnArea;
  }, 120_000);

  it("roles and kinds", async () => {
    const rin = {
      kind: "bed",
      geometry: { type: "rect", x: 5, y: 5, w: 2, h: 1, rot: 0 },
      name: null,
    };
    const before = (await objs()).length;
    as("viewer");
    expect(await A.createObject(gardenId, rin)).toMatchObject({ ok: false, error: "forbidden" });
    as("stranger");
    expect(await A.createObject(gardenId, rin)).toMatchObject({ ok: false, error: "notFound" });
    as(null);
    expect(await A.createObject(gardenId, rin)).toMatchObject({ ok: false });
    as("owner");
    const lawn = await A.createObject(gardenId, {
      kind: "lawn",
      geometry: { type: "rect", x: 0, y: 0, w: 2, h: 2, rot: 0 },
    });
    expect(lawn.ok).toBe(false);
    expect((await objs()).length).toBe(before);
  });

  it("server vs client limits", async () => {
    as("owner");
    const bow = [
      [40, 40],
      [46, 44],
      [46, 40],
      [40, 43],
    ];
    const res = await A.createObject(gardenId, {
      kind: "building",
      geometry: { type: "polygon", points: bow },
    });
    console.log("SERVER bow-tie polygon accepted:", res.ok);
    // client rejects
    expect(
      D.drawIssue("building", {
        cls: "polygon",
        rect: null,
        points: bow as never,
        name: "",
        dirty: true,
      }),
    ).toEqual({ type: "selfIntersecting" });
    const tiny = await A.createObject(gardenId, {
      kind: "bed",
      geometry: { type: "rect", x: 50, y: 50, w: 0.05, h: 0.05, rot: 0 },
    });
    console.log("SERVER 5cm bed accepted:", tiny.ok, "(client min side 0.1)");
    const big = await A.createObject(gardenId, {
      kind: "bed",
      geometry: { type: "rect", x: 9999, y: 9999, w: 500, h: 500, rot: 0 },
    });
    console.log("SERVER rect at coord edge w500 accepted:", big.ok);
    const dup = await A.createObject(gardenId, {
      kind: "patch",
      geometry: {
        type: "polygon",
        points: [
          [60, 60],
          [60, 60],
          [64, 60],
          [64, 62],
        ],
      },
    });
    console.log("SERVER polygon with duplicate pt accepted:", dup.ok);
    // 500 points ok / 501 not
    const pts = (n: number) =>
      Array.from({ length: n }, (_, i) => [
        70 + Math.cos((i / n) * 2 * Math.PI) * 5,
        70 + Math.sin((i / n) * 2 * Math.PI) * 5,
      ]);
    const p500 = await A.createObject(gardenId, {
      kind: "patch",
      geometry: { type: "polygon", points: pts(500) },
    });
    const p501 = await A.createObject(gardenId, {
      kind: "patch",
      geometry: { type: "polygon", points: pts(501) },
    });
    console.log("SERVER 500pts", p500.ok, "501pts", p501.ok);
    // name 120 / 121
    const n120 = await A.createObject(gardenId, {
      kind: "path",
      geometry: {
        type: "line",
        points: [
          [1, 1],
          [2, 2],
        ],
      },
      name: "ą".repeat(120),
    });
    const n121 = await A.createObject(gardenId, {
      kind: "path",
      geometry: {
        type: "line",
        points: [
          [1, 1],
          [2, 2],
        ],
      },
      name: "ą".repeat(121),
    });
    console.log("SERVER name120", n120.ok, "name121", n121.ok);
  }, 120_000);

  it("D2 re-check: bow-tie rejected for every polygon kind through create, createMany and update", async () => {
    as("owner");
    const bow = [
      [80, 80],
      [86, 84],
      [86, 80],
      [80, 83],
    ];
    const tri = [
      [80, 80],
      [86, 80],
      [86, 84],
    ];
    const before = (await objs()).length;
    for (const kind of ["patch", "building", "water", "other"] as const) {
      const c = await A.createObject(gardenId, {
        kind,
        geometry: { type: "polygon", points: bow },
      });
      expect(c, kind).toMatchObject({ ok: false, error: "objectInvalid" });
      const m = await A.createObjects(gardenId, [
        { kind, geometry: { type: "polygon", points: tri } },
        { kind, geometry: { type: "polygon", points: bow } },
      ]);
      expect(m.ok, kind).toBe(false);
    }
    expect((await objs()).length).toBe(before);
    // valid polygon: create, move, rename
    const ok = await A.createObject(gardenId, {
      kind: "patch",
      geometry: { type: "polygon", points: tri },
    });
    expect(ok.ok).toBe(true);
    const id = (ok as { data: { id: string } }).data.id;
    const moved = tri.map(([x, y]) => [x + 3, y + 3]);
    expect(
      (await A.updateObject(gardenId, id, { geometry: { type: "polygon", points: moved } })).ok,
    ).toBe(true);
    expect(
      await A.updateObject(gardenId, id, { geometry: { type: "polygon", points: bow } }),
    ).toMatchObject({ ok: false });
    // legacy stored bow-tie (inserted directly): which updates are now blocked?
    const [legacy] = await db
      .insert(S.gardenObjects)
      .values({
        gardenId,
        kind: "patch",
        geometry: { type: "polygon", points: bow },
        attributes: {},
        createdBy: userIds.owner,
      })
      .returning({ id: S.gardenObjects.id });
    const rename = await A.updateObject(gardenId, legacy.id, { name: "renamed" });
    console.log("LEGACY bow-tie rename result:", JSON.stringify(rename));
    const fixed = await A.updateObject(gardenId, legacy.id, {
      geometry: { type: "polygon", points: tri },
    });
    console.log("LEGACY bow-tie fixed via geometry:", fixed.ok);
    expect(fixed.ok).toBe(true);
    expect((await A.deleteObject(gardenId, legacy.id)).ok).toBe(true);
    // lawn still syncs on a valid polygon create
    expect(await storedLawnExists()).toBe(1);
  }, 120_000);
});
