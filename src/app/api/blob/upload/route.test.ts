import { beforeEach, describe, expect, it, vi } from "vitest";

// Real guards + permissions run; only the session, the DB and Vercel Blob are faked.
const h = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
  role: null as string | null,
  onBefore: null as null | ((p: string, c: string | null) => Promise<unknown>),
  throwIn: null as Error | null,
  rethrow: false,
  userBlobs: [] as { url: string; pathname: string; uploadedAt: Date }[],
  listFails: false,
  refPaths: [] as string[],
  bgRethrow: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => (h.role ? [{ role: h.role }] : []) }),
      }),
    }),
  },
}));
vi.mock("@/lib/blob-housekeeping", () => ({
  listAllBlobs: async () => {
    if (h.listFails) throw new Error("blob down");
    return h.userBlobs;
  },
  loadUserBackgroundReferences: async () => ({
    urls: new Set<string>(),
    pathnames: new Set(h.refPaths),
  }),
}));
vi.mock("@vercel/blob/client", () => ({
  handleUpload: async (opts: {
    onBeforeGenerateToken: (p: string, c: string | null) => Promise<unknown>;
  }) => {
    h.onBefore = opts.onBeforeGenerateToken;
    if (h.throwIn) throw h.throwIn;
    if (h.bgRethrow)
      await opts.onBeforeGenerateToken(
        "backgrounds/u1/a.jpg",
        JSON.stringify({ kind: "background" }),
      );
    if (h.rethrow)
      await opts.onBeforeGenerateToken(
        `gardens/${G}/a.jpg`,
        JSON.stringify({ kind: "progress", gardenId: G }),
      );
    return { type: "blob.generate-client-token", clientToken: "fake" };
  },
}));

import { POST } from "./route";

const G = "11111111-1111-4111-8111-111111111111";
const G2 = "22222222-2222-4222-8222-222222222222";

async function call(pathname: string, payload: string | null) {
  await POST(new Request("http://x/api/blob/upload", { method: "POST", body: "{}" }));
  return h.onBefore!(pathname, payload);
}

const prog = (gardenId: string) => JSON.stringify({ kind: "progress", gardenId });
const bg = (gardenId?: string) => JSON.stringify({ kind: "background", gardenId });

beforeEach(() => {
  h.session = { user: { id: "u1" } };
  h.role = null;
  h.userBlobs = [];
  h.listFails = false;
  h.refPaths = [];
});

describe("progress photos (regression)", () => {
  it("issues the original progress policy (editor)", async () => {
    h.role = "editor";
    await expect(call(`gardens/${G}/a.jpg`, prog(G))).resolves.toEqual({
      allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "image/heic"],
      maximumSizeInBytes: 8 * 1024 * 1024,
      addRandomSuffix: true,
    });
  });
  it("accepts the structured progress payload", async () => {
    h.role = "owner";
    await expect(
      call(`gardens/${G}/a.jpg`, JSON.stringify({ kind: "progress", gardenId: G })),
    ).resolves.toMatchObject({ maximumSizeInBytes: 8 * 1024 * 1024 });
  });
  it("rejects a viewer, a non-member and anonymous", async () => {
    h.role = "viewer";
    await expect(call(`gardens/${G}/a.jpg`, prog(G))).rejects.toThrow();
    h.role = null;
    await expect(call(`gardens/${G}/a.jpg`, prog(G))).rejects.toThrow();
    h.session = null;
    await expect(call(`gardens/${G}/a.jpg`, prog(G))).rejects.toThrow();
  });
});

describe("background, new garden", () => {
  it("issues the background policy for a signed-in user with their own prefix", async () => {
    await expect(call("backgrounds/u1/a.jpg", bg())).resolves.toEqual({
      allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
      maximumSizeInBytes: 4 * 1024 * 1024,
      addRandomSuffix: true,
    });
  });
  it("rejects anonymous", async () => {
    h.session = null;
    await expect(call("backgrounds/u1/a.jpg", bg())).rejects.toThrow("Not signed in");
  });
  it("rejects a wrong, missing or foreign path prefix", async () => {
    for (const p of [
      `gardens/${G}/a.jpg`,
      "a.jpg",
      "backgrounds/u2/a.jpg",
      "backgrounds/u1/../u2/a",
    ]) {
      await expect(call(p, bg())).rejects.toThrow("badPath");
    }
  });
  it("ignores a userId claimed in the payload", async () => {
    const payload = JSON.stringify({ kind: "background", userId: "u2" });
    await expect(call("backgrounds/u2/a.jpg", payload)).rejects.toThrow("badPath");
  });
  it("rejects an unusable payload", async () => {
    await expect(call("backgrounds/u1/a.jpg", "{bad")).rejects.toThrow("badPayload");
  });
});

