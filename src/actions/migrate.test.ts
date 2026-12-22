import { beforeEach, describe, expect, it, vi } from "vitest";

import { PgDialect } from "drizzle-orm/pg-core";

type Write = { op: "insert" | "update" | "delete"; table: unknown; values?: unknown };

const h = vi.hoisted(() => ({
  garden: null as Record<string, unknown> | null,
  beds: [] as Record<string, unknown>[],
  /** Writes of the open transaction; moved to `committed` only if it resolves. */
  pending: [] as Write[],
  committed: [] as Write[],
  txOpened: 0,
  cookieSet: vi.fn(),
  requireGardenAccess: vi.fn(),
  calls: [] as string[],
  rowCount: null as number | null,
  syncLawn: vi.fn(),
  lockGarden: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: h.cookieSet }) }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/lib/lawn-sync", () => ({ syncLawn: h.syncLawn, lockGarden: h.lockGarden }));
vi.mock("@/db", async () => {
  const schema = await import("@/db/schema");
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => (table === schema.gardens && h.garden ? [h.garden] : []),
          orderBy: () => ({ for: async () => (table === schema.beds ? h.beds : []) }),
        }),
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        h.pending.push({ op: "insert", table, values });
        h.calls.push("insert");
        const n = Array.isArray(values) ? values.length : 1;
        return {
          returning: async () => Array.from({ length: n }, (_, i) => ({ id: `o${i + 1}` })),
        };
      },
    }),
    execute: async (query: unknown) => {
      const q = new PgDialect().sqlToQuery(query as never);
      h.pending.push({ op: "update", table: schema.beds, values: q });
      h.calls.push("update");
      const n = q.params.length > 1 ? (q.params.length - 1) / 4 : 0;
      return { rowCount: h.rowCount ?? n };
    },
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: async () => {
          h.pending.push({ op: "update", table, values });
          h.calls.push("update");
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        h.pending.push({ op: "delete", table });
      },
    }),
  };
  return {
    db: {
      transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
        h.txOpened++;
        h.pending = [];
        const out = await fn(tx); // a throw leaves `committed` untouched = rollback
        h.committed.push(...h.pending);
        return out;
      },
    },
  };
});

import { dismissV1Banner, linkV1Plan } from "@/actions/migrate";
import * as schema from "@/db/schema";
import { ForbiddenError, GardenNotFoundError } from "@/lib/guards";
import { can } from "@/lib/permissions";
import { v1BannerCookieName } from "@/lib/v1-migration";

