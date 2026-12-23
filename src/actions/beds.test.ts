import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  bed: null as { gardenId: string; objectId: string | null } | null,
  garden: { cols: 12, rows: 12, boundary: null as unknown, backgroundUrl: null as string | null },
  inserts: 0,
  locks: 0,
  order: [] as string[],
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
      transaction: async (fn: (t: unknown) => unknown) => {
        const tx = {
          select: () => ({
            from: () => ({
              where: () => ({
                // lockGarden ends in .for("update"); the garden read ends in .limit(1)
                for: async () => {
                  h.locks++;
                  h.order.push("lock");
                  return [{ id: "g1" }];
                },
                limit: async () => {
                  h.order.push("garden");
                  return [h.garden];
                },
              }),
            }),
          }),
          insert: () => ({
            values: () => ({
              returning: async () => {
                h.inserts++;
                return [{ id: "new" }];
              },
            }),
          }),
        };
        return fn(tx);
      },
      delete: () => ({
        where: async () => {
          h.deletes++;
        },
      }),
    },
  };
});

import { createBed, deleteBed, updateBed, updateBedPosition } from "@/actions/beds";
import { GardenNotFoundError } from "@/lib/guards";

const position = { id: "b1", gridX: 1, gridY: 1, gridW: 2, gridH: 1 };

beforeEach(() => {
  h.bed = { gardenId: "g1", objectId: null };
  h.deletes = h.updates = h.inserts = h.locks = 0;
  h.order = [];
  h.garden = { cols: 12, rows: 12, boundary: null, backgroundUrl: null };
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

describe("createBed on linked gardens (#187)", () => {
  const input = { name: "Bed", gridX: 0, gridY: 0, gridW: 2, gridH: 1 };

  it("creates a bed on a plain V1 garden, locking the garden first", async () => {
    expect(await createBed("g1", input)).toMatchObject({ ok: true, data: { id: "new" } });
    expect(h.inserts).toBe(1);
    expect(h.order).toEqual(["lock", "garden"]);
  });
  it("refuses a garden that has a boundary (map garden)", async () => {
    h.garden.boundary = { type: "Polygon", coordinates: [] };
    expect(await createBed("g1", input)).toMatchObject({ ok: false, error: "alreadyLinked" });
    expect(h.inserts).toBe(0);
  });
  it("refuses a garden that has a background image", async () => {
    h.garden.backgroundUrl = "https://example.test/bg.png";
    expect(await createBed("g1", input)).toMatchObject({ ok: false, error: "alreadyLinked" });
    expect(h.inserts).toBe(0);
  });
  it("still checks access first", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await createBed("g1", input)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.locks).toBe(0);
  });
});

describe("updateBed (rename) leaves V2 detail rows alone (#187)", () => {
  const input = { name: "Renamed" };
  it("renames a plain V1 bed", async () => {
    expect(await updateBed("b1", input)).toEqual({ ok: true, data: undefined });
    expect(h.updates).toBe(1);
  });
  it("refuses a bed that is linked to a map object", async () => {
    h.bed = { gardenId: "g1", objectId: "o1" };
    expect(await updateBed("b1", input)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.updates).toBe(0);
  });
  it("checks access before revealing anything about a linked bed", async () => {
    h.bed = { gardenId: "g1", objectId: "o1" };
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await updateBed("b1", input)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "editContent");
  });
});
