import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  insertedGarden: null as Record<string, unknown> | null,
  insertedMember: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  existing: { originLat: null as number | null, originLng: null as number | null },
  cookieSet: vi.fn(),
  requireUser: vi.fn(),
  requireGardenAccess: vi.fn(),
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
vi.mock("@/db", () => {
  const tx = {
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        if ("ownerId" in v) {
          h.insertedGarden = v;
          return { returning: async () => [{ id: "g1" }] };
        }
        h.insertedMember = v;
        return Promise.resolve();
      },
    }),
  };
  return {
    db: {
      transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [h.existing] }) }) }),
      update: () => ({
        set: (v: Record<string, unknown>) => {
          h.updated = v;
          return { where: async () => undefined };
        },
      }),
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
  it("recomputes area and keeps the existing origin", async () => {
    h.existing = { originLat: 54.5, originLng: 25.1 };
    const r = await updateGardenBoundary("g1", { ...boundary, areaM2: 1e9 });
    expect(r.ok).toBe(true);
    expect(h.updated).toMatchObject({ originLat: 54.5, originLng: 25.1 });
    expect(Number(h.updated!.areaM2)).toBeLessThan(350);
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
