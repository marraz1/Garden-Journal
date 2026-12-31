/**
 * QA (IMG-07): DB-backed frame check on the Neon DEV branch only. Not part of
 * `npm test`; runs only with RUN_DB_TESTS=1 and DATABASE_URL on ep-round-dawn.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad");
const TAG = `qa160-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("IMG-07 frame check on dev DB", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let O: typeof import("@/actions/objects");
  const users: Record<string, string> = {};
  const gardens: Record<string, string> = {};
  const as = (who: string) => (h.session = { user: { id: users[who] } });
  const tree = (x: number, y: number, r = 1) => ({
    kind: "tree",
    geometry: { type: "point", x, y, r },
  });
  const count = async (g: string) =>
    (await db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, g))).filter(
      (o) => o.kind !== "lawn",
    ).length;

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    O = await import("@/actions/objects");
    for (const who of ["owner", "viewer"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      users[who] = u.id;
    }
    for (const kind of ["image", "map"]) {
      const [g] = await db
        .insert(S.gardens)
        .values({
          ownerId: users.owner,
          name: `${TAG}-${kind}`,
          originLat: kind === "image" ? 0 : 54.7,
          originLng: kind === "image" ? 0 : 25.3,
          ...(kind === "image"
            ? {
                backgroundUrl: "https://example.invalid/x.webp",
                backgroundPathname: "backgrounds/x/x.webp",
                backgroundWidthPx: 1000,
                backgroundHeightPx: 500,
                backgroundMPerPx: 0.1, // 100 x 50 m
              }
            : {}),
        })
        .returning({ id: S.gardens.id });
      gardens[kind] = g.id;
      await db.insert(S.gardenMembers).values([
        { gardenId: g.id, userId: users.owner, role: "owner" },
        { gardenId: g.id, userId: users.viewer, role: "viewer" },
      ]);
    }
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await db.delete(S.gardens).where(like(S.gardens.name, `${TAG}%`));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(users)));
  }, 60_000);

  it("createObject: inside ok, outside refused, edge+tolerance", async () => {
    as("owner");
    const g = gardens.image;
    expect((await O.createObject(g, tree(10, 10))).ok).toBe(true);
    const out = await O.createObject(g, tree(60, 0));
    expect(out).toMatchObject({ ok: false, error: "objectOutsideImage" });
    expect(await O.createObject(g, tree(49, 0, 1))).toMatchObject({ ok: true }); // touches 50
    expect(await O.createObject(g, tree(49.6, 0, 1))).toMatchObject({ ok: false });
    expect(await O.createObject(g, tree(0, 26, 1))).toMatchObject({ ok: false }); // H=25
    expect(await O.createObject(g, tree(-50, -25, 0.2))).toMatchObject({ ok: false });
  });

  it("createObjects: batch index, atomic", async () => {
    as("owner");
    const g = gardens.image;
    const before = await count(g);
    const r = await O.createObjects(g, [tree(1, 1), tree(2, 2), tree(500, 0), tree(3, 3)]);
    expect(r).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
      fieldErrors: { items: ["2"] },
    });
    expect(await count(g)).toBe(before);
    const ok = await O.createObjects(g, [tree(1, 1), tree(2, 2)]);
    expect(ok.ok).toBe(true);
    expect(await count(g)).toBe(before + 2);
  });

  it("updateObject: move out refused, rename of outside object ok, resize out refused", async () => {
    as("owner");
    const g = gardens.image;
    const c = await O.createObject(g, tree(40, 0, 1));
    if (!c.ok) throw new Error("create");
    const id = c.data.id;
    expect(
      await O.updateObject(g, id, { geometry: { type: "point", x: 80, y: 0, r: 1 } }),
    ).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
    });
    // shrink the scale underneath: object at x=40 now outside (frame 50 x 25 m)
    await db.update(S.gardens).set({ backgroundMPerPx: 0.05 }).where(eq(S.gardens.id, g));
    expect(await O.updateObject(g, id, { name: "renamed" })).toMatchObject({ ok: true });
    expect(await O.updateObject(g, id, { attributes: {} })).toMatchObject({ ok: true });
    // same geometry re-sent while outside is refused (geometry present in patch)
    const resend = await O.updateObject(g, id, { geometry: { type: "point", x: 40, y: 0, r: 1 } });
    expect(resend).toMatchObject({ ok: false, error: "objectOutsideImage" });
    // moving it inside works
    expect(
      await O.updateObject(g, id, { geometry: { type: "point", x: 5, y: 0, r: 1 } }),
    ).toMatchObject({ ok: true });
    // diameter growing past the edge
    const big = await O.updateObject(g, id, { diameterM: 30 });
    expect(big).toMatchObject({ ok: false, error: "objectOutsideImage" });
    await db.update(S.gardens).set({ backgroundMPerPx: 0.1 }).where(eq(S.gardens.id, g));
  });

  it("viewer cannot write; map garden unchecked", async () => {
    as("viewer");
    expect(await O.createObject(gardens.image, tree(1, 1))).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    as("owner");
    // far outside any image frame, but a map garden: no frame check
    expect(await O.createObject(gardens.map, tree(900, 900))).toMatchObject({ ok: true });
    const batch = await O.createObjects(gardens.map, [tree(800, 0), tree(-700, 50)]);
    expect(batch.ok).toBe(true);
  });
});
