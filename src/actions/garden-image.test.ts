import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  insertedGarden: null as Record<string, unknown> | null,
  insertedMember: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  gardenRow: null as Record<string, unknown> | null,
  objects: [] as { geometry: unknown }[],
  cookieSet: vi.fn(),
  requireUser: vi.fn(),
  requireGardenAccess: vi.fn(),
  calls: [] as string[],
  syncLawn: vi.fn(),
  lockGarden: vi.fn(),
  del: vi.fn(),
  stillUsed: false,
  dbQueue: [] as unknown[][],
  deleted: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ set: h.cookieSet, get: () => undefined, delete: vi.fn() }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: h.del }));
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
  // select(...).from(table).where(...) is awaited directly (objects) or via
  // .limit(1) (garden row / "still referenced" check).
  const select = () => ({
    from: (table: { _?: { name?: string } } & Record<string, unknown>) => {
      const isObjects = "geometry" in table;
      return {
        where: () => {
          const rows = isObjects ? h.objects : h.gardenRow ? [h.gardenRow] : [];
          const p = Promise.resolve(rows) as Promise<unknown[]> & {
            limit: () => Promise<unknown[]>;
          };
          p.limit = async () => (isObjects ? rows : h.gardenRow ? [h.gardenRow] : []);
          return p;
        },
      };
    },
  });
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
    select,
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
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () =>
              h.dbQueue.length ? h.dbQueue.shift()! : h.stillUsed ? [{ id: "other" }] : [],
          }),
        }),
      }),
      delete: () => ({
        where: async () => {
          h.deleted = true;
        },
      }),
      transaction: async (fn: (t: typeof tx) => unknown) => {
        h.calls.push("begin");
        return fn(tx);
      },
    },
  };
});

import {
  createGardenFromImage,
  discardPendingBackground,
  updateGardenBackground,
} from "@/actions/garden-image";
import { deleteGarden } from "@/actions/gardens";
import { GardenNotFoundError, ForbiddenError } from "@/lib/guards";
import { pixelToLngLat } from "@/lib/image-plan";

const size = { widthPx: 1000, heightPx: 500 };
const mpp = 0.1; // 100 m x 50 m frame
const px = (u: number, v: number) => pixelToLngLat([u, v], size, mpp) as [number, number];
const ring = [px(300, 150), px(700, 150), px(700, 350), px(300, 350)];
const boundary = { type: "Polygon", coordinates: [ring] };
const bg = {
  url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/new.webp",
  pathname: "backgrounds/u1/new.webp",
  ...size,
  mPerPx: mpp,
};
const OLD = "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/old.webp";

beforeEach(() => {
  h.insertedGarden = h.insertedMember = h.updated = null;
  h.gardenRow = null;
  h.stillUsed = false;
  h.dbQueue = [];
  h.deleted = false;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  h.objects = [];
  h.calls.length = 0;
  h.syncLawn.mockReset().mockImplementation(async () => {
    h.calls.push("syncLawn");
    return { areaM2: 1, applied: true };
  });
  h.lockGarden.mockReset();
  h.del.mockReset().mockResolvedValue(undefined);
  h.cookieSet.mockClear();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.requireGardenAccess.mockResolvedValue({ user: { id: "u1" }, role: "owner" });
});

