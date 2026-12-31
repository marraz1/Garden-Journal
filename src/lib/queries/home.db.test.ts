/**
 * DB-backed QA checks for `getHomeData` (V2-29). NOT part of `npm test`: it only
 * runs when RUN_DB_TESTS=1 and DATABASE_URL points at the Neon DEV branch
 * (host contains `ep-round-dawn`). Synthetic rows with a unique tag, deleted in
 * afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/home.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa36-${Date.now().toString(36)}`;
let seq = 0;

describe.skipIf(!enabled)("getHomeData against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let home: typeof import("@/lib/queries/home");
  let Pool: typeof import("@neondatabase/serverless").Pool;
  const userIds: Record<string, string> = {};
  const gardenIds: string[] = [];
  const catalogIds: string[] = [];

  const rect = (x: number, y: number, w = 2, hh = 1) => ({ type: "rect", x, y, w, h: hh, rot: 0 });
  const sq = (x: number, y: number, s: number) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
    [x, y],
  ];
  const boundary = {
    type: "Polygon" as const,
    coordinates: [
      [
        [25.279689, 54.68682],
        [25.280311, 54.68682],
        [25.280311, 54.68718],
        [25.279689, 54.68718],
        [25.279689, 54.68682],
      ],
    ],
  };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: userIds[who] } } : null;
  };
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  async function newGarden(label: string, v2 = true, extra: Record<string, unknown> = {}) {
    const [g] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-${label}`,
        ...(v2 ? { boundary, originLat: 54.687, originLng: 25.28, areaM2: "1600" } : {}),
        ...extra,
      })
      .returning({ id: S.gardens.id });
    gardenIds.push(g.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: g.id, userId: userIds.owner, role: "owner" },
      { gardenId: g.id, userId: userIds.viewer, role: "viewer" },
    ]);
    return g.id;
  }
  async function catalog(name: string, from: number | null, to: number | null) {
    const [c] = await db
      .insert(S.plantCatalog)
      .values({
        nameLt: `${TAG}-${name}-${++seq}-lt`,
        nameEn: `${TAG}-${name}-${seq}-en`,
        category: "fruit_tree",
        harvestFromMonth: from,
        harvestToMonth: to,
      })
      .returning({ id: S.plantCatalog.id });
    catalogIds.push(c.id);
    return c.id;
  }
  async function obj(
    gardenId: string,
    kind: (typeof S.gardenObjects.$inferInsert)["kind"],
    name: string | null,
    geometry: unknown,
    catalogId?: string,
  ) {
    const [o] = await db
      .insert(S.gardenObjects)
      .values({ gardenId, kind, name, geometry, catalogId })
      .returning({ id: S.gardenObjects.id });
    return o.id;
  }

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    home = await import("@/lib/queries/home");
    ({ Pool } = await import("@neondatabase/serverless"));
    for (const who of ["owner", "viewer", "stranger"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      userIds[who] = u.id;
    }
  }, 60_000);

  afterAll(async () => {
    vi.useRealTimers();
    if (!db) return;
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    if (catalogIds.length)
      await db.delete(S.plantCatalog).where(inArray(S.plantCatalog.id, catalogIds));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
  }, 60_000);

  it("access: stranger and anonymous are refused", async () => {
    const g = await newGarden("acl");
    as("stranger");
    await expect(home.getHomeData(g, "en")).rejects.toThrow();
    as(null);
    await expect(home.getHomeData(g, "en")).rejects.toThrow();
    as("viewer");
    const d = await home.getHomeData(g, "en");
    expect(d.canEdit).toBe(false);
    as("owner");
    expect((await home.getHomeData(g, "en")).canEdit).toBe(true);
  });

  it("counts, area, lawn area, tags and no cross-garden leak", async () => {
    at("2026-12-22T10:00:00Z");
    as("owner");
    const A = await newGarden("A");
    const B = await newGarden("B");
    const cat = await catalog("apple", 9, 10);
    await obj(A, "bed", `${TAG}-bedA1`, rect(3, 3));
    const bedA2 = await obj(A, "bed", null, rect(8, 3));
    const treeA = await obj(A, "tree", null, { type: "point", x: 10, y: 10 }, cat);
    await obj(A, "bush", `${TAG}-bush`, { type: "point", x: 12, y: 10 });
    await obj(A, "greenhouse", null, rect(15, 5, 3, 3));
    await obj(A, "path", null, {
      type: "line",
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    await obj(A, "lawn", null, {
      type: "multipolygon",
      polygons: [{ outer: sq(0, 0, 10), holes: [sq(1, 1, 2)] }],
    });
    // Garden B secrets
    const secretObj = await obj(B, "tree", `${TAG}-SECRET-OBJ`, { type: "point", x: 1, y: 1 }, cat);
    const [secretBed] = await db
      .insert(S.beds)
      .values({ gardenId: B, name: `${TAG}-SECRET-BED` })
      .returning({ id: S.beds.id });
    await db.insert(S.plants).values({
      bedId: secretBed.id,
      freeformName: `${TAG}-SECRET-PLANT`,
      expectedHarvestDate: "2026-12-25",
    });
    await db.insert(S.tasks).values({
      gardenId: B,
      title: `${TAG}-SECRET-TASK`,
      dueDate: "2026-12-22",
    });
    // Cross-garden links planted by SQL: A's tasks/plants point at B's rows.
    await db.insert(S.tasks).values([
      { gardenId: A, title: `${TAG}-xobj`, dueDate: "2026-12-22", objectId: secretObj },
      { gardenId: A, title: `${TAG}-xbed`, dueDate: "2026-12-22", bedId: secretBed.id },
    ]);
    await db.insert(S.plants).values([
      { objectId: secretObj, freeformName: `${TAG}-xplant-obj`, expectedHarvestDate: "2026-12-26" },
      { bedId: secretBed.id, freeformName: `${TAG}-xplant-bed`, expectedHarvestDate: "2026-12-27" },
    ]);
    // Legit tasks in A
    const [bedRow] = await db
      .insert(S.beds)
      .values({ gardenId: A, name: `${TAG}-legacybed` })
      .returning({ id: S.beds.id });
    await db.insert(S.tasks).values([
      { gardenId: A, title: `${TAG}-today`, dueDate: "2026-12-22", objectId: treeA },
      { gardenId: A, title: `${TAG}-overdue`, dueDate: "2026-12-20", objectId: bedA2 },
      { gardenId: A, title: `${TAG}-legacy`, dueDate: "2026-12-22", bedId: bedRow.id },
      { gardenId: A, title: `${TAG}-future`, dueDate: "2026-12-23" },
      { gardenId: A, title: `${TAG}-done`, dueDate: "2026-12-22", status: "done" },
    ]);

    const d = await home.getHomeData(A, "en");
    const json = JSON.stringify(d);
    expect(json).not.toContain("SECRET");
    expect(d.summary.counts).toEqual({ bed: 2, tree: 1, bush: 1, greenhouse: 1, path: 1 });
    expect(d.summary.total).toBe(6);
    expect(d.summary.lawnAreaM2).toBe(96);
    expect(d.areaM2).toBe(1600);
    expect(d.isV2).toBe(true);
    expect(d.sketch).not.toBeNull();
    const titles = d.todayTasks.map((t) => t.title.replace(`${TAG}-`, ""));
    expect(titles).toEqual(expect.arrayContaining(["today", "overdue", "legacy", "xobj", "xbed"]));
    expect(titles).not.toContain("future");
    expect(titles).not.toContain("done");
    const tag = (n: string) => d.todayTasks.find((t) => t.title === `${TAG}-${n}`)?.tag;
    expect(tag("today")).toEqual({ kind: "tree", name: `${TAG}-apple-1-en` });
    expect(tag("overdue")).toEqual({ kind: "bed", name: null });
    expect(tag("legacy")).toEqual({ kind: "bed", name: `${TAG}-legacybed` });
    expect(tag("xobj")).toBeNull();
    expect(tag("xbed")).toBeNull();
    // Overdue first
    expect(d.todayTasks[0].title).toBe(`${TAG}-overdue`);
    // Lithuanian name of the tree
    const lt = await home.getHomeData(A, "lt");
    expect(lt.todayTasks.find((t) => t.title === `${TAG}-today`)?.tag?.name).toBe(
      `${TAG}-apple-1-lt`,
    );
    // Cross-garden plants must not appear in harvest.
    expect(d.harvest.map((x) => x.name)).not.toContain(`${TAG}-xplant-obj`);
    expect(d.harvest.map((x) => x.name)).not.toContain(`${TAG}-xplant-bed`);
  }, 60_000);

  it("query count is constant (3 objects vs 60 objects)", async () => {
    at("2026-12-22T10:00:00Z");
    as("owner");
    const small = await newGarden("qs");
    const big = await newGarden("qb");
    const cat = await catalog("q", 11, 2);
    await obj(small, "tree", null, { type: "point", x: 1, y: 1 }, cat);
    const rows = Array.from({ length: 60 }, (_, i) => ({
      gardenId: big,
      kind: (i % 2 ? "tree" : "bed") as "tree" | "bed",
      name: null,
      geometry: i % 2 ? { type: "point", x: i, y: 1 } : rect(i, 5),
      catalogId: i % 2 ? cat : undefined,
    }));
    await db.insert(S.gardenObjects).values(rows);
    const spy = vi.spyOn(Pool.prototype, "query");
    await home.getHomeData(small, "en");
    const n1 = spy.mock.calls.length;
    spy.mockClear();
    await home.getHomeData(big, "en");
    const n2 = spy.mock.calls.length;
    spy.mockRestore();
    console.log(`QUERYCOUNT small=${n1} big=${n2}`);
    expect(n2).toBe(n1);
  }, 60_000);

  describe("harvest merge and seasons", () => {
    async function run(today: string, windows: Array<[number | null, number | null]>) {
      at(today);
      as("owner");
      const g = await newGarden("h");
      for (const [i, [f, t]] of windows.entries()) {
        const c = await catalog(`w${i}`, f, t);
        await obj(g, "tree", `${TAG}-t${i}`, { type: "point", x: i, y: 1 }, c);
      }
      const d = await home.getHomeData(g, "en");
      return d.harvest.map((x) => `${x.name?.replace(`${TAG}-`, "")}|${x.sortDate}|${x.precision}`);
    }

    it("Dec 22 (Vilnius, UTC+2 -> 00:30 local): wrap window in season, horizon", async () => {
      const r = await run("2026-12-21T22:30:00Z", [
        [11, 2], // wraps, in season -> today 2026-12-22
        [4, 5], // Apr 1 = 100d -> in
        [5, 6], // May 1 = 130d -> out
        [null, 5],
        [13, 14], // invalid
      ]);
      console.log("HARVEST dec22", JSON.stringify(r));
      expect(r).toEqual(["t0|2026-12-22|month", "t1|2027-04-01|month"]);
    });
    it("Dec 31 22:30Z is Jan 1 in Vilnius; window 1-2 in season; 12-12 not", async () => {
      const r = await run("2026-12-31T22:30:00Z", [
        [1, 2],
        [12, 12],
        [3, 3],
        [4, 4],
      ]);
      console.log("HARVEST jan1", JSON.stringify(r));
      expect(r.slice(0, 2)).toEqual(["t0|2027-01-01|month", "t2|2027-03-01|month"]);
    });
    it("Dec 31 21:30Z is still Dec 31 in Vilnius: window 1-2 starts Jan 1 next year", async () => {
      const r = await run("2026-12-31T21:30:00Z", [[1, 2]]);
      console.log("HARVEST dec31", JSON.stringify(r));
      expect(r).toEqual(["t0|2027-01-01|month"]);
    });
    it("120-day boundary: Dec 2 -> Apr 1 is 120d (in); Dec 1 -> 121d (out)", async () => {
      expect(await run("2026-12-02T10:00:00Z", [[4, 4]])).toEqual(["t0|2027-04-01|month"]);
      expect(await run("2026-12-01T10:00:00Z", [[4, 4]])).toEqual([]);
    });
    it("leap-year horizon: Dec 3 2027 -> Apr 1 2028 is 120d (Dec 2 would be 121d)", async () => {
      expect(await run("2027-12-03T10:00:00Z", [[4, 4]])).toEqual(["t0|2028-04-01|month"]);
    });
    it("tree with dated plant listed once by that date; dated plant beyond limit, removed, past, bed plant", async () => {
      at("2026-12-22T10:00:00Z");
      as("owner");
      const g = await newGarden("dedupe");
      const c = await catalog("dd", 11, 2);
      const t = await obj(g, "tree", `${TAG}-tree`, { type: "point", x: 1, y: 1 }, c);
      const bedO = await obj(g, "bed", null, rect(5, 5));
      const [bed] = await db
        .insert(S.beds)
        .values({ gardenId: g, name: `${TAG}-bed`, objectId: bedO, objectKind: "bed" })
        .returning({ id: S.beds.id });
      await db.insert(S.plants).values([
        { objectId: t, freeformName: `${TAG}-treeplant`, expectedHarvestDate: "2027-03-01" },
        { bedId: bed.id, freeformName: `${TAG}-bedplant`, expectedHarvestDate: "2026-12-22" },
        { bedId: bed.id, freeformName: `${TAG}-past`, expectedHarvestDate: "2026-12-21" },
        {
          bedId: bed.id,
          freeformName: `${TAG}-removed`,
          expectedHarvestDate: "2026-12-30",
          status: "removed",
        },
        { bedId: bed.id, freeformName: `${TAG}-undated` },
        { bedId: bed.id, freeformName: `${TAG}-far`, expectedHarvestDate: "2028-08-08" },
      ]);
      const d = await home.getHomeData(g, "en");
      const r = d.harvest.map(
        (x) => `${x.name?.replace(`${TAG}-`, "")}|${x.sortDate}|${x.precision}`,
      );
      console.log("HARVEST dedupe", JSON.stringify(r));
      expect(r).toEqual([
        "bedplant|2026-12-22|day",
        "treeplant|2027-03-01|day",
        "far|2028-08-08|day",
      ]);
    });
    it("dedupe leak: tree's dated plant pushed out of the 8-row plant window shows tree again", async () => {
      at("2026-12-22T10:00:00Z");
      as("owner");
      const g = await newGarden("dedupe2");
      const c = await catalog("dd2", 11, 2);
      const t = await obj(g, "tree", `${TAG}-tree`, { type: "point", x: 1, y: 1 }, c);
      const bedO = await obj(g, "bed", null, rect(5, 5));
      const [bed] = await db
        .insert(S.beds)
        .values({ gardenId: g, name: `${TAG}-bed`, objectId: bedO, objectKind: "bed" })
        .returning({ id: S.beds.id });
      await db.insert(S.plants).values([
        ...Array.from({ length: 8 }, (_, i) => ({
          bedId: bed.id,
          freeformName: `${TAG}-p${i}`,
          expectedHarvestDate: `2026-12-2${3 + (i % 6)}`,
        })),
        { objectId: t, freeformName: `${TAG}-treeplant`, expectedHarvestDate: "2027-03-01" },
      ]);
      const d = await home.getHomeData(g, "en");
      const names = d.harvest.map((x) => x.name);
      console.log("HARVEST dedupe2", JSON.stringify(names));
      // 8 bed plants fill the window; tree's own dated plant is cut, so the tree
      // would reappear as a season item (today). Merge limit is 4, so look at ids.
      expect(d.harvest.filter((x) => x.id === t).length).toBeLessThanOrEqual(1);
    });
  });

  it("garden with boundary but no objects, V1 garden, origin-only garden", async () => {
    at("2026-12-22T10:00:00Z");
    as("owner");
    const empty = await newGarden("empty");
    const d = await home.getHomeData(empty, "en");
    expect(d.summary.total).toBe(0);
    expect(d.sketch).not.toBeNull();
    expect(d.summary.lawnAreaM2).toBeNull();
    const v1 = await newGarden("v1", false);
    const d1 = await home.getHomeData(v1, "en");
    expect(d1.isV2).toBe(false);
    expect(d1.sketch).toBeNull();
    expect(d1.areaM2).toBeNull();
    const origin = await newGarden("origin", false, { originLat: 54.7, originLng: 25.3 });
    const d2 = await home.getHomeData(origin, "en");
    // No boundary means the plan shows the V1 grid, so the home page agrees (hasPlanSurface).
    expect(d2.isV2).toBe(false);
    expect(d2.sketch).toBeNull();
  }, 60_000);

  it("thousands of objects: sketch size and time", async () => {
    at("2026-12-22T10:00:00Z");
    as("owner");
    const g = await newGarden("big");
    const cat = await catalog("big", 11, 2);
    const rows = Array.from({ length: 3000 }, (_, i) => {
      const k = i % 3;
      return {
        gardenId: g,
        kind: (k === 0 ? "bed" : k === 1 ? "tree" : "path") as "bed" | "tree" | "path",
        name: null,
        geometry:
          k === 0
            ? rect((i % 50) - 25, Math.floor(i / 50) - 10, 1, 1)
            : k === 1
              ? { type: "point", x: (i % 50) - 25, y: Math.floor(i / 50) - 10 }
              : {
                  type: "line",
                  points: [
                    [(i % 50) - 25, 0],
                    [(i % 50) - 24, 3],
                  ],
                },
        catalogId: k === 1 ? cat : undefined,
      };
    });
    for (let i = 0; i < rows.length; i += 500)
      await db.insert(S.gardenObjects).values(rows.slice(i, i + 500));
    const t0 = performance.now();
    const d = await home.getHomeData(g, "en");
    const ms = performance.now() - t0;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { HomeMiniMap } = await import("@/components/home/home-mini-map");
    const t1 = performance.now();
    const html = renderToStaticMarkup(
      createElement(HomeMiniMap, { sketch: d.sketch!, label: "x" }),
    );
    const rms = performance.now() - t1;
    const kinds = d.sketch!.items.reduce<Record<string, number>>((a, i) => {
      a[i.kind] = (a[i.kind] ?? 0) + 1;
      return a;
    }, {});
    console.log(
      `BIG total=${d.summary.total} counts=${JSON.stringify(d.summary.counts)} items=${d.sketch!.items.length} kindsDrawn=${JSON.stringify(kinds)} svgBytes=${html.length} fetchMs=${ms.toFixed(0)} renderMs=${rms.toFixed(1)}`,
    );
    expect(d.summary.total).toBe(3000);
    expect(d.sketch!.items.length).toBeLessThanOrEqual(300);
  }, 120_000);

  it("cleanup sanity: counts for our tag", async () => {
    const r = await db.execute(
      sql`select count(*)::int c from garden where name like ${TAG + "%"}`,
    );
    expect((r.rows[0] as { c: number }).c).toBeGreaterThan(0);
  });
});
