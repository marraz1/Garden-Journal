import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ compress: vi.fn() }));
vi.mock("browser-image-compression", () => ({ default: h.compress }));

import {
  BackgroundImageError,
  backgroundOutputType,
  checkBackgroundSize,
  isSupportedBackgroundInput,
  prepareBackgroundImage,
} from "./images";

const MB = 1024 * 1024;
const file = (type: string, size: number) => {
  const f = new File([new Uint8Array(1)], "x", { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

/** Stubs the browser image probe so it reports the given post-compression size. */
function stubDecode(width: number, height: number, fail = false) {
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = width;
      naturalHeight = height;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_: string) {
        queueMicrotask(() => (fail ? this.onerror?.() : this.onload?.()));
      }
    },
  );
}

beforeEach(() => {
  h.compress.mockReset();
  URL.createObjectURL = vi.fn(() => "blob:fake");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe("pure helpers", () => {
  it("chooses WebP for PNG and JPEG otherwise", () => {
    expect(backgroundOutputType("image/png")).toBe("image/webp");
    expect(backgroundOutputType("image/jpeg")).toBe("image/jpeg");
    expect(backgroundOutputType("image/heic")).toBe("image/jpeg");
  });
  it("accepts only decodable image types", () => {
    expect(isSupportedBackgroundInput({ type: "image/HEIC" })).toBe(true);
    expect(isSupportedBackgroundInput({ type: "application/pdf" })).toBe(false);
    expect(isSupportedBackgroundInput({ type: "" })).toBe(false);
    expect(isSupportedBackgroundInput({ type: "image/svg+xml" })).toBe(false);
  });
  it("validates real dimensions against the image-plan limits", () => {
    expect(checkBackgroundSize(2400, 1800)).toBeNull();
    expect(checkBackgroundSize(64, 6000)).toBeNull();
    expect(checkBackgroundSize(0, 0)).toBe("imageUnreadable");
    expect(checkBackgroundSize(0, 100)).toBe("imageUnreadable");
    expect(checkBackgroundSize(NaN, 100)).toBe("imageUnreadable");
    expect(checkBackgroundSize(100.5, 100)).toBe("imageUnreadable");
    expect(checkBackgroundSize(63, 500)).toBe("imageTooSmall");
    expect(checkBackgroundSize(6001, 500)).toBe("imageUnreadable");
  });
});

describe("prepareBackgroundImage", () => {
  it("shrinks a 6 MB phone photo under the limit and returns the real size", async () => {
    h.compress.mockResolvedValue(file("image/jpeg", 2.4 * MB));
    stubDecode(2400, 1800);
    const out = await prepareBackgroundImage(file("image/jpeg", 6 * MB));
    expect(out.file.size).toBeLessThan(3 * MB);
    expect([out.widthPx, out.heightPx]).toEqual([2400, 1800]);
    expect(h.compress).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        maxWidthOrHeight: 2400,
        maxSizeMB: 3,
        fileType: "image/jpeg",
        preserveExif: false,
      }),
    );
  });
  it("rejects 0x0 as unreadable and releases the preview", async () => {
    h.compress.mockResolvedValue(file("image/jpeg", MB));
    stubDecode(0, 0, true);
    await expect(prepareBackgroundImage(file("image/jpeg", 6 * MB))).rejects.toMatchObject({
      code: "imageUnreadable",
    });
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
  it("rejects an image whose onload reports 0x0 (not only onerror)", async () => {
    h.compress.mockResolvedValue(file("image/jpeg", MB));
    stubDecode(0, 0, false);
    await expect(prepareBackgroundImage(file("image/jpeg", MB))).rejects.toMatchObject({
      code: "imageUnreadable",
    });
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
  it("maps a library failure (e.g. undecodable HEIC) to imageUnreadable", async () => {
    h.compress.mockRejectedValue(new Error("decode"));
    const err = await prepareBackgroundImage(file("image/heic", MB)).catch((e) => e);
    expect(err).toBeInstanceOf(BackgroundImageError);
    expect(err.code).toBe("imageUnreadable");
  });
  it("rejects unsupported types without calling the library", async () => {
    await expect(prepareBackgroundImage(file("application/pdf", MB))).rejects.toMatchObject({
      code: "imageUnreadable",
    });
    expect(h.compress).not.toHaveBeenCalled();
  });
  it("rejects a tiny image and a result above the route limit", async () => {
    h.compress.mockResolvedValue(file("image/jpeg", MB));
    stubDecode(32, 32);
    await expect(prepareBackgroundImage(file("image/jpeg", MB))).rejects.toMatchObject({
      code: "imageTooSmall",
    });
    h.compress.mockResolvedValue(file("image/jpeg", 5 * MB));
    await expect(prepareBackgroundImage(file("image/jpeg", MB))).rejects.toMatchObject({
      code: "imageTooLarge",
    });
  });
  it("retries as JPEG when the browser ignored WebP (Safari falls back to PNG)", async () => {
    h.compress
      .mockResolvedValueOnce(file("image/png", 9 * MB))
      .mockResolvedValueOnce(file("image/jpeg", 2 * MB));
    stubDecode(1000, 800);
    const out = await prepareBackgroundImage(file("image/png", 6 * MB));
    expect(out.file.type).toBe("image/jpeg");
    expect(h.compress).toHaveBeenCalledTimes(2);
  });
});