const ring = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
  [25.28, 54.6802],
];
const boundary = { type: "Polygon", coordinates: [ring] };
const input = { cellM: 1, rotationDeg: -8, offset: { x: 0, y: 0 }, boundary };
const bed = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Bed ${id}`,
  gridX: 0,
  gridY: 0,
  gridW: 2,
  gridH: 1,
  ...over,
});
const writesTo = (table: unknown, op?: Write["op"]) =>
  h.committed.filter((w) => w.table === table && (!op || w.op === op));

beforeEach(() => {
  h.garden = {
    boundary: null,
    originLat: null,
    originLng: null,
    gridCols: 12,
    gridRows: 12,
  };
  h.beds = [bed("b1"), bed("b2", { gridY: 3 }), bed("b3", { gridX: 4, gridY: 5, gridW: 1 })];
  h.pending = [];
  h.committed = [];
  h.txOpened = 0;
  h.calls.length = 0;
  h.rowCount = null;
  h.cookieSet.mockClear();
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "owner" });
  h.lockGarden.mockReset().mockImplementation(async () => {
    h.calls.push("lock");
  });
  h.syncLawn.mockReset().mockImplementation(async () => {
    h.calls.push("syncLawn");
    return { areaM2: 1, applied: true };
  });
});

describe("linkV1Plan access", () => {
  it("requires manageGarden before anything else", async () => {
    await linkV1Plan("g1", input);
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(can("owner", "manageGarden")).toBe(true);
    // The matrix the guard enforces: editors and viewers are refused.
    expect(can("editor", "manageGarden")).toBe(false);
    expect(can("viewer", "manageGarden")).toBe(false);
  });
  it("a non-member gets notFound and nothing is touched", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.txOpened).toBe(0);
  });
  it.each(["editor", "viewer"])("a %s gets forbidden and nothing is written", async () => {
    h.requireGardenAccess.mockRejectedValue(new ForbiddenError());
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "forbidden" });
    expect(h.txOpened).toBe(0);
    expect(h.committed).toEqual([]);
  });
});

describe("linkV1Plan validation", () => {
  it.each([
    ["cell 0", { cellM: 0 }],
    ["cell NaN", { cellM: Number.NaN }],
    ["cell 50", { cellM: 50 }],
    ["rotation 999", { rotationDeg: 999 }],
    ["offset far away", { offset: { x: 1e9, y: 0 } }],
    ["offset missing", { offset: undefined }],
  ])("%s -> linkInvalid, no transaction", async (_n, patch) => {
    expect(await linkV1Plan("g1", { ...input, ...patch })).toMatchObject({
      ok: false,
      error: "linkInvalid",
    });
    expect(h.txOpened).toBe(0);
  });
  it("junk or missing boundary -> boundaryInvalid", async () => {
    expect(await linkV1Plan("g1", { ...input, boundary: "x" })).toMatchObject({
      error: "boundaryInvalid",
    });
    expect(await linkV1Plan("g1", { ...input, boundary: undefined })).toMatchObject({
      error: "boundaryInvalid",
    });
    expect(h.txOpened).toBe(0);
  });
  it("maps boundary geometry errors and writes nothing", async () => {
    const bow = { type: "Polygon", coordinates: [[ring[0], ring[2], ring[1], ring[3]]] };
    expect(await linkV1Plan("g1", { ...input, boundary: bow })).toMatchObject({
      error: "boundaryInvalid",
    });
    const tiny = { type: "Polygon", coordinates: [ring.slice(0, 2)] };
    expect(await linkV1Plan("g1", { ...input, boundary: tiny })).toMatchObject({
      error: "boundaryTooSmall",
    });
    expect(h.committed).toEqual([]);
    expect(h.syncLawn).not.toHaveBeenCalled();
  });
  it("a bed whose size cannot be stored fails the whole link before any write", async () => {
    h.beds = [bed("b1"), bed("b2", { gridW: 5_000_000 })];
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "linkInvalid" });
    expect(h.committed).toEqual([]);
    expect(h.pending).toEqual([]);
  });
  it("an unknown garden is notFound", async () => {
    h.garden = null;
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "notFound" });
  });
  it("an already linked garden is refused and left alone", async () => {
    h.garden = { ...h.garden, boundary: boundary };
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "alreadyLinked" });
    expect(h.committed).toEqual([]);
    expect(h.syncLawn).not.toHaveBeenCalled();
  });
});

describe("linkV1Plan conversion", () => {
  it("turns every bed into a bed object and links the beds row", async () => {
    expect(await linkV1Plan("g1", input)).toEqual({ ok: true, data: { linked: 3 } });

    const [objectInsert] = writesTo(schema.gardenObjects, "insert");
    const rows = objectInsert.values as Record<string, unknown>[];
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.kind)).toEqual(["bed", "bed", "bed"]);
    expect(rows.map((r) => r.name)).toEqual(["Bed b1", "Bed b2", "Bed b3"]);
    expect(rows[0]).toMatchObject({ gardenId: "g1", createdBy: "u1" });
    for (const r of rows) {
      expect(r.geometry).toMatchObject({ type: "rect", rot: -8 });
    }
    // 2x1 bed at the grid's top-left, 12x12 at 1 m: centre (-5, 5.5), then rotated -8 deg.
    const g = rows[0].geometry as { x: number; y: number; w: number; h: number };
    expect(g.w).toBe(2);
    expect(g.h).toBe(1);
    const a = (-8 * Math.PI) / 180;
    expect(g.x).toBeCloseTo(-5 * Math.cos(a) - 5.5 * Math.sin(a), 2);
    expect(g.y).toBeCloseTo(-5 * Math.sin(a) + 5.5 * Math.cos(a), 2);

    // ONE set-based UPDATE for all beds (no per-bed round trips).
    const links = writesTo(schema.beds, "update");
    expect(links).toHaveLength(1);
    const q = links[0].values as { sql: string; params: unknown[] };
    expect(q.sql).toMatch(/^UPDATE "bed" SET/);
    expect(q.sql).toContain('"bed"."garden_id" =');
    expect(q.params).toEqual(["b1", "o1", 2, 1, "b2", "o2", 2, 1, "b3", "o3", 1, 1, "g1"]);
  });
  it("gives a degenerate 0x0 bed a 1x1 grid size so deleteObject later unlinks it", async () => {
    h.beds = [bed("z", { gridW: 0, gridH: 0 })];
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: true });
    const q = writesTo(schema.beds, "update")[0].values as { params: unknown[] };
    expect(q.params).toEqual(["z", "o1", 1, 1, "g1"]);
  });
  it("rolls back when the bed update touches fewer rows than expected", async () => {
    h.rowCount = 1;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "generic" });
    expect(h.committed).toEqual([]);
    spy.mockRestore();
  });
  it("sets boundary, server-side area and origin on the garden", async () => {
    await linkV1Plan("g1", { ...input, areaM2: 1, ownerId: "evil" });
    const [update] = writesTo(schema.gardens, "update");
    const set = update.values as Record<string, unknown>;
    expect(set.boundary).toMatchObject({ type: "Polygon" });
    expect(Number(set.areaM2)).toBeLessThan(350);
    expect(set.originLat).toBeCloseTo(54.6801, 6);
    expect(set).not.toHaveProperty("ownerId");
  });
  it("keeps an existing origin instead of moving it", async () => {
    h.garden = { ...h.garden, originLat: 54.6801, originLng: 25.2801 };
    await linkV1Plan("g1", input);
    const [update] = writesTo(schema.gardens, "update");
    expect(update.values).toMatchObject({ originLat: 54.6801, originLng: 25.2801 });
  });
  it("preserves plants, tasks and progress logs: they are never written", async () => {
    await linkV1Plan("g1", input);
    for (const table of [schema.plants, schema.tasks, schema.progressLogs, schema.progressPhotos]) {
      expect(writesTo(table)).toEqual([]);
    }
    // And the only beds change is the link; ids and names are untouched.
    for (const w of writesTo(schema.beds)) {
      expect(w.op).toBe("update");
      expect((w.values as { sql: string }).sql).not.toMatch(/"name"|"notes"/);
    }
    expect(writesTo(schema.beds, "delete")).toEqual([]);
  });
  it("locks the garden first and computes the lawn as the last write", async () => {
    await linkV1Plan("g1", input);
    expect(h.calls[0]).toBe("lock");
    expect(h.syncLawn).toHaveBeenCalledWith(expect.anything(), "g1");
    expect(h.calls.at(-1)).toBe("syncLawn");
    expect(h.calls.lastIndexOf("update")).toBeLessThan(h.calls.indexOf("syncLawn"));
  });
  it("a garden with no beds still gets its boundary and lawn", async () => {
    h.beds = [];
    expect(await linkV1Plan("g1", input)).toEqual({ ok: true, data: { linked: 0 } });
    expect(writesTo(schema.gardenObjects)).toEqual([]);
    expect(writesTo(schema.gardens, "update")).toHaveLength(1);
    expect(h.syncLawn).toHaveBeenCalledTimes(1);
  });
});

describe("linkV1Plan is transactional", () => {
  it("a failing lawn sync commits nothing and reports generic", async () => {
    h.syncLawn.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await linkV1Plan("g1", input)).toMatchObject({ ok: false, error: "generic" });
    expect(h.pending.length).toBeGreaterThan(0); // the writes did happen inside...
    expect(h.committed).toEqual([]); // ...and were rolled back with the transaction
    spy.mockRestore();
  });
});

describe("dismissV1Banner", () => {
  it("stores the user id under a per-garden cookie", async () => {
    expect(await dismissV1Banner("g1")).toEqual({ ok: true, data: undefined });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.cookieSet).toHaveBeenCalledWith(
      v1BannerCookieName("g1"),
      "u1",
      expect.objectContaining({ httpOnly: true, path: "/" }),
    );
  });
  it("refuses non-members and non-owners without setting a cookie", async () => {
    h.requireGardenAccess.mockRejectedValueOnce(new GardenNotFoundError());
    expect(await dismissV1Banner("g1")).toMatchObject({ ok: false, error: "notFound" });
    h.requireGardenAccess.mockRejectedValueOnce(new ForbiddenError());
    expect(await dismissV1Banner("g1")).toMatchObject({ ok: false, error: "forbidden" });
    expect(h.cookieSet).not.toHaveBeenCalled();
  });
});
