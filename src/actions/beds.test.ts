import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  bed: null as { gardenId: string; objectId: string | null } | null,
  garden: { cols: 12, rows: 12 },
  deletes: 0,
  updates: 0,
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
vi.mock("@/db", async () => {
  const schema = await import("@/db/schema");
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            limit: async () => (table === schema.beds ? (h.bed ? [h.bed] : []) : [h.garden]),
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => {
            h.updates++;
          },
        }),
      }),
      delete: () => ({
        where: async () => {
          h.deletes++;
        },
      }),
    },
  };
});

import { deleteBed, updateBedPosition } from "@/actions/beds";
import { GardenNotFoundError } from "@/lib/guards";

const position = { id: "b1", gridX: 1, gridY: 1, gridW: 2, gridH: 1 };

beforeEach(() => {
  h.bed = { gardenId: "g1", objectId: null };
  h.deletes = h.updates = 0;
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "editor" });
});

describe("V1 bed actions leave migrated beds alone", () => {
  it("deleteBed removes a plain V1 bed", async () => {
    expect(await deleteBed("b1")).toEqual({ ok: true, data: undefined });
    expect(h.deletes).toBe(1);
  });
  it("deleteBed refuses a bed that is linked to a map object", async () => {
    h.bed = { gardenId: "g1", objectId: "o1" };
    expect(await deleteBed("b1")).toMatchObject({ ok: false, error: "notFound" });
    expect(h.deletes).toBe(0);
  });
  it("updateBedPosition moves a plain V1 bed", async () => {
    expect(await updateBedPosition(position)).toEqual({ ok: true, data: undefined });
    expect(h.updates).toBe(1);
  });
  it("updateBedPosition refuses a bed that is linked to a map object", async () => {
    h.bed = { gardenId: "g1", objectId: "o1" };
    expect(await updateBedPosition(position)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.updates).toBe(0);
  });
  it("still checks access before revealing anything about a linked bed", async () => {
    h.bed = { gardenId: "g1", objectId: "o1" };
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await deleteBed("b1")).toMatchObject({ ok: false, error: "notFound" });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "editContent");
    expect(h.deletes).toBe(0);
  });
});
