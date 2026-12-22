import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  insertedGarden: null as Record<string, unknown> | null,
  insertedMember: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  existingRows: () => [] as unknown[],
  existing: { originLat: null, originLng: null } as Record<string, unknown>,
  cookieSet: vi.fn(),
  requireUser: vi.fn(),
  requireGardenAccess: vi.fn(),
  calls: [] as string[],
  syncLawn: vi.fn(),
  lockGarden: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ set: h.cookieSet, get: () => undefined, delete: vi.fn() }),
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
    requireUser: h.requireUser,
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/lib/lawn-sync", () => ({ syncLawn: h.syncLawn, lockGarden: h.lockGarden }));
vi.mock("@/db", () => {
  const tx = {
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        if ("ownerId" in v) {
          h.calls.push("insertGarden");
          h.insertedGarden = v;
          return { returning: async () => [{ id: "g1" }] };
        }
        h.calls.push("insertMember");
        h.insertedMember = v;
        return Promise.resolve();
      },
    }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => h.existingRows() }) }) }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        h.calls.push("update");
        h.updated = v;
        return { where: async () => undefined };
      },
    }),
  };
  return {
    db: {
      transaction: async (fn: (t: typeof tx) => unknown) => {
        h.calls.push("begin");
        return fn(tx);
      },
    },
  };
});

import { createGardenFromMap, updateGardenBoundary } from "@/actions/gardens";
import { GardenNotFoundError } from "@/lib/guards";

const ring = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
  [25.28, 54.6802],
];
const boundary = { type: "Polygon", coordinates: [ring] };

beforeEach(() => {
  h.insertedGarden = h.insertedMember = h.updated = null;
  h.existing = { originLat: null, originLng: null };
  h.existingRows = () => [h.existing];
  h.calls.length = 0;
  h.syncLawn.mockReset().mockImplementation(async () => {
    h.calls.push("syncLawn");
    return { areaM2: 1, applied: true };
  });
  h.lockGarden.mockReset().mockImplementation(async () => {
    h.calls.push("lock");
  });
  h.cookieSet.mockClear();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.requireGardenAccess.mockResolvedValue({ user: { id: "u1" }, role: "owner" });
});