describe("background, replace (owner only)", () => {
  it("allows the owner", async () => {
    h.role = "owner";
    await expect(call("backgrounds/u1/a.jpg", bg(G))).resolves.toMatchObject({
      maximumSizeInBytes: 4 * 1024 * 1024,
    });
  });
  it("rejects editor and viewer", async () => {
    for (const role of ["editor", "viewer"]) {
      h.role = role;
      await expect(call("backgrounds/u1/a.jpg", bg(G))).rejects.toThrow("Insufficient");
    }
  });
  it("rejects a non-member as not found, and anonymous", async () => {
    h.role = null;
    await expect(call("backgrounds/u1/a.jpg", bg(G))).rejects.toThrow("Garden not found");
    h.session = null;
    await expect(call("backgrounds/u1/a.jpg", bg(G))).rejects.toThrow("Not signed in");
  });
  it("still enforces the path prefix for an owner", async () => {
    h.role = "owner";
    await expect(call("backgrounds/u2/a.jpg", bg(G))).rejects.toThrow("badPath");
  });
});

describe("a bare garden id is rejected", () => {
  it("fails with badPayload (legacy fallback removed)", async () => {
    h.role = "editor";
    await expect(call(`gardens/${G}/a.jpg`, G)).rejects.toThrow("badPayload");
  });
});

describe("progress path scope", () => {
  it("rejects an editor writing under another user's backgrounds or another garden", async () => {
    h.role = "editor";
    for (const p of ["backgrounds/u2/x.jpg", `gardens/${G2}/x.jpg`, `gardens/${G}/../x.jpg`]) {
      await expect(call(p, prog(G))).rejects.toThrow("badPath");
    }
  });
});

describe("error handling", () => {
  const post = () => POST(new Request("http://x/api/blob/upload", { method: "POST", body: "{}" }));

  it("returns 400 JSON for a malformed body instead of throwing", async () => {
    const res = await POST(
      new Request("http://x/api/blob/upload", { method: "POST", body: "{bad" }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Upload failed" });
  });
  it("does not echo unknown (e.g. database) errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.throwIn = new Error('relation "garden_member" does not exist');
    const res = await post();
    h.throwIn = null;
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).not.toContain("garden_member");
  });
  it("401 with the AuthError body when there is no session", async () => {
    h.session = null;
    h.rethrow = true;
    const res = await post();
    h.rethrow = false;
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not signed in" });
  });
  it("404 with a generic body for a non-member, never 403", async () => {
    h.role = null;
    h.rethrow = true;
    const res = await post();
    h.rethrow = false;
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Garden not found" });
  });
  it("403 for a member whose role is too low", async () => {
    h.role = "viewer";
    h.rethrow = true;
    const res = await post();
    h.rethrow = false;
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });
  it("400 with the 'Upload rejected:' passthrough body for a validation failure", async () => {
    h.throwIn = new Error("Upload rejected: badPath");
    const res = await post();
    h.throwIn = null;
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Upload rejected: badPath" });
  });
});

describe("background quota", () => {
  const files = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      url: `https://b/${i}`,
      pathname: `backgrounds/u1/${i}.jpg`,
      uploadedAt: new Date(),
    }));
  const post = () => POST(new Request("http://x/api/blob/upload", { method: "POST", body: "{}" }));

  it("allows an upload below the unreferenced limit", async () => {
    h.userBlobs = files(19);
    await expect(call("backgrounds/u1/new.jpg", bg())).resolves.toMatchObject({
      maximumSizeInBytes: 4 * 1024 * 1024,
    });
  });
  it("refuses at the unreferenced limit, but referenced files do not count", async () => {
    h.userBlobs = files(20);
    await expect(call("backgrounds/u1/new.jpg", bg())).rejects.toThrow("uploadQuotaExceeded");
    h.refPaths = ["backgrounds/u1/0.jpg", "backgrounds/u1/1.jpg"];
    await expect(call("backgrounds/u1/new.jpg", bg())).resolves.toBeTruthy();
  });
  it("answers 429 with the errors key", async () => {
    h.userBlobs = files(20);
    h.bgRethrow = true;
    const res = await post();
    h.bgRethrow = false;
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "uploadQuotaExceeded" });
  });
  it("does not apply the background quota to progress photos", async () => {
    h.role = "editor";
    h.userBlobs = files(500);
    await expect(call(`gardens/${G}/a.jpg`, prog(G))).resolves.toBeTruthy();
  });
  it("fails open when the blob listing is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.listFails = true;
    await expect(call("backgrounds/u1/new.jpg", bg())).resolves.toBeTruthy();
  });
});
