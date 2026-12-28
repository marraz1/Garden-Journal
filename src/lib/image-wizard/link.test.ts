import { UploadQuotaError } from "@/lib/upload-errors";
import { describe, expect, it, vi } from "vitest";
import { atOutline, run } from "./fixtures";
import {
  bedsFitPicture,
  buildLinkInput,
  initialPlacement,
  submitLink,
  type LinkDeps,
} from "./link";

const grid = { cols: 10, rows: 8 };
const beds = [
  { gridX: 0, gridY: 0, gridW: 3, gridH: 2 },
  { gridX: 5, gridY: 3, gridW: 2, gridH: 2 },
];
// 1000x800 picture at 0.05 m/px = 50 x 40 m, outline seeded.
const state = () => run([{ type: "next" }], atOutline());
const up = {
  url: "https://a.public.blob.vercel-storage.com/backgrounds/u/x.webp",
  pathname: "backgrounds/u/x.webp",
};

const deps = (over: Partial<LinkDeps> = {}): LinkDeps => ({
  upload: vi.fn().mockResolvedValue({ ...up, widthPx: 1000, heightPx: 800 }),
  link: vi.fn().mockResolvedValue({ ok: true, data: { linked: 2 } }),
  onUploaded: vi.fn(),
  ...over,
});

describe("initialPlacement", () => {
  it("is centred, unrotated and fits the picture", () => {
    const p = initialPlacement(state(), grid)!;
    expect(p.rotationDeg).toBe(0);
    expect(p.offset).toEqual({ x: 0, y: 0 });
    expect(p.cellM).toBeGreaterThan(0);
    expect(bedsFitPicture(state(), beds, grid, p)).toBe(true);
  });
  it("is null before the outline exists", () => {
    expect(initialPlacement(run([]), grid)).toBeNull();
  });
});

describe("bedsFitPicture", () => {
  it("D2: does not require the block to lie inside the plot outline", () => {
    const p = initialPlacement(state(), grid)!;
    // A 1.5x larger cell and an offset past the outline's edge still count as
    // fitting while the picture contains every bed (owner decision, #136 D2).
    expect(bedsFitPicture(state(), beds, grid, { ...p, cellM: p.cellM * 1.5 })).toBe(true);
    expect(bedsFitPicture(state(), beds, grid, { ...p, offset: { x: 8, y: 0 } })).toBe(true);
  });
  it("fails when a bed would leave the picture", () => {
    const p = initialPlacement(state(), grid)!;
    expect(bedsFitPicture(state(), beds, grid, { ...p, offset: { x: 24, y: 0 } })).toBe(false);
    expect(bedsFitPicture(state(), beds, grid, { ...p, cellM: 9 })).toBe(false);
  });
});

describe("buildLinkInput", () => {
  it("sends placement, outline and only mPerPx + pixel size for the picture", () => {
    const p = { cellM: 2, rotationDeg: 15, offset: { x: 1, y: 2 } };
    const input = buildLinkInput(state(), p, up)!;
    expect(input).toMatchObject({
      ...p,
      background: { ...up, widthPx: 1000, heightPx: 800, mPerPx: 0.05 },
    });
    expect(input.boundary.coordinates[0].length).toBeGreaterThanOrEqual(4);
  });
  it("is null without a valid outline or scale", () => {
    const p = { cellM: 1, rotationDeg: 0, offset: { x: 0, y: 0 } };
    expect(buildLinkInput(run([]), p, up)).toBeNull();
  });
});

describe("submitLink", () => {
  const p = { cellM: 1, rotationDeg: 0, offset: { x: 0, y: 0 } };
  it("uploads once, then links, and reports the count", async () => {
    const d = deps();
    expect(await submitLink(state(), p, "u", d)).toEqual({ ok: true, linked: 2 });
    expect(d.upload).toHaveBeenCalledTimes(1);
    expect(d.onUploaded).toHaveBeenCalledWith(up);
  });
  it("does not upload again when the picture is already uploaded", async () => {
    const d = deps();
    const s = { ...state(), uploaded: up };
    await submitLink(s, p, "u", d);
    expect(d.upload).not.toHaveBeenCalled();
  });
  it("surfaces a quota refusal instead of the generic upload error", async () => {
    expect(
      await submitLink(
        state(),
        p,
        "u",
        deps({ upload: vi.fn().mockRejectedValue(new UploadQuotaError()) }),
      ),
    ).toEqual({ ok: false, error: "uploadQuotaExceeded" });
  });
  it("maps upload failure, action failure and a throw", async () => {
    expect(
      await submitLink(state(), p, "u", deps({ upload: vi.fn().mockRejectedValue(1) })),
    ).toEqual({ ok: false, error: "uploadFailed" });
    const failing = deps({
      link: vi.fn().mockResolvedValue({ ok: false, error: "alreadyLinked" }),
    });
    expect(await submitLink(state(), p, "u", failing)).toEqual({
      ok: false,
      error: "alreadyLinked",
    });
    const throwing = deps({ link: vi.fn().mockRejectedValue(new Error("x")) });
    expect(await submitLink(state(), p, "u", throwing)).toEqual({ ok: false, error: "generic" });
  });
  it("spends no upload on an incomplete wizard", async () => {
    const d = deps();
    expect(await submitLink(run([]), p, "u", d)).toEqual({ ok: false, error: "wizardIncomplete" });
    expect(d.upload).not.toHaveBeenCalled();
  });
});