describe("createGardenFromMap", () => {
  it("creates garden + owner membership, server-side area, origin, active cookie", async () => {
    const r = await createGardenFromMap({
      name: " Sodas ",
      address: "Sodų g. 12",
      boundary,
      areaM2: 999999,
      ownerId: "evil",
    });
    expect(r).toEqual({ ok: true, data: { id: "g1" } });
    expect(h.insertedGarden).toMatchObject({ ownerId: "u1", name: "Sodas", address: "Sodų g. 12" });
    expect(Number(h.insertedGarden!.areaM2)).toBeLessThan(350);
    expect(h.insertedGarden!.originLat).toBeCloseTo(54.6801, 6);
    expect(h.insertedMember).toEqual({ gardenId: "g1", userId: "u1", role: "owner" });
    expect(h.cookieSet).toHaveBeenCalledWith("gj_active_garden", "g1", expect.any(Object));
  });
  it("syncs the lawn as the LAST write of the same transaction", async () => {
    await createGardenFromMap({ name: "Sodas", boundary });
    expect(h.syncLawn).toHaveBeenCalledTimes(1);
    expect(h.syncLawn).toHaveBeenCalledWith(expect.anything(), "g1");
    expect(h.calls).toEqual(["begin", "insertGarden", "insertMember", "syncLawn"]);
  });
  it("does not set the active cookie and reports generic when the lawn sync fails", async () => {
    h.syncLawn.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await createGardenFromMap({ name: "Sodas", boundary })).toMatchObject({
      ok: false,
      error: "generic",
    });
    expect(h.cookieSet).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("does not open a transaction or sync for invalid input", async () => {
    await createGardenFromMap({ name: "  ", boundary });
    await createGardenFromMap({ name: "a", boundary: "junk" });
    expect(h.calls).toEqual([]);
    expect(h.syncLawn).not.toHaveBeenCalled();
  });
  it("rejects blank name with the existing validation error", async () => {
    const r = await createGardenFromMap({ name: "  ", boundary });
    expect(r).toMatchObject({
      ok: false,
      error: "required",
      fieldErrors: { name: expect.any(Array) },
    });
    expect(h.insertedGarden).toBeNull();
  });
  it("maps boundary errors to error keys", async () => {
    const bow = { type: "Polygon", coordinates: [[ring[0], ring[2], ring[1], ring[3]]] };
    expect(await createGardenFromMap({ name: "a", boundary: bow })).toMatchObject({
      error: "boundaryInvalid",
    });
    const small = { type: "Polygon", coordinates: [ring.slice(0, 2)] };
    expect(await createGardenFromMap({ name: "a", boundary: small })).toMatchObject({
      error: "boundaryTooSmall",
    });
    expect(await createGardenFromMap({ name: "a", boundary: "junk" })).toMatchObject({
      error: "boundaryInvalid",
    });
    expect(h.insertedGarden).toBeNull();
  });
  it("requires a signed-in user", async () => {
    const { AuthError } = await import("@/lib/guards");
    h.requireUser.mockRejectedValue(new AuthError());
    expect(await createGardenFromMap({ name: "a", boundary })).toMatchObject({
      error: "signInRequired",
    });
  });
});

describe("updateGardenBoundary", () => {
  it("requires manageGarden and surfaces non-member denial without touching data", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    const r = await updateGardenBoundary("g1", boundary);
    expect(r).toMatchObject({ ok: false, error: "notFound" });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.updated).toBeNull();
  });
  it("locks the garden first and syncs the lawn last, in one transaction", async () => {
    h.existing = { originLat: 54.6801, originLng: 25.2801 };
    expect((await updateGardenBoundary("g1", boundary)).ok).toBe(true);
    expect(h.calls).toEqual(["begin", "lock", "update", "syncLawn"]);
    expect(h.lockGarden).toHaveBeenCalledWith(expect.anything(), "g1");
    expect(h.syncLawn).toHaveBeenCalledWith(expect.anything(), "g1");
  });
  it("neither writes nor syncs for a missing garden or invalid boundary", async () => {
    h.existingRows = () => [];
    expect(await updateGardenBoundary("g1", boundary)).toMatchObject({ error: "notFound" });
    h.existingRows = () => [h.existing];
    const bow = { type: "Polygon", coordinates: [[ring[0], ring[2], ring[1], ring[3]]] };
    expect(await updateGardenBoundary("g1", bow)).toMatchObject({ error: "boundaryInvalid" });
    expect(h.updated).toBeNull();
    expect(h.syncLawn).not.toHaveBeenCalled();
  });
  it("recomputes area and keeps the existing origin", async () => {
    h.existing = { originLat: 54.6801, originLng: 25.2801 };
    const r = await updateGardenBoundary("g1", { ...boundary, areaM2: 1e9 });
    expect(r.ok).toBe(true);
    expect(h.updated).toMatchObject({ originLat: 54.6801, originLng: 25.2801 });
    expect(Number(h.updated!.areaM2)).toBeLessThan(350);
  });
  it("rejects a boundary far from the stored origin (#111) without writing", async () => {
    h.existing = { originLat: 54.5, originLng: 25.1 };
    expect(await updateGardenBoundary("g1", boundary)).toMatchObject({
      ok: false,
      error: "boundaryTooFar",
    });
    expect(h.updated).toBeNull();
    expect(h.syncLawn).not.toHaveBeenCalled();
  });
  describe("image garden", () => {
    // 1000 x 500 px at 0.1 m/px: a 100 m x 50 m frame centred on 0/0.
    const image = {
      originLat: 7, // stale value must be ignored: image origin is always 0/0
      originLng: 7,
      backgroundUrl: "https://s.public.blob.vercel-storage.com/backgrounds/u1/a.webp",
      backgroundWidthPx: 1000,
      backgroundHeightPx: 500,
      backgroundMPerPx: 0.1,
    };
    // lng/lat degree = 111 km at the equator: 0.0002 deg ~ 22 m.
    const sq = (d: number) => ({
      type: "Polygon",
      coordinates: [
        [
          [-d, -d],
          [d, -d],
          [d, d],
          [-d, d],
        ],
      ],
    });
    it("keeps origin 0/0 and accepts a ring inside the image", async () => {
      h.existing = image;
      expect((await updateGardenBoundary("g1", sq(0.0001))).ok).toBe(true);
      expect(h.updated).toMatchObject({ originLat: 0, originLng: 0 });
      expect(h.syncLawn).toHaveBeenCalled();
    });
    it("rejects a ring outside the image without writing", async () => {
      h.existing = image;
      // 0.0004 deg ~ 44 m > 25 m half-height.
      expect(await updateGardenBoundary("g1", sq(0.0004))).toMatchObject({
        ok: false,
        error: "ringOutsideImage",
      });
      expect(h.updated).toBeNull();
      expect(h.syncLawn).not.toHaveBeenCalled();
    });
  });
  it("rejects an absurdly large boundary", async () => {
    const big = {
      type: "Polygon",
      coordinates: [
        [
          [25.2, 54.6],
          [25.3, 54.6],
          [25.3, 54.7],
          [25.2, 54.7],
        ],
      ],
    };
    expect(await updateGardenBoundary("g1", big)).toMatchObject({ error: "boundaryTooLarge" });
    expect(h.updated).toBeNull();
  });
  it("sets the origin for a V1 garden that has none", async () => {
    await updateGardenBoundary("g1", boundary);
    expect(h.updated!.originLat).toBeCloseTo(54.6801, 6);
  });
  it("maps invalid boundaries", async () => {
    const bow = { type: "Polygon", coordinates: [[ring[0], ring[2], ring[1], ring[3]]] };
    expect(await updateGardenBoundary("g1", bow)).toMatchObject({ error: "boundaryInvalid" });
    expect(
      await updateGardenBoundary("g1", { type: "Polygon", coordinates: [ring.slice(0, 2)] }),
    ).toMatchObject({
      error: "boundaryTooSmall",
    });
    expect(h.updated).toBeNull();
  });
});
