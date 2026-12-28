import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock("@vercel/blob/client", () => ({ upload: h.upload }));

import { uploadBackgroundImage } from "./background-upload";
import { UploadQuotaError } from "./upload-errors";

const prepared = {
  file: new File([new Uint8Array(1)], "x", { type: "image/jpeg" }),
  previewUrl: "blob:p",
  widthPx: 2400,
  heightPx: 1800,
};

beforeEach(() => {
  h.upload.mockReset();
  h.upload.mockResolvedValue({ url: "https://s.public.blob.vercel-storage.com/b", pathname: "p" });
});

describe("uploadBackgroundImage", () => {
  it("uploads under the user's prefix with a structured payload and returns the size", async () => {
    const out = await uploadBackgroundImage(prepared, { userId: "u1" });
    const [path, , opts] = h.upload.mock.calls[0];
    expect(path).toMatch(/^backgrounds\/u1\/[0-9a-f-]+\.jpg$/);
    expect(opts.handleUploadUrl).toBe("/api/blob/upload");
    expect(JSON.parse(opts.clientPayload)).toEqual({ kind: "background" });
    expect(out).toEqual({
      url: "https://s.public.blob.vercel-storage.com/b",
      pathname: "p",
      widthPx: 2400,
      heightPx: 1800,
    });
  });
  it("sends the garden id for a replace", async () => {
    await uploadBackgroundImage(prepared, { userId: "u1", gardenId: "g" });
    expect(JSON.parse(h.upload.mock.calls[0][2].clientPayload)).toEqual({
      kind: "background",
      gardenId: "g",
    });
  });
});

describe("failure mapping", () => {
  const fail = () => h.upload.mockRejectedValue(new Error("Failed to  retrieve the client token"));
  const probe = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ status, json: async () => body } as unknown as Response),
    );
  afterEach(() => vi.unstubAllGlobals());

  it("throws UploadQuotaError when the route answers 429 uploadQuotaExceeded", async () => {
    fail();
    probe(429, { error: "uploadQuotaExceeded" });
    await expect(uploadBackgroundImage(prepared, { userId: "u1" })).rejects.toBeInstanceOf(
      UploadQuotaError,
    );
  });
  it("rethrows the original error for any other refusal", async () => {
    fail();
    probe(400, { error: "Upload failed" });
    await expect(uploadBackgroundImage(prepared, { userId: "u1" })).rejects.toThrow(
      "retrieve the client token",
    );
  });
  it("rethrows the original error when the probe itself fails", async () => {
    fail();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(uploadBackgroundImage(prepared, { userId: "u1" })).rejects.toThrow(
      "retrieve the client token",
    );
  });
});
