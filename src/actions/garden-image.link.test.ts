import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  gardenRow: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  planned: null as unknown,
  planArgs: null as unknown[] | null,
  written: null as unknown[] | null,
  calls: [] as string[],
  requireGardenAccess: vi.fn(),
  syncLawn: vi.fn(),
  lockGarden: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ set: vi.fn(), get: () => undefined, delete: vi.fn() }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireUser: vi.fn(),
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/lib/lawn-sync", () => ({ syncLawn: h.syncLawn, lockGarden: h.lockGarden }));
vi.mock("@/lib/v1-link-tx", () => ({
  planV1Beds: async (...args: unknown[]) => {
    h.calls.push("plan");
    h.planArgs = args;
    return h.planned;
  },
  writeV1Beds: async (...args: unknown[]) => {
    h.calls.push("write");
    h.written = args;
  },
}));
vi.mock("@/db", () => {
  const tx = {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => (h.gardenRow ? [h.gardenRow] : []) }) }),
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        h.calls.push("update");
        h.updated = v;
        return { where: async () => undefined };
      },
    }),
  };
  return { db: { transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { linkV1PlanToImage } from "@/actions/garden-image";
import { GardenNotFoundError } from "@/lib/guards";
import { pixelToLngLat } from "@/lib/image-plan";

const size = { widthPx: 1000, heightPx: 500 };
const mpp = 0.1; // 100 m x 50 m frame
const px = (u: number, v: number) => pixelToLngLat([u, v], size, mpp) as [number, number];
const boundary = {
  type: "Polygon",
  coordinates: [[px(300, 150), px(700, 150), px(700, 350), px(300, 350)]],
};
const background = {
  url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/new.webp",
  pathname: "backgrounds/u1/new.webp",
  ...size,
  mPerPx: mpp,
};
const input = { cellM: 2, rotationDeg: 10, offset: { x: 0, y: 0 }, boundary, background };
const bed = (x: number, y: number) => ({
  bed: { id: "b", name: "Bed", gridW: 2, gridH: 1 },
  geometry: { type: "rect", x, y, w: 4, h: 2, rot: 10 },
  attributes: {},
});

beforeEach(() => {
  h.gardenRow = { boundary: null, backgroundUrl: null, gridCols: 10, gridRows: 8 };
  h.updated = h.written = h.planArgs = null;
  h.planned = { ok: true, data: [bed(0, 0), bed(5, 5)] };
  h.calls.length = 0;
  h.syncLawn.mockReset().mockResolvedValue({ areaM2: 1, applied: true });
  h.lockGarden.mockReset();
  h.revalidate.mockReset();
  delete process.env.BLOB_READ_WRITE_TOKEN;
  h.requireGardenAccess.mockResolvedValue({ user: { id: "u1" }, role: "owner" });
});

describe("linkV1PlanToImage", () => {
  it("AC1/AC2: links a V1 garden to a picture in one transaction, origin 0/0, no Google", async () => {
    const r = await linkV1PlanToImage("g1", input);
    expect(r).toEqual({ ok: true, data: { linked: 2 } });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.calls).toEqual(["plan", "update", "write"]);
    expect(h.updated).toMatchObject({
      originLat: 0,
      originLng: 0,
      backgroundUrl: background.url,
      backgroundPathname: background.pathname,
      backgroundWidthPx: 1000,
      backgroundHeightPx: 500,
      backgroundMPerPx: mpp,
    });
    expect((h.updated as { boundary: { type: string } }).boundary.type).toBe("Polygon");
    expect(h.syncLawn).toHaveBeenCalledTimes(1);
    expect(h.lockGarden).toHaveBeenCalledTimes(1);
    expect(h.revalidate).toHaveBeenCalled();
  });

  it("AC2: uses the V1 grid, cell size, rotation and offset from the garden row and input", async () => {
    await linkV1PlanToImage("g1", input);
    expect(h.planArgs?.slice(1)).toEqual([
      "g1",
      { cols: 10, rows: 8 },
      { cellM: 2, rotationDeg: 10, offset: { x: 0, y: 0 } },
    ]);
    expect((h.written as unknown[])[2]).toBe("u1");
  });

  it("AC3: refuses an already linked garden and writes nothing", async () => {
    h.gardenRow = { boundary: { type: "Polygon" }, backgroundUrl: null, gridCols: 4, gridRows: 4 };
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({
      ok: false,
      error: "alreadyLinked",
    });
    expect(h.calls).toEqual([]);
    expect(h.syncLawn).not.toHaveBeenCalled();
  });

  it("AC3: refuses a garden that already has a picture", async () => {
    h.gardenRow = { boundary: null, backgroundUrl: "x", gridCols: 4, gridRows: 4 };
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({ error: "alreadyLinked" });
  });

  it("AC4: non-members and non-owners get the guard's error, nothing is read or written", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({ ok: false, error: "notFound" });
    expect(h.calls).toEqual([]);
  });

  it("rejects a placement that leaves a bed outside the picture, writing nothing", async () => {
    h.planned = { ok: true, data: [bed(0, 0), bed(200, 0)] };
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({
      ok: false,
      error: "objectOutsideImage",
    });
    expect(h.calls).toEqual(["plan"]);
    expect(h.syncLawn).not.toHaveBeenCalled();
  });

  // D2 of #136 (owner decision): a V1 block may lie inside, straddle or sit
  // beyond the plot outline; only the picture frame bounds it.
  it("D2: accepts beds wholly inside, straddling and beyond the outline (40 x 20 m) while in the picture", async () => {
    h.planned = { ok: true, data: [bed(0, 0), bed(19, 9), bed(45, 20)] };
    const r = await linkV1PlanToImage("g1", input);
    expect(r).toEqual({ ok: true, data: { linked: 3 } });
    expect(h.calls).toEqual(["plan", "update", "write"]);
  });

  it("passes a bed validation failure through", async () => {
    h.planned = { ok: false, error: "linkInvalid" };
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({ error: "linkInvalid" });
    expect(h.calls).toEqual(["plan"]);
  });

  it("rejects an outline outside the picture before opening the transaction", async () => {
    const wide = { type: "Polygon", coordinates: [[px(300, 150), px(1200, 150), px(700, 350)]] };
    const r = await linkV1PlanToImage("g1", { ...input, boundary: wide });
    expect(r).toMatchObject({ ok: false });
    expect(h.calls).toEqual([]);
  });

  it("rejects a background outside the user's own blob prefix", async () => {
    const other = {
      ...background,
      url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u2/new.webp",
      pathname: "backgrounds/u2/new.webp",
    };
    expect(await linkV1PlanToImage("g1", { ...input, background: other })).toMatchObject({
      error: "backgroundUrlInvalid",
    });
    expect(h.calls).toEqual([]);
  });

  it("rejects a malformed scale and malformed placement", async () => {
    expect(
      await linkV1PlanToImage("g1", { ...input, background: { ...background, mPerPx: 0 } }),
    ).toMatchObject({ error: "backgroundScaleInvalid" });
    expect(await linkV1PlanToImage("g1", { ...input, cellM: 0 })).toMatchObject({
      error: "linkInvalid",
    });
    expect(await linkV1PlanToImage("g1", { ...input, boundary: {} })).toMatchObject({
      error: "boundaryInvalid",
    });
    expect(await linkV1PlanToImage("g1", { ...input, background: 5 })).toMatchObject({
      error: "backgroundUrlInvalid",
    });
  });

  it("reports notFound when the garden row vanished", async () => {
    h.gardenRow = null;
    expect(await linkV1PlanToImage("g1", input)).toMatchObject({ error: "notFound" });
  });
});
