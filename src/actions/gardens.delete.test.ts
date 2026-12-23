import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  calls: [] as string[],
  del: vi.fn(),
  photoRows: [] as { pathname: string }[],
  photoQueryFails: false,
  requireGardenAccess: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({ del: h.del }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, delete: vi.fn(), set: vi.fn() }),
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
    requireUser: vi.fn(),
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/lib/lawn-sync", () => ({ syncLawn: vi.fn(), lockGarden: vi.fn() }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        // Garden row lookup (background columns).
        where: () => ({ limit: async () => [{ backgroundUrl: null, backgroundPathname: null }] }),
        // Photo pathname lookup (join).
        innerJoin: () => ({
          where: async () => {
            if (h.photoQueryFails) throw new Error("db down");
            h.calls.push("collect");
            return h.photoRows;
          },
        }),
      }),
    }),
    delete: () => ({
      where: async () => {
        h.calls.push("dbDelete");
      },
    }),
  },
}));

import { deleteGarden } from "@/actions/gardens";

beforeEach(() => {
  h.calls.length = 0;
  h.photoQueryFails = false;
  h.photoRows = [{ pathname: "gardens/g1/a.jpg" }, { pathname: "gardens/g1/b.jpg" }];
  h.del.mockReset().mockImplementation(async () => {
    h.calls.push("blobDel");
  });
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "owner" });
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_TEST_secret";
});

describe("deleteGarden photo blobs (#213)", () => {
  it("collects pathnames before the cascade and deletes blobs after the DB delete", async () => {
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.calls).toEqual(["collect", "dbDelete", "blobDel"]);
    expect(h.del).toHaveBeenCalledWith(["gardens/g1/a.jpg", "gardens/g1/b.jpg"]);
  });
  it("still succeeds when the blob delete fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    h.del.mockRejectedValue(new Error("blob down"));
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.calls).toContain("dbDelete");
  });
  it("still deletes the garden when collecting pathnames fails", async () => {
    h.photoQueryFails = true;
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.calls).toEqual(["dbDelete"]);
    expect(h.del).not.toHaveBeenCalled();
  });
  it("never touches blobs of another garden", async () => {
    h.photoRows = [{ pathname: "gardens/g2/x.jpg" }];
    expect((await deleteGarden("g1")).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  });
  it("denies without manageGarden and touches nothing", async () => {
    h.requireGardenAccess.mockRejectedValue(new Error("nope"));
    await deleteGarden("g1").catch(() => undefined);
    expect(h.calls).toEqual([]);
    expect(h.del).not.toHaveBeenCalled();
  });
});
