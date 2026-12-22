import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  selects: 0,
  inserts: 0,
  updates: 0,
  deletes: 0,
  requireGardenAccess: vi.fn(),
}));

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
vi.mock("@/db", () => {
  // select #1 of every transaction is the garden lock; later selects return the object row.
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          for: async () => (h.selects++ === 0 ? [{ id: "g1" }] : h.row ? [h.row] : []),
        }),
      }),
    }),
    insert: () => {
      h.inserts++;
      return { values: () => ({ returning: async () => [{ id: "new" }] }) };
    },
    update: () => {
      h.updates++;
      return { set: () => ({ where: async () => undefined }) };
    },
    delete: () => {
      h.deletes++;
      return { where: async () => undefined };
    },
  };
  return { db: { transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { createObject, createObjects, deleteObject, updateObject } from "@/actions/objects";

const polygon = {
  type: "polygon",
  points: [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ],
};
const ring = [
  [0, 0],
  [9, 0],
  [9, 9],
  [0, 0],
];
const multipolygon = { type: "multipolygon", polygons: [{ outer: ring, holes: [] }] };
const lawnRow = {
  id: "l1",
  gardenId: "g1",
  kind: "lawn",
  geometry: multipolygon,
  attributes: {},
  catalogId: null,
  name: null,
};

beforeEach(() => {
  Object.assign(h, { row: null, selects: 0, inserts: 0, updates: 0, deletes: 0 });
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" } });
});

describe("positive controls (the lawn tests below are not failing for a wrong reason)", () => {
  it("a valid patch polygon and a valid lawn row shape are accepted by the validators", async () => {
    const r = await createObject("g1", { kind: "patch", geometry: polygon });
    expect(r).toMatchObject({ ok: true });
    expect(h.inserts).toBe(1);
    const { validateObjectInput } = await import("@/lib/garden-objects");
    expect(validateObjectInput("lawn", multipolygon, {}, "system").success).toBe(true);
  });
  it("updateObject on a normal object succeeds", async () => {
    h.row = { ...lawnRow, id: "p1", kind: "patch", geometry: polygon };
    expect(await updateObject("g1", "p1", { name: "ok" })).toMatchObject({ ok: true });
    expect(h.updates).toBe(1);
  });
});

describe("updateObject diameter and planting year (V2-25)", () => {
  const tree = {
    id: "t1",
    gardenId: "g1",
    kind: "tree",
    geometry: { type: "point", x: 1, y: 2, r: 2 },
    attributes: {},
    catalogId: null,
    name: null,
  };
  it("applies diameter to the locked row's radius", async () => {
    h.row = tree;
    expect(await updateObject("g1", "t1", { diameterM: 6 })).toMatchObject({ ok: true });
    expect(h.updates).toBe(1);
  });
  it("rejects diameter on a non-point object with a field error", async () => {
    h.row = { ...tree, kind: "patch", geometry: polygon };
    expect(await updateObject("g1", "t1", { diameterM: 6 })).toMatchObject({
      ok: false,
      error: "objectInvalid",
      fieldErrors: { diameter: ["invalid"] },
    });
    expect(h.updates).toBe(0);
  });
  it("rejects out of range diameter in the schema", async () => {
    h.row = tree;
    for (const diameterM of [0.01, 51, Number.NaN]) {
      expect(await updateObject("g1", "t1", { diameterM })).toMatchObject({ ok: false });
    }
  });
  it("rejects planting years outside 1900..this year inline", async () => {
    h.row = tree;
    for (const plantedYear of [1899, 2200]) {
      h.selects = 0;
      expect(await updateObject("g1", "t1", { attributes: { plantedYear } })).toMatchObject({
        ok: false,
        error: "objectInvalid",
        fieldErrors: { plantedYear: ["outOfRange"] },
      });
    }
    expect(h.updates).toBe(0);
    h.selects = 0;
    expect(await updateObject("g1", "t1", { attributes: { plantedYear: 2012 } })).toMatchObject({
      ok: true,
    });
  });
  it("tree to building needs an area: rejected, nothing written", async () => {
    h.row = tree;
    expect(await updateObject("g1", "t1", { kind: "building" })).toMatchObject({
      ok: false,
      error: "objectInvalid",
    });
    expect(h.updates).toBe(0);
  });
  it("tree to bed is kind-locked", async () => {
    h.row = tree;
    expect(await updateObject("g1", "t1", { kind: "bed" })).toMatchObject({
      ok: false,
      error: "objectKindLocked",
    });
  });
  it("a viewer is rejected before anything is read", async () => {
    const { ForbiddenError } = await import("@/lib/guards");
    h.requireGardenAccess.mockRejectedValue(new ForbiddenError());
    expect(await updateObject("g1", "t1", { name: "x" })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.selects).toBe(0);
  });
});

describe("the derived lawn is never user-writable", () => {
  it("createObject rejects kind lawn and writes nothing", async () => {
    for (const geometry of [polygon, multipolygon]) {
      const r = await createObject("g1", { kind: "lawn", geometry });
      expect(r).toMatchObject({ ok: false, error: "objectInvalid" });
    }
    expect(h.inserts).toBe(0);
  });

  it("createObjects rejects a batch containing a lawn, reporting its index", async () => {
    const r = await createObjects("g1", [
      { kind: "tree", geometry: { type: "point", x: 1, y: 1 } },
      { kind: "lawn", geometry: multipolygon },
    ]);
    expect(r).toMatchObject({ ok: false, error: "objectInvalid", fieldErrors: { items: ["1"] } });
    expect(h.inserts).toBe(0);
  });

  it("updateObject refuses to edit a lawn row (name, geometry, kind)", async () => {
    h.row = lawnRow;
    for (const patch of [{ name: "mine" }, { geometry: polygon }, { kind: "bed" }]) {
      h.selects = 0;
      const r = await updateObject("g1", "l1", patch);
      expect(r).toMatchObject({ ok: false, error: "objectInvalid" });
    }
    expect(h.updates).toBe(0);
    expect(h.inserts).toBe(0);
    expect(h.deletes).toBe(0);
  });

  it("deleteObject refuses to delete a lawn row", async () => {
    h.row = lawnRow;
    const r = await deleteObject("g1", "l1");
    expect(r).toMatchObject({ ok: false, error: "objectInvalid" });
    expect(h.deletes).toBe(0);
    expect(h.updates).toBe(0);
  });
});

describe("lock order", () => {
  it("takes the garden row lock before reading the object row", async () => {
    h.row = null;
    const r = await deleteObject("g1", "missing");
    expect(r).toMatchObject({ ok: false, error: "notFound" });
    expect(h.selects).toBe(2); // garden lock, then object lookup
  });
});
