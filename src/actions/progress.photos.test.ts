import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// #264: progress photo URLs reach del() with the store-wide token, so create must
// only register this garden's own files and delete must never touch anything else.
const h = vi.hoisted(() => ({
  del: vi.fn(),
  inserted: [] as unknown[],
  logGardenId: "gA",
  photoRows: [] as { url: string; pathname: string }[],
  selects: 0,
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
    requireGardenAccess: vi.fn(async () => ({ user: { id: "u1" }, role: "editor" })),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async () => true,
}));
vi.mock("@/db", () => ({
  db: {
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        insert: () => ({
          values: (v: unknown) => {
            h.inserted.push(v);
            return { returning: async () => [{ id: "log1" }] };
          },
        }),
      }),
    // First select = the log row, second = its photos.
    select: () => ({
      from: () => ({
        where: () => {
          const first = h.selects++ === 0;
          const rows = first ? [{ gardenId: h.logGardenId }] : h.photoRows;
          return { limit: async () => rows, then: (r: (v: unknown) => unknown) => r(rows) };
        },
      }),
    }),
    delete: () => ({ where: async () => undefined }),
  },
}));

import { createProgressLog, deleteProgressLog } from "@/actions/progress";

const HOST = "https://test.public.blob.vercel-storage.com";
const own = (name = "a.jpg") => ({
  url: `${HOST}/gardens/gA/${name}`,
  pathname: `gardens/gA/${name}`,
});
const create = (photos: unknown[]) => createProgressLog("gA", { note: "n", photos });

beforeEach(() => {
  h.del.mockReset().mockResolvedValue(undefined);
  h.inserted = [];
  h.photoRows = [];
  h.selects = 0;
  h.logGardenId = "gA";
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_TEST_secret";
});
afterEach(() => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
});

describe("createProgressLog photo validation", () => {
  it("accepts this garden's own upload and stores it", async () => {
    expect((await create([own()])).ok).toBe(true);
    expect(h.inserted).toHaveLength(2); // log + photos
  });

  it.each([
    ["another garden's blob", { url: `${HOST}/gardens/gB/x.jpg`, pathname: "gardens/gB/x.jpg" }],
    [
      "another user's background",
      { url: `${HOST}/backgrounds/u2/bg.webp`, pathname: "backgrounds/u2/bg.webp" },
    ],
    [
      "the issue exploit: B's url with a throwaway pathname",
      { url: `${HOST}/gardens/gB/x.jpg`, pathname: "x" },
    ],
    ["own pathname but B's url", { url: `${HOST}/gardens/gB/x.jpg`, pathname: "gardens/gA/x.jpg" }],
    ["B's pathname but own url", { url: `${HOST}/gardens/gA/x.jpg`, pathname: "gardens/gB/x.jpg" }],
    [
      "url path differs from pathname (both under own garden)",
      { url: `${HOST}/gardens/gA/x.jpg`, pathname: "gardens/gA/y.jpg" },
    ],
    [
      "foreign host",
      {
        url: "https://evil.public.blob.vercel-storage.com/gardens/gA/a.jpg",
        pathname: "gardens/gA/a.jpg",
      },
    ],
    [
      "non-blob host",
      { url: "https://example.com/gardens/gA/a.jpg", pathname: "gardens/gA/a.jpg" },
    ],
    [
      "http",
      { url: `${HOST.replace("https", "http")}/gardens/gA/a.jpg`, pathname: "gardens/gA/a.jpg" },
    ],
    ["traversal", { url: `${HOST}/gardens/gA/../gB/x.jpg`, pathname: "gardens/gA/../gB/x.jpg" }],
    [
      "encoded traversal in url",
      { url: `${HOST}/gardens/gA/%2e%2e/gB/x.jpg`, pathname: "gardens/gA/../gB/x.jpg" },
    ],
    [
      "percent in pathname",
      { url: `${HOST}/gardens/gA/a%2Fb.jpg`, pathname: "gardens/gA/a%2Fb.jpg" },
    ],
    ["backslash", { url: `${HOST}/gardens/gA/a.jpg`, pathname: "gardens\\gA\\a.jpg" }],
    ["control character", { url: `${HOST}/gardens/gA/a.jpg`, pathname: "gardens/gA/a\u0000.jpg" }],
    ["empty segment", { url: `${HOST}/gardens/gA//a.jpg`, pathname: "gardens/gA//a.jpg" }],
    ["bare prefix", { url: `${HOST}/gardens/gA/`, pathname: "gardens/gA/" }],
    ["sibling prefix", { url: `${HOST}/gardens/gAx/a.jpg`, pathname: "gardens/gAx/a.jpg" }],
    ["query string", { url: `${HOST}/gardens/gA/a.jpg?x=1`, pathname: "gardens/gA/a.jpg" }],
  ])("rejects %s with photoInvalid and stores nothing", async (_n, photo) => {
    expect(await create([own("ok.jpg"), photo])).toMatchObject({
      ok: false,
      error: "photoInvalid",
    });
    expect(h.inserted).toHaveLength(0);
  });
});

describe("deleteProgressLog blob cleanup", () => {
  it("deletes the garden's own photos", async () => {
    h.photoRows = [own("a.jpg"), own("b.jpg")];
    expect((await deleteProgressLog("log1")).ok).toBe(true);
    expect(h.del).toHaveBeenCalledWith([own("a.jpg").url, own("b.jpg").url]);
  });

  it("the attack: a registered foreign garden or user blob is never deleted", async () => {
    const foreign = [
      { url: `${HOST}/gardens/gB/secret.jpg`, pathname: "x" },
      { url: `${HOST}/gardens/gB/secret.jpg`, pathname: "gardens/gA/secret.jpg" },
      { url: `${HOST}/backgrounds/u2/bg.webp`, pathname: "backgrounds/u2/bg.webp" },
      { url: `${HOST}/gardens/gB/secret.jpg`, pathname: "gardens/gB/secret.jpg" },
      {
        url: "https://evil.public.blob.vercel-storage.com/gardens/gA/a.jpg",
        pathname: "gardens/gA/a.jpg",
      },
      { url: "not a url", pathname: "gardens/gA/a.jpg" },
    ];
    h.photoRows = [...foreign, own("mine.jpg")];
    expect((await deleteProgressLog("log1")).ok).toBe(true);
    expect(h.del).toHaveBeenCalledTimes(1);
    expect(h.del).toHaveBeenCalledWith([own("mine.jpg").url]);
  });

  it("does not call del at all when no row is provably own", async () => {
    h.photoRows = [{ url: `${HOST}/backgrounds/u2/bg.webp`, pathname: "backgrounds/u2/bg.webp" }];
    expect((await deleteProgressLog("log1")).ok).toBe(true);
    expect(h.del).not.toHaveBeenCalled();
  });

  it("uses the log's own garden, not a caller-supplied one", async () => {
    h.logGardenId = "gB";
    h.photoRows = [own("a.jpg")]; // gA file on a gB log
    await deleteProgressLog("log1");
    expect(h.del).not.toHaveBeenCalled();
  });

  it("still deletes the log when blob cleanup throws", async () => {
    h.photoRows = [own()];
    h.del.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await deleteProgressLog("log1")).ok).toBe(true);
  });
});
