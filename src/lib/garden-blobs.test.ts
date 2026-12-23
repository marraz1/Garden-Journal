import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  del: vi.fn(),
  rows: [] as { pathname: string }[],
}));

vi.mock("@vercel/blob", () => ({ del: h.del }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({ innerJoin: () => ({ where: async () => h.rows }) }),
    }),
  },
}));

import {
  collectGardenPhotoPathnames,
  deleteGardenPhotoBlobs,
  ownGardenPathnames,
} from "@/lib/garden-blobs";

beforeEach(() => {
  h.del.mockReset().mockResolvedValue(undefined);
  h.rows = [];
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_TEST_secret";
});
afterEach(() => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  vi.restoreAllMocks();
});

describe("ownGardenPathnames", () => {
  it("keeps only the garden's own prefix and dedupes", () => {
    expect(
      ownGardenPathnames("g1", [
        "gardens/g1/a.jpg",
        "gardens/g1/a.jpg",
        "gardens/g10/b.jpg",
        "gardens/g2/c.jpg",
        "backgrounds/u1/bg.webp",
        "gardens/g1/",
        "gardens/g1/../g2/x.jpg",
      ]),
    ).toEqual(["gardens/g1/a.jpg"]);
  });
});

describe("collectGardenPhotoPathnames", () => {
  it("returns the pathnames of the garden's photos", async () => {
    h.rows = [{ pathname: "gardens/g1/a.jpg" }, { pathname: "gardens/g1/b.jpg" }];
    await expect(collectGardenPhotoPathnames("g1")).resolves.toEqual([
      "gardens/g1/a.jpg",
      "gardens/g1/b.jpg",
    ]);
  });
});

describe("deleteGardenPhotoBlobs", () => {
  it("deletes only blobs under the garden prefix", async () => {
    await deleteGardenPhotoBlobs("g1", ["gardens/g1/a.jpg", "gardens/g2/b.jpg", "backgrounds/x"]);
    expect(h.del).toHaveBeenCalledTimes(1);
    expect(h.del).toHaveBeenCalledWith(["gardens/g1/a.jpg"]);
  });
  it("batches large sets", async () => {
    const many = Array.from({ length: 250 }, (_, i) => `gardens/g1/${i}.jpg`);
    await deleteGardenPhotoBlobs("g1", many);
    expect(h.del).toHaveBeenCalledTimes(3);
  });
  it("is a no-op without photos or without a blob token", async () => {
    await deleteGardenPhotoBlobs("g1", []);
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await deleteGardenPhotoBlobs("g1", ["gardens/g1/a.jpg"]);
    expect(h.del).not.toHaveBeenCalled();
  });
  it("never throws on a blob error and does not log the token or pathnames", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    h.del.mockRejectedValue(new Error("boom vercel_blob_rw_TEST_secret gardens/g1/a.jpg"));
    await expect(deleteGardenPhotoBlobs("g1", ["gardens/g1/a.jpg"])).resolves.toBeUndefined();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|a\.jpg/);
  });
});
