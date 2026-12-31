/**
 * DB-backed checks of `createObjects` (quick mark, #142): 14 / 100 / 250 marks, lawn sync,
 * RETURNING order, parallel batches, atomicity and roles, on a real transaction.
 * NOT part of `npm test`: it only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the
 * Neon DEV branch (host contains `ep-round-dawn`, never `ep-broad-poetry`). Synthetic rows
 * carry a unique tag and are deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/objects.batch.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");
const TAG = `qa202-mk-${Date.now().toString(36)}`;

type Mark = { kind: string; name: string; geometry: Record<string, unknown> };

describe.skipIf(!enabled)("createObjects against the Neon dev branch", () => {
  vi.setConfig({ testTimeout: 120_000 });
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let O: typeof import("@/actions/objects");
  let P: typeof import("@/lib/image-plan");
  let geo: typeof import("@/lib/geo");
  const users: Record<string, string> = {};
  const as = (who: string | null) => {
    h.session = who ? { user: { id: users[who] } } : null;
  };
  const size = { widthPx: 1000, heightPx: 500 }; // 100 x 50 m at 0.1 m/px
  /** Boundary 40 x 20 m centred on the origin (local x -20..20, y -10..10). */
  const ringPx = [
    [300, 150],
    [700, 150],
    [700, 350],
    [300, 350],
    [300, 150],
  ] as [number, number][];

  async function garden(label: string, image: boolean) {
    const ring = ringPx.map((p) => P.pixelToLngLat(p, size, 0.1));
    const [row] = await db
      .insert(S.gardens)
      .values({
        ownerId: users.owner,
        name: `${TAG}-${label}`,
        ...(image
          ? {
              originLat: 0,
              originLng: 0,
              boundary: { type: "Polygon" as const, coordinates: [ring.map((p) => [...p])] },
              backgroundUrl: "https://example.invalid/x.webp",
              backgroundPathname: "backgrounds/x/x.webp",
              backgroundWidthPx: size.widthPx,
              backgroundHeightPx: size.heightPx,
              backgroundMPerPx: 0.1,
            }
          : {}),
      })
      .returning({ id: S.gardens.id });
    await db.insert(S.gardenMembers).values([
      { gardenId: row.id, userId: users.owner, role: "owner" },
      { gardenId: row.id, userId: users.viewer, role: "viewer" },
    ]);
    return row.id;
  }

  /** Independent of the app's lawn code: shoelace over the stored ring, in local metres. */
  const ringArea = (pts: readonly (readonly [number, number])[]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      a += x1 * y2 - x2 * y1;
    }
    return Math.abs(a) / 2;
  };
  /** The stored boundary in local metres, as the lawn code sees it (origin 0/0). */
  const boundaryArea = () =>
    ringArea(
      ringPx
        .slice(0, -1)
        .map((p) => geo.toLocal(P.pixelToLngLat(p, size, 0.1), { lat: 0, lng: 0 }))
        .map(([x, y]) => [x, y] as [number, number]),
    );

  /**
   * Mark `i` (global index). Beds are 1x1 rects, every 5th is a 0.8 x 0.8 right triangle (a
   * polygon patch, area 0.32), every 3rd of the rest a tree point. Cells never overlap and
   * stay inside the 40 x 20 m boundary (25 columns, up to 10 rows).
   */
  const mark = (i: number): Mark => {
    const x = -18 + (i % 25) * 1.5;
    const y = -8 + Math.floor(i / 25) * 1.8;
    if (i % 5 === 4) {
      return {
        kind: "patch",
        name: `${TAG}-m${i}`,
        geometry: {
          type: "polygon",
          points: [
            [x - 0.4, y - 0.4],
            [x + 0.4, y - 0.4],
            [x - 0.4, y + 0.4],
          ],
        },
      };
    }
    if (i % 3 === 2) {
      return { kind: "tree", name: `${TAG}-m${i}`, geometry: { type: "point", x, y, r: 1 } };
    }
    return {
      kind: "bed",
      name: `${TAG}-m${i}`,
      geometry: { type: "rect", x, y, w: 1, h: 1, rot: 0 },
    };
  };
  const cutArea = (idx: number[]) =>
    idx.reduce((sum, i) => {
      const m = mark(i);
      return sum + (m.kind === "bed" ? 1 : m.kind === "patch" ? 0.32 : 0);
    }, 0);

  async function rows(gardenId: string) {
    return db.select().from(S.gardenObjects).where(eq(S.gardenObjects.gardenId, gardenId));
  }
  function lawnArea(lawn: { geometry: unknown }) {
    const g = lawn.geometry as {
      type: string;
      polygons: { outer: [number, number][]; holes: [number, number][][] }[];
    };
    expect(g.type).toBe("multipolygon");
    return g.polygons.reduce(
      (sum, p) => sum + ringArea(p.outer) - p.holes.reduce((s, hole) => s + ringArea(hole), 0),
      0,
    );
  }
  async function expectLawn(gardenId: string, idx: number[]) {
    const lawns = (await rows(gardenId)).filter((r) => r.kind === "lawn");
    expect(lawns).toHaveLength(1); // exactly one, never a duplicate
    expect(lawnArea(lawns[0])).toBeCloseTo(boundaryArea() - cutArea(idx), 1);
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    O = await import("@/actions/objects");
    P = await import("@/lib/image-plan");
    geo = await import("@/lib/geo");
    for (const who of ["owner", "viewer", "stranger"]) {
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
    await db.delete(S.users).where(inArray(S.users.id, Object.values(users)));
  }, 60_000);

  it.each([14, 100])(
    "%i marks: all stored, ids returned in input order, bed rows, one synced lawn",
    async (n) => {
      const gardenId = await garden(`n${n}`, true);
      as("owner");
      const idx = Array.from({ length: n }, (_, i) => i);
      const res = await O.createObjects(gardenId, idx.map(mark));
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.ids).toHaveLength(n);
      expect(new Set(res.data.ids).size).toBe(n);

      const stored = await rows(gardenId);
      const byId = new Map(stored.map((r) => [r.id, r]));
      // RETURNING order: ids[i] is the row that was sent as item i.
      res.data.ids.forEach((id, i) => {
        const m = mark(i);
        expect(byId.get(id), `item ${i}`).toMatchObject({ kind: m.kind, name: m.name });
        expect(byId.get(id)!.geometry).toEqual(m.geometry);
      });
      expect(stored.filter((r) => r.kind !== "lawn")).toHaveLength(n);

      const bedObjects = idx.filter((i) => mark(i).kind === "bed").map((i) => res.data.ids[i]);
      const bedRows = await db.select().from(S.beds).where(eq(S.beds.gardenId, gardenId));
      expect(bedRows.map((b) => b.objectId).sort()).toEqual([...bedObjects].sort());
      expect(bedRows.every((b) => b.objectKind === "bed")).toBe(true);

      await expectLawn(gardenId, idx);
    },
  );

  it("250 marks in one call are refused (batch cap 100), nothing is stored", async () => {
    const gardenId = await garden("n250one", true);
    as("owner");
    const res = await O.createObjects(
      gardenId,
      Array.from({ length: 250 }, (_, i) => mark(i)),
    );
    expect(res).toMatchObject({ ok: false, error: "objectInvalid" });
    expect(await rows(gardenId)).toHaveLength(0);
    expect(await db.select().from(S.beds).where(eq(S.beds.gardenId, gardenId))).toHaveLength(0);
  });

  it("250 marks as parallel batches of 100/100/50: all stored, per-batch order, one lawn", async () => {
    const gardenId = await garden("n250par", true);
    as("owner");
    const batches = [
      [0, 100],
      [100, 200],
      [200, 250],
    ].map(([a, b]) => Array.from({ length: b - a }, (_, k) => a + k));
    const results = await Promise.all(batches.map((b) => O.createObjects(gardenId, b.map(mark))));
    for (const r of results) expect(r.ok).toBe(true);

    const stored = await rows(gardenId);
    const byId = new Map(stored.map((r) => [r.id, r]));
    results.forEach((r, bi) => {
      if (!r.ok) return;
      r.data.ids.forEach((id, k) => {
        expect(byId.get(id)!.name, `batch ${bi} item ${k}`).toBe(mark(batches[bi][k]).name);
      });
    });
    expect(stored.filter((r) => r.kind !== "lawn")).toHaveLength(250);
    // The garden-row lock serialises the batches: still exactly one lawn, and it saw all 250.
    await expectLawn(
      gardenId,
      Array.from({ length: 250 }, (_, i) => i),
    );
  });

  it("is all-or-nothing: one invalid item names its index and rolls the whole batch back", async () => {
    const gardenId = await garden("atomic", true);
    as("owner");
    const items: unknown[] = Array.from({ length: 100 }, (_, i) => mark(i));
    items[57] = {
      kind: "bed",
      name: `${TAG}-bad`,
      geometry: { type: "rect", x: 0, y: 0, w: -1, h: 1, rot: 0 },
    };
    const res = await O.createObjects(gardenId, items);
    expect(res).toMatchObject({
      ok: false,
      error: "objectInvalid",
      fieldErrors: { items: ["57"] },
    });
    expect(await rows(gardenId)).toHaveLength(0);
    expect(await db.select().from(S.beds).where(eq(S.beds.gardenId, gardenId))).toHaveLength(0);
  });

  it("a V1 garden (no boundary) stores the marks and creates no lawn", async () => {
    const gardenId = await garden("v1", false);
    as("owner");
    const res = await O.createObjects(gardenId, [0, 1, 2, 3, 4].map(mark));
    expect(res.ok).toBe(true);
    const stored = await rows(gardenId);
    expect(stored).toHaveLength(5);
    expect(stored.some((r) => r.kind === "lawn")).toBe(false);
  });

  it("only editors and owners write: viewer forbidden, non-member and anonymous rejected, nothing stored", async () => {
    const gardenId = await garden("roles", true);
    const marks = [0, 1, 2].map(mark);
    as("viewer");
    expect(await O.createObjects(gardenId, marks)).toMatchObject({ ok: false, error: "forbidden" });
    as("stranger");
    expect(await O.createObjects(gardenId, marks)).toMatchObject({ ok: false, error: "notFound" });
    as(null);
    expect(await O.createObjects(gardenId, marks)).toMatchObject({
      ok: false,
      error: "signInRequired",
    });
    expect(await rows(gardenId)).toHaveLength(0);
  });

  it("an object cannot be attached to another garden by id (rows are scoped to the target garden)", async () => {
    const a = await garden("scopeA", true);
    const b = await garden("scopeB", true);
    as("owner");
    const res = await O.createObjects(a, [0, 1].map(mark));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const inB = await db
      .select({ id: S.gardenObjects.id })
      .from(S.gardenObjects)
      .where(and(eq(S.gardenObjects.gardenId, b), inArray(S.gardenObjects.id, res.data.ids)));
    expect(inB).toHaveLength(0);
  });
});
