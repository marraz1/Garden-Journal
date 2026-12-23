import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  selects: 0,
  inserts: 0,
  updates: 0,
  deletes: 0,
  lastSet: null as Record<string, unknown> | null,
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
      return {
        set: (values: Record<string, unknown>) => ({
          where: async () => {
            h.lastSet = values;
            // The row lock makes the next edit see this commit; mimic that.
            if (h.row && "attributes" in values) Object.assign(h.row, values);
          },
        }),
      };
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
  Object.assign(h, { row: null, selects: 0, inserts: 0, updates: 0, deletes: 0, lastSet: null });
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

describe("updateObject validates the shape only when it changes (#187)", () => {
  // Crosses itself (edges 2 and 4 intersect) but has a healthy area: it predates the rule.
  const bowtie = {
    type: "polygon",
    points: [
      [0, 0],
      [6, 0],
      [1, 4],
      [5, 4],
    ],
  };
  const stored = {
    id: "p1",
    gardenId: "g1",
    kind: "patch",
    geometry: bowtie,
    attributes: {},
    catalogId: null,
    name: null,
  };

  it("positive control: the stored shape really is rejected as a new shape", async () => {
    expect((await createObject("g1", { kind: "patch", geometry: bowtie })).ok).toBe(false);
  });
  it("renames an object whose stored polygon self-intersects", async () => {
    h.row = { ...stored };
    expect(await updateObject("g1", "p1", { name: "Renamed" })).toMatchObject({ ok: true });
    expect(h.lastSet).toMatchObject({ name: "Renamed", geometry: bowtie });
  });
  it("still rejects a patch that sends a bad shape", async () => {
    h.row = { ...stored, geometry: polygon };
    expect(await updateObject("g1", "p1", { geometry: bowtie })).toMatchObject({
      ok: false,
      error: "objectInvalid",
    });
    expect(h.updates).toBe(0);
  });
  it("re-sending the same bad shape counts as a change and is rejected", async () => {
    h.row = { ...stored };
    expect(await updateObject("g1", "p1", { geometry: bowtie })).toMatchObject({ ok: false });
    expect(h.updates).toBe(0);
  });
  it("a kind change re-validates the stored shape", async () => {
    h.row = { ...stored };
    expect(await updateObject("g1", "p1", { kind: "building" })).toMatchObject({ ok: false });
    expect(h.updates).toBe(0);
  });
  it("still validates attributes when the shape is untouched", async () => {
    h.row = {
      ...stored,
      kind: "tree",
      geometry: { type: "point", x: 1, y: 1 },
    };
    expect(await updateObject("g1", "p1", { attributes: { plantedYear: 1500 } })).toMatchObject({
      ok: false,
      error: "objectInvalid",
    });
  });
});

describe("updateObject merges attributes (#187)", () => {
  const tree = () => ({
    id: "t1",
    gardenId: "g1",
    kind: "tree",
    geometry: { type: "point", x: 1, y: 2, r: 2 },
    attributes: { variety: "Antonovka", plantedYear: 2001 },
    catalogId: null,
    name: null,
  });
  const run = async (patch: unknown) => {
    h.selects = 0;
    return updateObject("g1", "t1", patch);
  };

  it("a partial patch keeps the other keys", async () => {
    h.row = tree();
    expect(await run({ attributes: { plantedYear: 2015 } })).toMatchObject({ ok: true });
    expect(h.lastSet?.attributes).toEqual({ variety: "Antonovka", plantedYear: 2015 });
  });
  it("two concurrent edits of different keys both survive (row lock serialises them)", async () => {
    h.row = tree();
    await run({ attributes: { variety: "Melba" } }); // editor A
    await run({ attributes: { plantedYear: 2020 } }); // editor B, form loaded before A saved
    expect(h.row.attributes).toEqual({ variety: "Melba", plantedYear: 2020 });
  });
  it("null removes one key and leaves the other", async () => {
    h.row = tree();
    await run({ attributes: { variety: null } });
    expect(h.row.attributes).toEqual({ plantedYear: 2001 });
  });
  it("an empty attributes patch changes nothing", async () => {
    h.row = tree();
    await run({ attributes: {} });
    expect(h.row.attributes).toEqual({ variety: "Antonovka", plantedYear: 2001 });
  });
  it("switching to a kind without planting data drops them instead of failing", async () => {
    h.row = tree();
    expect(await run({ kind: "other" })).toMatchObject({ ok: true });
    expect(h.row.attributes).toEqual({});
  });
  it("rejects unknown attribute keys and wrong types", async () => {
    h.row = tree();
    expect(await run({ attributes: { colour: "red" } })).toMatchObject({ ok: false });
    expect(await run({ attributes: { plantedYear: "2015" } })).toMatchObject({ ok: false });
    expect(h.updates).toBe(0);
  });
});

describe("names made only of invisible characters (#187)", () => {
  const invisible = [
    "\u200b",
    "\u202e",
    "\u200e\u200f",
    "\u2066\u2069",
    "\ufeff\u200b",
    " \u200b\u202a ",
  ];
  it("createObject rejects them", async () => {
    for (const name of invisible) {
      const r = await createObject("g1", {
        kind: "tree",
        geometry: { type: "point", x: 1, y: 1 },
        name,
      });
      expect(r).toMatchObject({ ok: false, error: "objectInvalid" });
    }
    expect(h.inserts).toBe(0);
  });
  it("updateObject rejects them but still allows clearing with an empty name", async () => {
    h.row = { ...lawnRow, id: "p1", kind: "patch", geometry: polygon, name: "Old" };
    for (const name of invisible) {
      h.selects = 0;
      expect(await updateObject("g1", "p1", { name })).toMatchObject({ ok: false });
    }
    expect(h.updates).toBe(0);
    h.selects = 0;
    expect(await updateObject("g1", "p1", { name: "" })).toMatchObject({ ok: true });
    expect(h.lastSet?.name).toBeNull();
  });
  it("a lone BOM is whitespace to String.trim, so it counts as blank (no name), like a space", async () => {
    const r = await createObject("g1", {
      kind: "tree",
      geometry: { type: "point", x: 1, y: 1 },
      name: "\ufeff",
    });
    expect(r).toMatchObject({ ok: true });
  });
  it("keeps legitimate Lithuanian names", async () => {
    for (const name of ["Šilas", "Ąžuolas prie tvoros", "Žolė", "Obelis 'Baltasis Pilnas'"]) {
      const r = await createObject("g1", {
        kind: "tree",
        geometry: { type: "point", x: 1, y: 1 },
        name,
      });
      expect(r).toMatchObject({ ok: true });
    }
  });
});
