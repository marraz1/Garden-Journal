import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  set: null as Record<string, unknown> | null,
  rows: [{ id: "g1" }] as { id: string }[],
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
vi.mock("@/db", () => ({
  db: {
    update: () => ({
      set: (v: Record<string, unknown>) => {
        h.set = v;
        return { where: () => ({ returning: async () => h.rows }) };
      },
    }),
  },
}));

import { updateGardenSettings, updatePlanRotation } from "@/actions/garden-settings";
import { ForbiddenError, GardenNotFoundError } from "@/lib/guards";

beforeEach(() => {
  h.set = null;
  h.rows = [{ id: "g1" }];
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "owner" });
});

describe("updateGardenSettings", () => {
  it("requires manageGarden and writes only name, address, veil", async () => {
    const r = await updateGardenSettings("g1", {
      name: "A",
      address: "",
      mapVeil: 40,
      gridCols: 30,
    });
    expect(r.ok).toBe(true);
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.set).toEqual({ name: "A", address: null, mapVeil: 40 });
  });
  it("maps a role denial and writes nothing", async () => {
    h.requireGardenAccess.mockRejectedValue(new ForbiddenError());
    expect(await updateGardenSettings("g1", { name: "A", address: "", mapVeil: 5 })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(h.set).toBeNull();
  });
  it("hides gardens from non-members", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await updateGardenSettings("g1", {})).toMatchObject({ error: "notFound" });
  });
  it("maps validation errors to errors.* keys with field errors", async () => {
    expect(await updateGardenSettings("g1", { name: " ", address: "", mapVeil: 5 })).toMatchObject({
      error: "required",
      fieldErrors: { name: expect.any(Array) },
    });
    expect(
      await updateGardenSettings("g1", { name: "x".repeat(81), address: "", mapVeil: 5 }),
    ).toMatchObject({ error: "tooLong" });
    expect(
      await updateGardenSettings("g1", { name: "A", address: "y".repeat(201), mapVeil: 5 }),
    ).toMatchObject({ error: "tooLong" });
    expect(h.set).toBeNull();
  });
  it("reports a vanished garden", async () => {
    h.rows = [];
    expect(await updateGardenSettings("g1", { name: "A", address: "", mapVeil: 5 })).toMatchObject({
      error: "notFound",
    });
  });
});

describe("updatePlanRotation", () => {
  it("requires manageGarden and stores a normalised bearing", async () => {
    expect((await updatePlanRotation("g1", { bearingDeg: -90 })).ok).toBe(true);
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.set).toEqual({ bearingDeg: 270 });
  });
  it("rejects bad input and denied roles", async () => {
    expect(await updatePlanRotation("g1", { bearingDeg: "x" })).toMatchObject({ ok: false });
    h.requireGardenAccess.mockRejectedValue(new ForbiddenError());
    expect(await updatePlanRotation("g1", { bearingDeg: 90 })).toMatchObject({
      error: "forbidden",
    });
    expect(h.set).toBeNull();
  });
});