describe("createGardenFromImage", () => {
  it("creates garden, membership, boundary, server area, origin 0/0 and background in one transaction", async () => {
    const r = await createGardenFromImage({
      name: " Sodas ",
      boundary,
      background: bg,
      areaM2: 999999,
      ownerId: "evil",
    });
    expect(r).toEqual({ ok: true, data: { id: "g1" } });
    expect(h.insertedGarden).toMatchObject({
      ownerId: "u1",
      name: "Sodas",
      originLat: 0,
      originLng: 0,
      backgroundUrl: bg.url,
      backgroundPathname: bg.pathname,
      backgroundWidthPx: 1000,
      backgroundHeightPx: 500,
      backgroundMPerPx: 0.1,
    });
    // 40 m x 20 m rectangle, computed on the server.
    expect(Number(h.insertedGarden!.areaM2)).toBeCloseTo(800, 0);
    expect(h.insertedMember).toEqual({ gardenId: "g1", userId: "u1", role: "owner" });
    expect(h.calls).toEqual(["begin", "insertGarden", "insertMember", "syncLawn"]);
    expect(h.cookieSet).toHaveBeenCalled();
  });

  it("does not move the origin to the plot centre", async () => {
    await createGardenFromImage({ name: "S", boundary, background: bg });
    expect(h.insertedGarden).toMatchObject({ originLat: 0, originLng: 0 });
  });

  it("fails with errors.* keys and writes nothing", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ background: { ...bg, mPerPx: 0 } }, "backgroundScaleInvalid"],
      [{ background: { ...bg, mPerPx: 5.1 } }, "backgroundScaleInvalid"], // 5100 m frame > 5000 m cap
      [{ background: { ...bg, widthPx: 10 } }, "backgroundScaleInvalid"],
      [
        { background: { ...bg, url: "https://evil.example.com/backgrounds/u1/new.webp" } },
        "backgroundUrlInvalid",
      ],
      [
        {
          background: {
            ...bg,
            url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u2/new.webp",
            pathname: "backgrounds/u2/new.webp",
          },
        },
        "backgroundUrlInvalid",
      ],
      [{ background: { ...bg, pathname: "backgrounds/u1/x.webp" } }, "backgroundUrlInvalid"],
      [{ background: "junk" }, "backgroundUrlInvalid"],
      [
        {
          boundary: { type: "Polygon", coordinates: [[px(300, 150), px(1100, 150), px(700, 350)]] },
        },
        "ringOutsideImage",
      ],
      [
        {
          boundary: {
            type: "Polygon",
            coordinates: [[px(0, 0), px(1000, 500), px(0, 500), px(1000, 0)]],
          },
        },
        "boundaryInvalid",
      ],
      [{ name: "  " }, "required"],
    ];
    for (const [patch, error] of cases) {
      h.calls.length = 0;
      const r = await createGardenFromImage({ name: "S", boundary, background: bg, ...patch });
      expect(r, JSON.stringify(patch)).toMatchObject({ ok: false, error });
      expect(h.calls).toEqual([]);
    }
  });

  it("requires a signed-in user", async () => {
    const { AuthError } = await import("@/lib/guards");
    h.requireUser.mockRejectedValue(new AuthError());
    expect(await createGardenFromImage({ name: "S", boundary, background: bg })).toMatchObject({
      ok: false,
      error: "signInRequired",
    });
  });
});

describe("updateGardenBackground", () => {
  beforeEach(() => {
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: OLD };
  });

  it("scale-only validates the stored file against the garden owner, not the saving user", async () => {
    // A manager other than the uploader keeps the owner's file: allowed.
    h.requireGardenAccess.mockResolvedValue({ user: { id: "u2" }, role: "owner" });
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: bg.url };
    expect((await updateGardenBackground("g1", { background: { ...bg, mPerPx: 0.2 } })).ok).toBe(
      true,
    );
    expect(h.del).not.toHaveBeenCalled();
  });

  it("a new upload must still sit under the saving user's own prefix", async () => {
    h.requireGardenAccess.mockResolvedValue({ user: { id: "u2" }, role: "owner" });
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: OLD };
    // Under the garden owner's path, but not the saver's: refused.
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
    // Under the saver's own path: accepted.
    const mine = {
      ...bg,
      url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u2/new.webp",
      pathname: "backgrounds/u2/new.webp",
    };
    expect((await updateGardenBackground("g1", { background: mine })).ok).toBe(true);
  });

  it("does not let a scale-only save pass a stored URL that is not under the owner's path", async () => {
    h.gardenRow = { ownerId: "u9", boundary, backgroundUrl: bg.url };
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
  });

  it("replaces the picture of a garden whose stored outline is unreadable", async () => {
    h.gardenRow = { ownerId: "u1", boundary: null, backgroundUrl: OLD };
    expect((await updateGardenBackground("g1", { background: bg })).ok).toBe(true);
    expect(h.updated).toMatchObject({ backgroundUrl: bg.url });
  });

  it("replaces the image, keeps origin 0/0, syncs the lawn and deletes the old blob after commit", async () => {
    const r = await updateGardenBackground("g1", { background: bg });
    expect(r).toEqual({ ok: true, data: undefined });
    expect(h.updated).toMatchObject({ originLat: 0, originLng: 0, backgroundUrl: bg.url });
    expect(h.calls).toEqual(["begin", "update", "syncLawn"]);
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.del).toHaveBeenCalledWith(OLD);
  });

  it("does not delete the file on a scale-only change", async () => {
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: bg.url };
    expect((await updateGardenBackground("g1", { background: { ...bg, mPerPx: 0.2 } })).ok).toBe(
      true,
    );
    expect(h.del).not.toHaveBeenCalled();
  });

  it("keeps the old blob when another garden still references it", async () => {
    h.stillUsed = true;
    expect((await updateGardenBackground("g1", { background: bg })).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  });

  it("never fails the action when the blob delete fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    h.del.mockRejectedValue(new Error("boom"));
    expect((await updateGardenBackground("g1", { background: bg })).ok).toBe(true);
    expect(h.del).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("refuses a garden that is not an image garden", async () => {
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: null };
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "notImageGarden",
    });
    expect(h.updated).toBeNull();
  });

  it("rejects a scale that leaves the boundary or an object outside the frame", async () => {
    // boundary reaches 20 m from the centre; a 30 m x 15 m frame (0.03 m/px) cuts it.
    expect(
      await updateGardenBackground("g1", { background: { ...bg, mPerPx: 0.03 } }),
    ).toMatchObject({
      ok: false,
      error: "backgroundTooSmall",
    });
    h.objects = [{ geometry: { type: "point", x: 45, y: 0 } }];
    expect(
      await updateGardenBackground("g1", { background: { ...bg, mPerPx: 0.07 } }),
    ).toMatchObject({
      ok: false,
      error: "backgroundTooSmall",
    });
    expect(h.updated).toBeNull();
    expect(h.del).not.toHaveBeenCalled();
  });

  it("rejects a foreign URL and another user's path", async () => {
    for (const background of [
      { ...bg, url: "https://evil.example.com/backgrounds/u1/new.webp" },
      {
        ...bg,
        url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u2/new.webp",
        pathname: "backgrounds/u2/new.webp",
      },
    ]) {
      expect(await updateGardenBackground("g1", { background })).toMatchObject({
        ok: false,
        error: "backgroundUrlInvalid",
      });
    }
  });

  it("lets the guards decide for non-owners and non-members", async () => {
    h.requireGardenAccess.mockRejectedValueOnce(new ForbiddenError());
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    h.requireGardenAccess.mockRejectedValueOnce(new GardenNotFoundError());
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.updated).toBeNull();
  });
});

