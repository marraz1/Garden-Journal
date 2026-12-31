/**
 * DB-backed checks of the /plan page loaders (#126 item 1, #131): `listPlanObjects`,
 * `listPlanObjectFacts`, `listPlanObjectInfo` and `getActiveGarden`, as owner / editor /
 * viewer / non-member, for an image garden and a V1 garden, plus malformed geometry rows.
 * NOT part of `npm test`: it only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the
 * Neon DEV branch (host contains `ep-round-dawn`, never `ep-broad-poetry`). Synthetic rows
 * carry a unique tag and are deleted in afterAll (gardens cascade; users are removed too).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/plan-objects.loaders.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray, like, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
  cookie: undefined as string | undefined,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "gj_active_garden" && h.cookie ? { value: h.cookie } : undefined,
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");
const TAG = `qa202-ld-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("plan loaders against the Neon dev branch", () => {
  vi.setConfig({ testTimeout: 60_000 });
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let Q: typeof import("@/lib/queries/plan-objects");
  let G: typeof import("@/lib/gardens");
  const users: Record<string, string> = {};
  const g = { img: "", v1: "", foreign: "", bad: "" };
  const ids = { imgBed: "", imgTree: "", foreignBed: "", foreignTree: "" };
  const as = (who: string | null) => {
    h.session = who ? { user: { id: users[who] } } : null;
  };
  const rect = { type: "rect", x: 3, y: 3, w: 2, h: 1, rot: 0 };
  const pt = { type: "point", x: 1, y: 1, r: 1 };

  async function garden(
    label: string,
    image: boolean,
    members: [string, "owner" | "editor" | "viewer"][],
  ) {
    const [row] = await db
      .insert(S.gardens)
      .values({
        ownerId: users[members[0][0]],
        name: `${TAG}-${label}`,
        ...(image
          ? {
              originLat: 0,
              originLng: 0,
              boundary: {
                type: "Polygon" as const,
                coordinates: [
                  [
                    [-0.0001, -0.0001],
                    [0.0001, -0.0001],
                    [0.0001, 0.0001],
                    [-0.0001, 0.0001],
                    [-0.0001, -0.0001],
                  ],
                ],
              },
              backgroundUrl: "https://example.invalid/x.webp",
              backgroundPathname: "backgrounds/x/x.webp",
              backgroundWidthPx: 1000,
              backgroundHeightPx: 500,
              backgroundMPerPx: 0.1,
            }
          : {}),
      })
      .returning({ id: S.gardens.id });
    await db
      .insert(S.gardenMembers)
      .values(members.map(([who, role]) => ({ gardenId: row.id, userId: users[who], role })));
    return row.id;
  }

  /** A bed object (with its bed row and a plant), a tree, a task and a harvest log. */
  async function populate(gardenId: string, label: string, authorId: string, kg: number) {
    const [bed, tree] = await db
      .insert(S.gardenObjects)
      .values([
        { gardenId, kind: "bed", name: `${TAG}-${label}-bed`, geometry: rect },
        { gardenId, kind: "tree", name: `${TAG}-${label}-tree`, geometry: pt },
      ])
      .returning({ id: S.gardenObjects.id });
    const [bedRow] = await db
      .insert(S.beds)
      .values({
        gardenId,
        name: `${TAG}-${label}-bed`,
        objectId: bed.id,
        objectKind: "bed",
        gridX: 0,
        gridY: 0,
        gridW: 0,
        gridH: 0,
      })
      .returning({ id: S.beds.id });
    await db
      .insert(S.plants)
      .values({ bedId: bedRow.id, freeformName: `${TAG}-${label}-plant`, quantity: 1 });
    await db
      .insert(S.tasks)
      .values({ gardenId, objectId: bed.id, title: `${TAG}-${label}-task`, dueDate: "2026-06-01" });
    await db.insert(S.progressLogs).values({
      gardenId,
      objectId: bed.id,
      authorId,
      occurredAt: new Date("2026-06-15T09:00:00Z"),
      note: `${TAG}-${label}-log`,
      metrics: { harvestKg: kg },
    });
    return { bed: bed.id, tree: tree.id };
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    Q = await import("@/lib/queries/plan-objects");
    G = await import("@/lib/gardens");
    for (const who of ["owner", "editor", "viewer", "stranger", "other"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      users[who] = u.id;
    }
    const team: [string, "owner" | "editor" | "viewer"][] = [
      ["owner", "owner"],
      ["editor", "editor"],
      ["viewer", "viewer"],
    ];
    g.img = await garden("img", true, team);
    g.v1 = await garden("v1", false, team);
    g.foreign = await garden("foreign", true, [["other", "owner"]]);
    g.bad = await garden("bad", true, [["owner", "owner"]]);

    const mine = await populate(g.img, "img", users.owner, 2.5);
    ids.imgBed = mine.bed;
    ids.imgTree = mine.tree;
    const theirs = await populate(g.foreign, "foreign", users.other, 99);
    ids.foreignBed = theirs.bed;
    ids.foreignTree = theirs.tree;

    // A V1 garden: grid beds only, no boundary, no origin, no objects.
    await db.insert(S.beds).values([
      { gardenId: g.v1, name: `${TAG}-v1-bed0`, gridX: 1, gridY: 1, gridW: 2, gridH: 2 },
      { gardenId: g.v1, name: `${TAG}-v1-bed1`, gridX: 5, gridY: 5, gridW: 2, gridH: 2 },
    ]);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Gardens cascade to members, objects, beds, plants, tasks and logs.
    await db.delete(S.gardens).where(like(S.gardens.name, `${TAG}%`));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(users)));
  }, 60_000);

  const everything = (who: string, gardenId: string, locale = "en") => {
    as(who);
    return Promise.all([
      Q.listPlanObjects(gardenId),
      Q.listPlanObjectFacts(gardenId, locale),
      Q.listPlanObjectInfo(gardenId, locale),
    ]);
  };

  describe.each(["owner", "editor", "viewer"])("image garden as %s", (who) => {
    it.each(["lt", "en"])("sees exactly its own objects and facts (%s)", async (locale) => {
      const [objects, facts, info] = await everything(who, g.img, locale);
      expect(objects.map((o) => o.id).sort()).toEqual([ids.imgBed, ids.imgTree].sort());
      const bed = objects.find((o) => o.id === ids.imgBed)!;
      expect(bed).toMatchObject({
        kind: "bed",
        name: `${TAG}-img-bed`,
        geometry: rect,
        family: "other",
      });
      expect(objects.find((o) => o.id === ids.imgTree)).toMatchObject({
        kind: "tree",
        family: null,
      });
      expect(facts[ids.imgBed]).toMatchObject({
        openTasks: 1,
        entries: 1,
        harvest: { year: 2026, kg: 2.5 },
      });
      // No cross-garden leak: nothing of the other garden in any loader.
      const blob = JSON.stringify([objects, facts, info]);
      for (const foreign of [ids.foreignBed, ids.foreignTree, `${TAG}-foreign`]) {
        expect(blob).not.toContain(foreign);
      }
      expect(Object.keys(facts)).not.toContain(ids.foreignBed);
      expect(
        Object.keys(info).filter((k) => [ids.foreignBed, ids.foreignTree].includes(k)),
      ).toEqual([]);
    });
  });

  describe.each(["owner", "editor", "viewer"])("V1 garden as %s", (who) => {
    it("loads without error and returns no objects", async () => {
      const [objects, facts, info] = await everything(who, g.v1);
      expect(objects).toEqual([]);
      expect(facts).toEqual({});
      expect(info).toEqual({});
    });
  });

  it("a non-member gets the not-found error from every loader, for an image and a V1 garden", async () => {
    for (const gardenId of [g.img, g.v1]) {
      for (const call of [
        () => Q.listPlanObjects(gardenId),
        () => Q.listPlanObjectFacts(gardenId, "en"),
        () => Q.listPlanObjectInfo(gardenId, "lt"),
      ]) {
        as("stranger");
        await expect(call()).rejects.toMatchObject({ name: "GardenNotFoundError" });
      }
    }
    // A member of another garden is a non-member here too, and the error names nothing.
    as("other");
    const err = await Q.listPlanObjects(g.img).catch((e: Error) => e);
    expect(err).toMatchObject({ name: "GardenNotFoundError", message: "Garden not found" });
    expect(String((err as Error).message)).not.toContain(g.img);
  });

  it("an anonymous caller is rejected before any query", async () => {
    as(null);
    await expect(Q.listPlanObjects(g.img)).rejects.toMatchObject({ name: "AuthError" });
    await expect(Q.listPlanObjectFacts(g.img, "en")).rejects.toMatchObject({ name: "AuthError" });
  });

  it("the active garden cannot be pointed at a foreign garden through the cookie", async () => {
    // The /plan page loads data for getActiveGarden(); a forged cookie must fall back.
    as("stranger");
    h.cookie = g.img;
    try {
      expect(await G.getActiveGarden()).toBeNull(); // stranger owns no garden at all
      as("other");
      expect((await G.getActiveGarden())?.id).toBe(g.foreign);
      as("owner");
      h.cookie = g.foreign;
      const active = await G.getActiveGarden();
      expect(active?.id).not.toBe(g.foreign);
      expect([g.img, g.v1, g.bad]).toContain(active?.id);
    } finally {
      h.cookie = undefined;
    }
  });

  it("malformed geometry rows are skipped and never crash the loaders", async () => {
    const good = (
      await db
        .insert(S.gardenObjects)
        .values({ gardenId: g.bad, kind: "tree", name: `${TAG}-good`, geometry: pt })
        .returning({ id: S.gardenObjects.id })
    )[0].id;
    const garbage: unknown[] = [
      {}, // no type
      { type: "rect" }, // missing fields
      { type: "rect", x: 1, y: 1, w: -2, h: 1, rot: 0 }, // negative size
      { type: "rect", x: "1", y: 1, w: 2, h: 1, rot: 0 }, // wrong type
      { type: "polygon", points: [[0, 0]] }, // too few points
      { type: "polygon", points: "nope" },
      { type: "point", x: 1, y: 1, r: "big" }, // radius of the wrong type
      { type: "teleport", x: 1 }, // unknown discriminator
      { type: "multipolygon", polygons: [] },
      [1, 2, 3],
      "string",
      42,
    ];
    const kinds = ["bed", "patch", "tree", "water"] as const;
    const inserted = await db
      .insert(S.gardenObjects)
      .values(
        garbage.map((geometry, i) => ({
          gardenId: g.bad,
          kind: kinds[i % kinds.length],
          name: `${TAG}-bad${i}`,
          geometry,
        })),
      )
      .returning({ id: S.gardenObjects.id });
    await db.insert(S.gardenObjects).values({
      gardenId: g.bad,
      kind: "bush",
      name: `${TAG}-badnull`,
      // The JSON literal null (not SQL NULL), which a NOT NULL jsonb column accepts.
      geometry: sql`'null'::jsonb`,
    });
    // A bed row linked to a malformed object must not break the colour lookup.
    await db.insert(S.beds).values({
      gardenId: g.bad,
      name: `${TAG}-badbed`,
      objectId: inserted[0].id,
      objectKind: "bed",
      gridX: 0,
      gridY: 0,
      gridW: 0,
      gridH: 0,
    });
    for (const locale of ["lt", "en"]) {
      const [objects, facts, info] = await everything("owner", g.bad, locale);
      expect(objects.map((o) => o.id)).toEqual([good]);
      expect(typeof facts).toBe("object");
      expect(typeof info).toBe("object");
    }
  });
});
