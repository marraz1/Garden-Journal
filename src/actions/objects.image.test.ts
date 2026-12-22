import { beforeEach, describe, expect, it, vi } from "vitest";

// IMG-07 AC6 (server side): an image garden refuses objects outside its frame;
// map and V1 gardens are never checked.
const h = vi.hoisted(() => ({
  /** What the garden row lock returns (the background columns ride along). */
  lock: { id: "g1" } as Record<string, unknown>,
  row: null as Record<string, unknown> | null,
  selects: 0,
  inserts: 0,
  updates: 0,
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
    requireGardenAccess: vi.fn().mockResolvedValue({ user: { id: "u1" } }),
  };
});
vi.mock("@/db", () => {
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          for: async () => (h.selects++ === 0 ? [h.lock] : h.row ? [h.row] : []),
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
    delete: () => ({ where: async () => undefined }),
  };
  return { db: { transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { createObject, createObjects, updateObject } from "@/actions/objects";

/** 100 m x 75 m frame centred on the origin. */
const IMAGE = {
  id: "g1",
  backgroundWidthPx: 2000,
  backgroundHeightPx: 1500,
  backgroundMPerPx: 0.05,
};
const tree = (x: number, y: number, r = 1) => ({
  kind: "tree",
  geometry: { type: "point", x, y, r },
});
const patch = (x: number, y: number, side: number) => ({
  kind: "patch",
  geometry: {
    type: "polygon",
    points: [
      [x, y],
      [x + side, y],
      [x + side, y + side],
      [x, y + side],
    ],
  },
});

beforeEach(() => {
  Object.assign(h, { lock: IMAGE, row: null, selects: 0, inserts: 0, updates: 0 });
});

describe("createObject on an image garden", () => {
  it("accepts an object inside the frame, including one touching the edge", async () => {
    expect(await createObject("g1", tree(10, 10))).toMatchObject({ ok: true });
    h.selects = 0;
    expect(await createObject("g1", tree(49, 36))).toMatchObject({ ok: true }); // r=1 reaches 50 / 37
    expect(h.inserts).toBe(2);
  });

  it("rejects an object whose extent leaves the frame (thickness included), writing nothing", async () => {
    for (const input of [tree(49.5, 0), tree(0, -37), tree(200, 0), patch(48, 0, 4)]) {
      h.selects = 0;
      expect(await createObject("g1", input)).toMatchObject({
        ok: false,
        error: "objectOutsideImage",
      });
    }
    expect(h.inserts).toBe(0);
  });

  it("rejects a whole quick-mark batch and names the offending item", async () => {
    expect(await createObjects("g1", [tree(1, 1), tree(80, 0)])).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
      fieldErrors: { items: ["1"] },
    });
    expect(h.inserts).toBe(0);
    h.selects = 0;
    expect(await createObjects("g1", [tree(1, 1), tree(2, 2)])).toMatchObject({ ok: true });
  });
});

describe("updateObject on an image garden", () => {
  const stored = {
    id: "t1",
    gardenId: "g1",
    kind: "tree",
    geometry: { type: "point", x: 0, y: 0, r: 1 },
    attributes: {},
    catalogId: null,
    name: null,
  };

  it("rejects moving an object out of the image", async () => {
    h.row = stored;
    expect(
      await updateObject("g1", "t1", { geometry: { type: "point", x: 60, y: 0, r: 1 } }),
    ).toMatchObject({ ok: false, error: "objectOutsideImage" });
    expect(h.updates).toBe(0);
  });

  it("accepts a move that stays inside", async () => {
    h.row = stored;
    expect(
      await updateObject("g1", "t1", { geometry: { type: "point", x: 30, y: -20, r: 1 } }),
    ).toMatchObject({ ok: true });
    expect(h.updates).toBe(1);
  });

  it("rejects a diameter change that grows the object past the edge", async () => {
    h.row = { ...stored, geometry: { type: "point", x: 48, y: 0, r: 1 } };
    expect(await updateObject("g1", "t1", { diameterM: 10 })).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
    });
  });

  it("does not block a rename of an object that already sits outside (frame shrank)", async () => {
    h.row = { ...stored, geometry: { type: "point", x: 90, y: 0, r: 1 } };
    expect(await updateObject("g1", "t1", { name: "Kriaušė" })).toMatchObject({ ok: true });
  });
});

describe("map and V1 gardens are unchanged", () => {
  it.each([
    [
      "map garden (background columns null)",
      { id: "g1", backgroundWidthPx: null, backgroundHeightPx: null, backgroundMPerPx: null },
    ],
    ["V1 garden / bare lock row", { id: "g1" }],
  ])("%s: far-away objects are accepted", async (_name, lock) => {
    h.lock = lock;
    expect(await createObject("g1", tree(5000, 5000))).toMatchObject({ ok: true });
    h.selects = 0;
    h.row = {
      id: "t1",
      gardenId: "g1",
      kind: "tree",
      geometry: { type: "point", x: 0, y: 0, r: 1 },
      attributes: {},
      catalogId: null,
      name: null,
    };
    expect(
      await updateObject("g1", "t1", { geometry: { type: "point", x: 900, y: 0, r: 1 } }),
    ).toMatchObject({ ok: true });
  });
});
