import { describe, expect, it } from "vitest";
import { imageFrameOf } from "@/lib/garden-image";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { resolvePlanCamera } from "@/lib/plan/camera";
import { IMAGE_PLAN_ORIGIN, resolveImagePlan, type ImageGardenColumns } from "./image-garden";

const URL_OK = "https://abc123.public.blob.vercel-storage.com/backgrounds/owner1/plan.jpg";
const image: ImageGardenColumns = {
  ownerId: "owner1",
  backgroundUrl: URL_OK,
  backgroundWidthPx: 2000,
  backgroundHeightPx: 1500,
  backgroundMPerPx: 0.05,
};

describe("resolveImagePlan", () => {
  it("is null for map and V1 gardens (no background url)", () => {
    expect(resolveImagePlan({ ...image, backgroundUrl: null, backgroundWidthPx: null })).toBeNull();
  });

  it("returns the normalised url, size and scale of an image garden", () => {
    expect(resolveImagePlan(image)).toEqual({
      src: URL_OK,
      widthPx: 2000,
      heightPx: 1500,
      mpp: 0.05,
    });
  });

  it("uses the OWNER's prefix, so a viewer sees the owner's image", () => {
    // Nothing about the viewer is an input: the owner id is the garden's.
    expect(resolveImagePlan({ ...image, ownerId: "owner2" })!.src).toBeNull();
  });

  it.each([
    ["http scheme", "http://abc123.public.blob.vercel-storage.com/backgrounds/owner1/a.jpg"],
    ["foreign host", "https://evil.example.com/backgrounds/owner1/a.jpg"],
    ["javascript url", "javascript:alert(1)"],
    ["traversal", "https://abc123.public.blob.vercel-storage.com/backgrounds/owner1/../x/a.jpg"],
    ["padded input", ` ${URL_OK}`],
    ["query string", `${URL_OK}?x=1`],
  ])("never passes a raw url on (%s): src is null", (_n, url) => {
    expect(resolveImagePlan({ ...image, backgroundUrl: url })!.src).toBeNull();
  });

  it("is null when the stored size or scale is incomplete", () => {
    expect(resolveImagePlan({ ...image, backgroundMPerPx: null })).toBeNull();
  });

  it("pins the origin to 0/0", () => {
    expect(IMAGE_PLAN_ORIGIN).toBe(IMAGE_GARDEN_ORIGIN);
    expect(IMAGE_PLAN_ORIGIN).toEqual({ lat: 0, lng: 0 });
  });

  it("an image garden still has a plan camera near 0/0 (so it counts as V2 for the add sheet)", () => {
    const ring = [
      [-0.0001, -0.0001],
      [0.0001, -0.0001],
      [0.0001, 0.0001],
      [-0.0001, 0.0001],
      [-0.0001, -0.0001],
    ];
    const cam = resolvePlanCamera({
      boundary: { type: "Polygon", coordinates: [ring] },
      originLat: 0,
      originLng: 0,
    });
    expect(cam).not.toBeNull();
    expect(Math.abs(cam!.center.lat)).toBeLessThan(1e-3);
  });
});

describe("imageFrameOf", () => {
  it("builds the frame of an image garden", () => {
    const f = imageFrameOf({
      backgroundWidthPx: 2000,
      backgroundHeightPx: 1500,
      backgroundMPerPx: 0.05,
    })!;
    expect(f.widthM).toBeCloseTo(100);
    expect(f.heightM).toBeCloseTo(75);
  });

  it.each([
    [null],
    [undefined],
    [{ id: "g" }],
    [{ backgroundWidthPx: null, backgroundHeightPx: null, backgroundMPerPx: null }],
    [{ backgroundWidthPx: 2000, backgroundHeightPx: 1500, backgroundMPerPx: null }],
  ])("is null without a complete background (%j)", (row) => {
    expect(imageFrameOf(row as never)).toBeNull();
  });

  it("is null for a stored scale that no longer validates (fail open for writes, never throws)", () => {
    expect(
      imageFrameOf({ backgroundWidthPx: 20, backgroundHeightPx: 20, backgroundMPerPx: 0.05 }),
    ).toBeNull();
  });
});
