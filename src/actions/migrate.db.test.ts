/**
 * DB-backed QA checks for `linkV1Plan` (V2-31). NOT part of `npm test`: it only
 * runs when RUN_DB_TESTS=1 and DATABASE_URL points at the Neon DEV branch
 * (host contains `ep-round-dawn`). Uses synthetic rows with a unique tag and
 * deletes them in afterAll.
 *
 *   node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/migrate.db.test.ts
 *   (with RUN_DB_TESTS=1)
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
  cookieSet: vi.fn(),
  failSync: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: h.cookieSet, get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@/lib/lawn-sync", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/lawn-sync")>();
  return {
    ...orig,
    syncLawn: async (...args: Parameters<typeof orig.syncLawn>) => {
      if (h.failSync) throw new Error("forced syncLawn failure");
      return orig.syncLawn(...args);
    },
  };
});

const enabled =
  process.env.RUN_DB_TESTS === "1" && (process.env.DATABASE_URL ?? "").includes("ep-round-dawn");

import { appendFileSync } from "node:fs";
// Opt-in only: set QA_LOG to an absolute path OUTSIDE the repo to write a log.
const log = (...a: unknown[]) => {
  if (process.env.QA_LOG) appendFileSync(process.env.QA_LOG, a.join(" ") + "\n");
};
const TAG = `qa38-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("linkV1Plan against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let migrate: typeof import("@/actions/migrate");
  let objectsActions: typeof import("@/actions/objects");
  let bedsActions: typeof import("@/actions/beds");
  const userIds: Record<string, string> = {};
  const gardenIds: string[] = [];
  const baseline: Record<string, number> = {};

  const ring = (cx = 25.28, cy = 54.687, dx = 0.000311, dy = 0.00018) => ({
    type: "Polygon" as const,
    coordinates: [
      [
        [cx - dx, cy - dy],
        [cx + dx, cy - dy],
        [cx + dx, cy + dy],
        [cx - dx, cy + dy],
        [cx - dx, cy - dy],
      ],
    ],
  });
  const place = { cellM: 2, rotationDeg: 0, offset: { x: 0, y: 0 } };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: userIds[who] } } : null;
  };

  async function count(table: string): Promise<number> {
    const r = await db.execute(sql.raw(`select count(*)::int as c from "${table}"`));
    return (r.rows[0] as { c: number }).c;
  }

  async function seedGarden(
    n: number,
    opts: { cols?: number; rows?: number; beds?: Array<[number, number, number, number]> } = {},
  ) {
    const [g] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-g${n}`,
        gridCols: opts.cols ?? 12,
        gridRows: opts.rows ?? 12,
      })
      .returning({ id: S.gardens.id });
    gardenIds.push(g.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: g.id, userId: userIds.owner, role: "owner" },
      { gardenId: g.id, userId: userIds.editor, role: "editor" },
      { gardenId: g.id, userId: userIds.viewer, role: "viewer" },
    ]);
    const defs = opts.beds ?? [
      [2, 1, 3, 2],
      [6, 4, 2, 2],
      [0, 8, 4, 1],
    ];
    if (defs.length === 0) return { gardenId: g.id, bedIds: [] as string[] };
    const bedRows = await db
      .insert(S.beds)
      .values(
        defs.map(([x, y, w, hh], i) => ({
          gardenId: g.id,
          name: `${TAG}-bed${i}`,
          gridX: x,
          gridY: y,
          gridW: w,
          gridH: hh,
        })),
      )
      .returning({ id: S.beds.id });
    return { gardenId: g.id, bedIds: bedRows.map((b) => b.id) };
  }

  async function seedContent(gardenId: string, bedIds: string[]) {
    for (const bedId of bedIds) {
      const [p] = await db
        .insert(S.plants)
        .values({ bedId, freeformName: `${TAG}-plant`, quantity: 3 })
        .returning({ id: S.plants.id });
      await db.insert(S.tasks).values({
        gardenId,
        bedId,
        plantId: p.id,
        title: `${TAG}-task`,
        dueDate: "2026-06-01",
      });
      await db.insert(S.tasks).values({
        gardenId,
        bedId,
        title: `${TAG}-task2`,
        dueDate: "2026-06-02",
        status: "done",
      });
      const [log] = await db
        .insert(S.progressLogs)
        .values({ gardenId, bedId, plantId: p.id, authorId: userIds.owner, note: `${TAG}-log` })
        .returning({ id: S.progressLogs.id });
      await db
        .insert(S.progressPhotos)
        .values({ logId: log.id, url: "https://example.invalid/x.jpg", pathname: `${TAG}/x.jpg` });
    }
  }

  async function counts(gardenId: string) {
    const q = async (t: string, col = "garden_id") =>
      (
        (
          await db.execute(
            sql.raw(`select count(*)::int c from "${t}" where "${col}"='${gardenId}'`),
          )
        ).rows[0] as { c: number }
      ).c;
    return {
      beds: await q("bed"),
      plants: (
        (
          await db.execute(
            sql.raw(
              `select count(*)::int c from plant p join bed b on b.id=p.bed_id where b.garden_id='${gardenId}'`,
            ),
          )
        ).rows[0] as { c: number }
      ).c,
      tasks: await q("task"),
      logs: await q("progress_log"),
      photos: (
        (
          await db.execute(
            sql.raw(
              `select count(*)::int c from progress_photo f join progress_log l on l.id=f.log_id where l.garden_id='${gardenId}'`,
            ),
          )
        ).rows[0] as { c: number }
      ).c,
    };
  }

  async function gardenRow(gardenId: string) {
    const [g] = await db.select().from(S.gardens).where(eq(S.gardens.id, gardenId));
    return g;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    migrate = await import("@/actions/migrate");
    objectsActions = await import("@/actions/objects");
    bedsActions = await import("@/actions/beds");
    for (const t of ["user", "garden", "bed", "garden_object", "plant", "task", "progress_log"]) {
      baseline[t] = await count(t);
    }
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
    for (const [t, c] of Object.entries(baseline)) {
      const now = await count(t);
      log(`[cleanup] ${t}: baseline ${c}, now ${now}`);
    }
  }, 60_000);

  it("roles: anonymous, stranger, viewer, editor are rejected and nothing changes", async () => {
    const { gardenId } = await seedGarden(1);
    const before = await gardenRow(gardenId);
    const input = { ...place, boundary: ring() };
    as(null);
    expect(await migrate.linkV1Plan(gardenId, input)).toMatchObject({
      ok: false,
      error: "signInRequired",
    });
    as("stranger");
    expect(await migrate.linkV1Plan(gardenId, input)).toMatchObject({
      ok: false,
      error: "notFound",
    });
    as("viewer");
    expect(await migrate.linkV1Plan(gardenId, input)).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    as("editor");
    expect(await migrate.linkV1Plan(gardenId, input)).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    const after = await gardenRow(gardenId);
    expect(after.boundary).toBeNull();
    expect(after).toEqual(before);
    expect(
      await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, gardenId)),
    ).toHaveLength(0);
  });

  it("dismissV1Banner: non-member/anon cannot write the cookie; owner can; viewer rejected", async () => {
    const { gardenId } = await seedGarden(2);
    h.cookieSet.mockClear();
    as(null);
    expect(await migrate.dismissV1Banner(gardenId)).toMatchObject({ ok: false });
    as("stranger");
    expect(await migrate.dismissV1Banner(gardenId)).toMatchObject({ ok: false, error: "notFound" });
    as("viewer");
    expect(await migrate.dismissV1Banner(gardenId)).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.cookieSet).not.toHaveBeenCalled();
    as("owner");
    expect(await migrate.dismissV1Banner(gardenId)).toMatchObject({ ok: true });
    expect(h.cookieSet).toHaveBeenCalledWith(
      `gj_v1_later_${gardenId}`,
      userIds.owner,
      expect.objectContaining({ httpOnly: true, sameSite: "lax" }),
    );
  });

  it("happy path: geometry, FK, counts preserved, lawn, then alreadyLinked", async () => {
    const { gardenId, bedIds } = await seedGarden(3);
    await seedContent(gardenId, bedIds);
    const before = await counts(gardenId);
    as("owner");
    const input = { cellM: 2, rotationDeg: 90, offset: { x: 10, y: 5 }, boundary: ring() };
    const r = await migrate.linkV1Plan(gardenId, input);
    expect(r).toEqual({ ok: true, data: { linked: 3 } });
    expect(await counts(gardenId)).toEqual(before);

    const g = await gardenRow(gardenId);
    expect(g.boundary).not.toBeNull();
    expect(g.originLat).not.toBeNull();
    expect(Number(g.areaM2)).toBeGreaterThan(1000);

    const rows = await db
      .select({
        name: S.beds.name,
        gx: S.beds.gridX,
        gw: S.beds.gridW,
        oid: S.beds.objectId,
        ok: S.beds.objectKind,
        kind: S.gardenObjects.kind,
        geom: S.gardenObjects.geometry,
        createdBy: S.gardenObjects.createdBy,
      })
      .from(S.beds)
      .innerJoin(S.gardenObjects, eq(S.gardenObjects.id, S.beds.objectId))
      .where(eq(S.beds.gardenId, gardenId));
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.ok).toBe("bed");
      expect(row.kind).toBe("bed");
      expect(row.createdBy).toBe(userIds.owner);
    }
    // bed0: grid (2,1,3,2) 12x12 cell 2 rot 90 offset (10,5):
    // centre cell (3.5,2) -> centred (-5, 8) -> rotated CCW 90 -> (-8,-5) -> +offset = (2, 0)
    const bed0 = rows.find((x) => x.name.endsWith("bed0"))!;
    expect(bed0.geom).toEqual({ type: "rect", x: 2, y: 0, w: 6, h: 4, rot: 90 });
    // mapping preserved per bed (name -> its own geometry): bed1 (6,4,2,2): centre (7,5) -> (2,2)*...
    const bed1 = rows.find((x) => x.name.endsWith("bed1"))!;
    // centred ((7-6)*2, (6-5)*2) = (2, 2) -> rot90 -> (-2, 2) -> (8, 7)
    expect(bed1.geom).toEqual({ type: "rect", x: 8, y: 7, w: 4, h: 4, rot: 90 });

    // lawn row exists and area = boundary - beds (beds inside the plot? check loosely)
    const lawn = await db
      .select()
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, gardenId), eq(S.gardenObjects.kind, "lawn")));
    log("[lawn rows]", lawn.length, JSON.stringify(lawn[0]?.attributes ?? null), "area", g.areaM2);
    expect(lawn).toHaveLength(1);

    // second call
    const again = await migrate.linkV1Plan(gardenId, input);
    expect(again).toMatchObject({ ok: false, error: "alreadyLinked" });
    expect(
      await db
        .select()
        .from(S.gardenObjects)
        .where(and(eq(S.gardenObjects.gardenId, gardenId), eq(S.gardenObjects.kind, "bed"))),
    ).toHaveLength(3);

    // composite FK: pointing a bed at a non-bed object must fail
    await expect(
      db.execute(
        sql`update bed set object_id = ${lawn[0].id}, object_kind = 'bed' where id = ${bedIds[0]}`,
      ),
    ).rejects.toThrow();
  });

  it("deleteObject on a migrated bed unlinks it and keeps plants, tasks, logs", async () => {
    const { gardenId, bedIds } = await seedGarden(4);
    await seedContent(gardenId, bedIds);
    as("owner");
    expect((await migrate.linkV1Plan(gardenId, { ...place, boundary: ring() })).ok).toBe(true);
    const before = await counts(gardenId);
    const [bed] = await db.select().from(S.beds).where(eq(S.beds.id, bedIds[0]));
    as("editor");
    expect(await objectsActions.deleteObject(gardenId, bed.objectId!)).toMatchObject({ ok: true });
    const after = await counts(gardenId);
    expect(after).toEqual(before);
    const [bed2] = await db.select().from(S.beds).where(eq(S.beds.id, bedIds[0]));
    expect(bed2.objectId).toBeNull();
    expect(bed2.objectKind).toBeNull();
  });

  it("rollback: too-large bed rect, bad boundary, and forced syncLawn failure leave the garden V1", async () => {
    // 30x30 grid, cell 10 => a 30x30 bed is 300 m wide (is it within limits? find out)
    const { gardenId, bedIds } = await seedGarden(5, {
      cols: 30,
      rows: 30,
      beds: [[0, 0, 30, 30]],
    });
    await seedContent(gardenId, bedIds);
    const before = await counts(gardenId);
    as("owner");
    const big = await migrate.linkV1Plan(gardenId, {
      cellM: 10,
      rotationDeg: 0,
      offset: { x: 0, y: 0 },
      boundary: ring(),
    });
    log("[big bed result]", JSON.stringify(big));
    const g1 = await gardenRow(gardenId);
    if (!big.ok) {
      expect(g1.boundary).toBeNull();
    }

    // bowtie boundary
    const bow = {
      type: "Polygon" as const,
      coordinates: [
        [
          [25.2796, 54.6868],
          [25.2804, 54.6872],
          [25.2804, 54.6868],
          [25.2796, 54.6872],
          [25.2796, 54.6868],
        ],
      ],
    };
    const { gardenId: g2, bedIds: b2 } = await seedGarden(6);
    await seedContent(g2, b2);
    const bad = await migrate.linkV1Plan(g2, { ...place, boundary: bow });
    expect(bad).toMatchObject({ ok: false });
    log("[bowtie result]", JSON.stringify(bad));
    expect((await gardenRow(g2)).boundary).toBeNull();

    // force a failure after every write (syncLawn is last)
    const { gardenId: g3, bedIds: b3 } = await seedGarden(7);
    await seedContent(g3, b3);
    const c3 = await counts(g3);
    h.failSync = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const forced = await migrate.linkV1Plan(g3, { ...place, boundary: ring() });
    spy.mockRestore();
    h.failSync = false;
    expect(forced).toMatchObject({ ok: false, error: "generic" });
    const row3 = await gardenRow(g3);
    expect(row3.boundary).toBeNull();
    expect(row3.originLat).toBeNull();
    expect(row3.areaM2).toBeNull();
    expect(
      await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, g3)),
    ).toHaveLength(0);
    const linked = await db
      .select()
      .from(S.beds)
      .where(and(eq(S.beds.gardenId, g3), sql`object_id is not null`));
    expect(linked).toHaveLength(0);
    expect(await counts(g3)).toEqual(c3);
    // and it can be retried successfully afterwards
    expect((await migrate.linkV1Plan(g3, { ...place, boundary: ring() })).ok).toBe(true);
    void before;
  }, 60_000);

  it("zod edge inputs: NaN, huge, missing fields never reach the DB", async () => {
    const { gardenId } = await seedGarden(8);
    as("owner");
    const base = { ...place, boundary: ring() };
    for (const bad of [
      { ...base, cellM: 0 },
      { ...base, cellM: 11 },
      { ...base, cellM: Number.NaN },
      { ...base, rotationDeg: 361 },
      { ...base, offset: { x: 6000, y: 0 } },
      { ...base, offset: undefined },
      { cellM: 1, rotationDeg: 0, offset: { x: 0, y: 0 } },
      null,
      "x",
    ]) {
      const r = await migrate.linkV1Plan(gardenId, bad);
      expect(r.ok).toBe(false);
    }
    expect((await gardenRow(gardenId)).boundary).toBeNull();
  });

  it("garden with no beds and with a V2 0x0 bed", async () => {
    const empty = await seedGarden(9, { beds: [] });
    as("owner");
    const r = await migrate.linkV1Plan(empty.gardenId, { ...place, boundary: ring() });
    expect(r).toEqual({ ok: true, data: { linked: 0 } });
    expect((await gardenRow(empty.gardenId)).boundary).not.toBeNull();

    const z = await seedGarden(10, { beds: [[0, 0, 0, 0]] });
    await seedContent(z.gardenId, z.bedIds);
    const r2 = await migrate.linkV1Plan(z.gardenId, { ...place, boundary: ring() });
    log("[0x0 bed result]", JSON.stringify(r2));
    const [bed] = await db.select().from(S.beds).where(eq(S.beds.id, z.bedIds[0]));
    log("[0x0 bed row]", bed.objectId ? "linked" : "unlinked", bed.gridW, bed.gridH);
    if (r2.ok) {
      // D4: a 0x0 bed gets a real 1x1 grid size, so deleteObject unlinks instead of deleting it.
      expect([bed.gridW, bed.gridH]).toEqual([1, 1]);
      const before = await counts(z.gardenId);
      const res = await objectsActions.deleteObject(z.gardenId, bed.objectId!);
      log(
        "[0x0 deleteObject]",
        JSON.stringify(res),
        JSON.stringify(before),
        JSON.stringify(await counts(z.gardenId)),
      );
    }
  });

  it("existing origin is kept and the boundary is judged against it", async () => {
    const s = await seedGarden(11);
    await db
      .update(S.gardens)
      .set({ originLat: 54.687, originLng: 25.28 })
      .where(eq(S.gardens.id, s.gardenId));
    as("owner");
    const r = await migrate.linkV1Plan(s.gardenId, { ...place, boundary: ring() });
    expect(r.ok).toBe(true);
    const g = await gardenRow(s.gardenId);
    expect(g.originLat).toBe(54.687);
    expect(g.originLng).toBe(25.28);
  });

  it("concurrency: 4 parallel linkV1Plan -> exactly one wins; no duplicates", async () => {
    const { gardenId } = await seedGarden(12);
    as("owner");
    const input = { ...place, boundary: ring() };
    const res = await Promise.all([1, 2, 3, 4].map(() => migrate.linkV1Plan(gardenId, input)));
    log("[parallel link]", JSON.stringify(res));
    expect(res.filter((x) => x.ok)).toHaveLength(1);
    expect(res.filter((x) => !x.ok && x.error === "alreadyLinked")).toHaveLength(3);
    expect(
      await db
        .select()
        .from(S.gardenObjects)
        .where(and(eq(S.gardenObjects.gardenId, gardenId), eq(S.gardenObjects.kind, "bed"))),
    ).toHaveLength(3);
    expect(
      await db
        .select()
        .from(S.gardenObjects)
        .where(and(eq(S.gardenObjects.gardenId, gardenId), eq(S.gardenObjects.kind, "lawn"))),
    ).toHaveLength(1);
  }, 60_000);

  it("concurrency: link vs createObjects / createBed / deleteBed / updateBedPosition (5 rounds)", async () => {
    const summary: string[] = [];
    for (let i = 0; i < 5; i++) {
      const s = await seedGarden(20 + i);
      as("owner");
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const rect = (x: number) => ({
        kind: "bed",
        name: `${TAG}-v2bed`,
        geometry: { type: "rect", x, y: 15, w: 1, h: 1, rot: 0 },
      });
      const results = await Promise.all([
        migrate.linkV1Plan(s.gardenId, { ...place, boundary: ring() }),
        objectsActions.createObjects(s.gardenId, [rect(15), rect(-15)]),
        bedsActions.createBed(s.gardenId, {
          name: `${TAG}-late`,
          gridX: 9,
          gridY: 9,
          gridW: 1,
          gridH: 1,
        }),
        bedsActions.deleteBed(s.bedIds[1]),
        bedsActions.updateBedPosition({ id: s.bedIds[2], gridX: 0, gridY: 0, gridW: 2, gridH: 2 }),
      ]);
      spy.mockRestore();
      summary.push(JSON.stringify(results.map((r) => (r.ok ? "ok" : r.error))));
      const g = await gardenRow(s.gardenId);
      const orphan = await db
        .select({ name: S.beds.name })
        .from(S.beds)
        .where(and(eq(S.beds.gardenId, s.gardenId), sql`object_id is null`));
      const objBeds = await db
        .select({ id: S.gardenObjects.id })
        .from(S.gardenObjects)
        .where(and(eq(S.gardenObjects.gardenId, s.gardenId), eq(S.gardenObjects.kind, "bed")));
      const linkedBeds = await db
        .select({ id: S.beds.id })
        .from(S.beds)
        .where(and(eq(S.beds.gardenId, s.gardenId), sql`object_id is not null`));
      summary.push(
        `  boundary=${g.boundary ? "set" : "null"} orphanBeds=[${orphan.map((o) => o.name.replace(TAG, "")).join(",")}] bedObjects=${objBeds.length} linkedBeds=${linkedBeds.length}`,
      );
      expect(results.some((r) => !r.ok && r.error === "generic")).toBe(false);
    }
    log("[race summary]\n" + summary.join("\n"));
  }, 120_000);

  it("lawn area = boundary - beds; timing for 50/150 beds; post-link V1 deleteBed", async () => {
    const shoelace = (p: number[][]) => {
      let a = 0;
      for (let i = 0; i < p.length; i++) {
        const [x1, y1] = p[i];
        const [x2, y2] = p[(i + 1) % p.length];
        a += x1 * y2 - x2 * y1;
      }
      return Math.abs(a) / 2;
    };
    const s = await seedGarden(40);
    as("owner");
    await migrate.linkV1Plan(s.gardenId, {
      cellM: 2,
      rotationDeg: 90,
      offset: { x: 10, y: 5 },
      boundary: ring(),
    });
    const g = await gardenRow(s.gardenId);
    const [lawn] = await db
      .select({ g: S.gardenObjects.geometry })
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, s.gardenId), eq(S.gardenObjects.kind, "lawn")));
    const mp = lawn.g as { polygons: { outer: number[][]; holes: number[][][] }[] };
    const area = mp.polygons.reduce(
      (t, p) => t + shoelace(p.outer) - p.holes.reduce((h, x) => h + shoelace(x), 0),
      0,
    );
    log(
      "[lawn area]",
      area,
      "boundary",
      g.areaM2,
      "beds 56 => expected approx",
      Number(g.areaM2) - 56,
    );
    expect(Math.abs(area - (Number(g.areaM2) - 56))).toBeLessThan(10);

    // post-link V1 delete of a migrated bed (issue #110 territory)
    as("editor");
    const del = await bedsActions.deleteBed(s.bedIds[0]);
    const objs = await db
      .select({ id: S.gardenObjects.id })
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, s.gardenId), eq(S.gardenObjects.kind, "bed")));
    log(
      "[post-link deleteBed]",
      JSON.stringify(del),
      "bed objects left",
      objs.length,
      "(3 before)",
    );

    for (const n of [50, 150]) {
      const defs: Array<[number, number, number, number]> = [];
      for (let i = 0; i < n; i++) defs.push([i % 30, Math.floor(i / 30), 1, 1]);
      const t = await seedGarden(41 + n, { cols: 30, rows: 30, beds: defs });
      as("owner");
      const t0 = Date.now();
      const r = await migrate.linkV1Plan(t.gardenId, { ...place, cellM: 1, boundary: ring() });
      log("[timing]", n, "beds", JSON.stringify(r), `${Date.now() - t0} ms`);
    }
  }, 120_000);

  it("re-verify: 0x0 bed ends 1x1 and deleteObject unlinks it keeping plants", async () => {
    const z = await seedGarden(60, { beds: [[0, 0, 0, 0]] });
    await seedContent(z.gardenId, z.bedIds);
    as("owner");
    expect((await migrate.linkV1Plan(z.gardenId, { ...place, boundary: ring() })).ok).toBe(true);
    const [bed] = await db.select().from(S.beds).where(eq(S.beds.id, z.bedIds[0]));
    expect([bed.gridW, bed.gridH]).toEqual([1, 1]);
    const before = await counts(z.gardenId);
    expect(await objectsActions.deleteObject(z.gardenId, bed.objectId!)).toMatchObject({
      ok: true,
    });
    expect(await counts(z.gardenId)).toEqual(before);
    const [after] = await db.select().from(S.beds).where(eq(S.beds.id, z.bedIds[0]));
    expect(after.objectId).toBeNull();
  });

  it("re-verify: V1 deleteBed/updateBedPosition on a migrated bed -> notFound, no change; plain bed works", async () => {
    const s = await seedGarden(61);
    as("owner");
    expect((await migrate.linkV1Plan(s.gardenId, { ...place, boundary: ring() })).ok).toBe(true);
    const objsBefore = await db
      .select()
      .from(S.gardenObjects)
      .where(eq(S.gardenObjects.gardenId, s.gardenId));
    const bedsBefore = await db.select().from(S.beds).where(eq(S.beds.gardenId, s.gardenId));
    for (const who of ["owner", "editor"]) {
      as(who);
      expect(await bedsActions.deleteBed(s.bedIds[0])).toMatchObject({
        ok: false,
        error: "notFound",
      });
      expect(
        await bedsActions.updateBedPosition({
          id: s.bedIds[0],
          gridX: 5,
          gridY: 5,
          gridW: 2,
          gridH: 2,
        }),
      ).toMatchObject({ ok: false, error: "notFound" });
    }
    as("viewer");
    expect(await bedsActions.deleteBed(s.bedIds[0])).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    as("stranger");
    expect(await bedsActions.deleteBed(s.bedIds[0])).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(
      await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, s.gardenId)),
    ).toEqual(objsBefore);
    expect(await db.select().from(S.beds).where(eq(S.beds.gardenId, s.gardenId))).toEqual(
      bedsBefore,
    );

    // plain V1 bed in a V1 garden still works
    const p = await seedGarden(62);
    as("editor");
    expect(
      await bedsActions.updateBedPosition({
        id: p.bedIds[0],
        gridX: 7,
        gridY: 7,
        gridW: 2,
        gridH: 2,
      }),
    ).toMatchObject({ ok: true });
    const [moved] = await db.select().from(S.beds).where(eq(S.beds.id, p.bedIds[0]));
    expect([moved.gridX, moved.gridY]).toEqual([7, 7]);
    expect(await bedsActions.deleteBed(p.bedIds[1])).toMatchObject({ ok: true });
    expect(await db.select().from(S.beds).where(eq(S.beds.id, p.bedIds[1]))).toHaveLength(0);
  });

  it("re-verify: row-count mismatch (trigger swallows one bed UPDATE) rolls back", async () => {
    const s = await seedGarden(63);
    await seedContent(s.gardenId, s.bedIds);
    const c0 = await counts(s.gardenId);
    await db.execute(
      sql.raw(
        `create or replace function qa38_skip() returns trigger language plpgsql as $$ begin if old.id = '${s.bedIds[1]}' then return null; end if; return new; end $$`,
      ),
    );
    await db.execute(
      sql.raw(
        `create trigger qa38_skip_trg before update on bed for each row execute function qa38_skip()`,
      ),
    );
    try {
      as("owner");
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const r = await migrate.linkV1Plan(s.gardenId, { ...place, boundary: ring() });
      spy.mockRestore();
      expect(r).toMatchObject({ ok: false, error: "generic" });
    } finally {
      await db.execute(sql.raw(`drop trigger if exists qa38_skip_trg on bed`));
      await db.execute(sql.raw(`drop function if exists qa38_skip()`));
    }
    const g = await gardenRow(s.gardenId);
    expect(g.boundary).toBeNull();
    expect(
      await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, s.gardenId)),
    ).toHaveLength(0);
    expect(await counts(s.gardenId)).toEqual(c0);
    expect(
      await db
        .select()
        .from(S.beds)
        .where(and(eq(S.beds.gardenId, s.gardenId), sql`object_id is not null`)),
    ).toHaveLength(0);
  });

  it("large grid: 900 1x1 beds, timing and lawn", async () => {
    const defs: Array<[number, number, number, number]> = [];
    for (let x = 0; x < 30; x++) for (let y = 0; y < 30; y++) defs.push([x, y, 1, 1]);
    const s = await seedGarden(30, { cols: 30, rows: 30, beds: defs });
    as("owner");
    const t0 = Date.now();
    const r = await migrate.linkV1Plan(s.gardenId, {
      cellM: 1,
      rotationDeg: 33,
      offset: { x: 0, y: 0 },
      boundary: ring(),
    });
    const ms = Date.now() - t0;
    log("[900 beds]", JSON.stringify(r), `${ms} ms`);
    expect(r).toEqual({ ok: true, data: { linked: 900 } });
    const lawn = await db
      .select({ a: S.gardenObjects.attributes, g: S.gardenObjects.geometry })
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, s.gardenId), eq(S.gardenObjects.kind, "lawn")));
    log("[900 beds lawn rows]", lawn.length, JSON.stringify(lawn[0]?.a ?? null).slice(0, 200));
    const nb = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(S.beds)
      .where(and(eq(S.beds.gardenId, s.gardenId), sql`object_id is not null`));
    expect(nb[0].c).toBe(900);
  }, 120_000);
});