describe("store-host check is wired into the actions (M22)", () => {
  it("rejects a URL on another store when the token names this one", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_zzz999_secret";
    expect(await createGardenFromImage({ name: "S", boundary, background: bg })).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
    h.gardenRow = { ownerId: "u1", boundary, backgroundUrl: OLD };
    expect(await updateGardenBackground("g1", { background: bg })).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
    expect(h.insertedGarden).toBeNull();
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_ABC123_secret";
    expect((await createGardenFromImage({ name: "S", boundary, background: bg })).ok).toBe(true);
  });
});

describe("deleteGarden cleans up the background blob (M26)", () => {
  it("deletes the row, then the blob of an image garden", async () => {
    h.dbQueue = [[{ backgroundUrl: OLD, backgroundPathname: "backgrounds/u1/old.webp" }]];
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.deleted).toBe(true);
    expect(h.del).toHaveBeenCalledWith(OLD);
  });
  it("calls no Blob API for a map garden and never fails on a blob error", async () => {
    h.dbQueue = [[{ backgroundUrl: null, backgroundPathname: null }]];
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    h.del.mockRejectedValue(new Error("boom"));
    h.dbQueue = [[{ backgroundUrl: OLD, backgroundPathname: "backgrounds/u1/old.webp" }]];
    expect((await deleteGarden("g1")).ok).toBe(true);
    warn.mockRestore();
  });
});

describe("discardPendingBackground", () => {
  const own = {
    url: "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/pending.webp",
    pathname: "backgrounds/u1/pending.webp",
  };
  it("deletes the caller's own unreferenced pending file", async () => {
    h.stillUsed = false;
    const res = await discardPendingBackground(own);
    expect(res.ok).toBe(true);
    expect(h.del).toHaveBeenCalledWith(own.url);
  });
  it("keeps a file a garden already references", async () => {
    h.stillUsed = true;
    expect((await discardPendingBackground(own)).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  });
  it("ignores another user's file and junk without revealing anything", async () => {
    h.stillUsed = false;
    const foreign = {
      url: own.url.replace("/u1/", "/u2/"),
      pathname: "backgrounds/u2/pending.webp",
    };
    expect((await discardPendingBackground(foreign)).ok).toBe(true);
    expect((await discardPendingBackground({ nope: 1 })).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  });
  it("requires a session", async () => {
    const { AuthError } = await import("@/lib/guards");
    h.requireUser.mockRejectedValue(new AuthError());
    expect(await discardPendingBackground(own)).toMatchObject({ ok: false });
    expect(h.del).not.toHaveBeenCalled();
  });
});
