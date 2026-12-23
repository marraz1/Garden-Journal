import { describe, expect, it } from "vitest";
import { imageFrameOf } from "@/lib/garden-image";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { resolvePlanCamera } from "@/lib/plan/camera";
import { toLocal } from "@/lib/geo";
import {
  IMAGE_PLAN_ORIGIN,
  hasPlanSurface,
  objectsReachM,
  resolveImagePlan,
  resolvePlanSurface,
  type ImageGardenColumns,
} from "./image-garden";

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

describe("resolvePlanSurface", () => {
  const noPicture = {
    ...image,
    backgroundUrl: null,
    backgroundWidthPx: null,
    backgroundHeightPx: null,
    backgroundMPerPx: null,
  };
  // A ~100 m x 70 m plot in Vilnius, as a former map garden stored it.
  const ring = [
    [25.2793, 54.6869],
    [25.2807, 54.6869],
    [25.2807, 54.6875],
    [25.2793, 54.6875],
    [25.2793, 54.6869],
  ];
  const mapGarden = {
    ...noPicture,
    boundary: { type: "Polygon" as const, coordinates: [ring] },
    originLat: 54.6872,
    originLng: 25.28,
  };

  it("is null for a V1 garden (no boundary): it keeps the grid plan", () => {
    expect(
      resolvePlanSurface({ ...noPicture, boundary: null, originLat: null, originLng: null }),
    ).toBeNull();
  });

  it("an image garden keeps its picture and camera, and is not blank", () => {
    const r = resolvePlanSurface({
      ...image,
      boundary: {
        type: "Polygon",
        coordinates: [
          [
            [-0.0001, -0.0001],
            [0.0001, -0.0001],
            [0.0001, 0.0001],
            [-0.0001, 0.0001],
            [-0.0001, -0.0001],
          ],
        ],
      },
      originLat: 0,
      originLng: 0,
    })!;
    expect(r.blank).toBe(false);
    expect(r.image).toEqual(resolveImagePlan(image));
    expect(Math.abs(r.center.lat)).toBeLessThan(1e-3);
  });

  it("a map garden gets a blank frame on the 0/0 frame: no src, centred, contains the whole outline", () => {
    const r = resolvePlanSurface(mapGarden)!;
    expect(r.blank).toBe(true);
    expect(r.image.src).toBeNull();
    // Camera is expressed in the synthetic frame, not at the real place.
    expect(Math.abs(r.center.lat)).toBeLessThan(0.01);
    expect(Math.abs(r.center.lng)).toBeLessThan(0.01);
    const halfW = (r.image.widthPx * r.image.mpp) / 2;
    const halfH = (r.image.heightPx * r.image.mpp) / 2;
    for (const p of ring) {
      const [x, y] = toLocal([p[0], p[1]], { lat: 54.6872, lng: 25.28 });
      expect(Math.abs(x)).toBeLessThan(halfW);
      expect(Math.abs(y)).toBeLessThan(halfH);
    }
  });

  it("a map garden whose outline cannot be read still opens, on a default frame", () => {
    const r = resolvePlanSurface({
      ...mapGarden,
      boundary: { type: "Polygon", coordinates: [[]] },
    })!;
    expect(r.blank).toBe(true);
    expect(r.center).toEqual({ lat: 0, lng: 0 });
    expect(r.image.mpp).toBeGreaterThan(0);
  });

  it("an image garden with incomplete picture columns opens blank (its outline is already synthetic)", () => {
    const r = resolvePlanSurface({
      ...image,
      backgroundMPerPx: null,
      boundary: {
        type: "Polygon",
        coordinates: [
          [
            [-0.0002, -0.0002],
            [0.0002, -0.0002],
            [0.0002, 0.0002],
            [-0.0002, 0.0002],
            [-0.0002, -0.0002],
          ],
        ],
      },
      originLat: 54.6,
      originLng: 25.2,
    })!;
    expect(r.blank).toBe(true);
    // Read from 0/0, not from the stray origin: the frame is a few tens of metres, not thousands.
    expect(r.image.widthPx * r.image.mpp).toBeLessThan(500);
  });
});

describe("blank frame covers stored objects", () => {
  const base = {
    ownerId: "owner1",
    backgroundUrl: null,
    backgroundWidthPx: null,
    backgroundHeightPx: null,
    backgroundMPerPx: null,
    boundary: {
      type: "Polygon" as const,
      coordinates: [
        [
          [25.2799, 54.6871],
          [25.2801, 54.6871],
          [25.2801, 54.6873],
          [25.2799, 54.6873],
          [25.2799, 54.6871],
        ],
      ],
    },
    originLat: 54.6872,
    originLng: 25.28,
  };
  const halfM = (r: NonNullable<ReturnType<typeof resolvePlanSurface>>) =>
    (r.image.widthPx * r.image.mpp) / 2;

  it("a far-out object widens the frame so it stays inside", () => {
    const plain = resolvePlanSurface(base)!;
    const reach = 400;
    const wide = resolvePlanSurface(base, reach)!;
    expect(halfM(wide)).toBeGreaterThan(halfM(plain));
    expect(halfM(wide)).toBeGreaterThan(reach);
  });

  it("tiny or zero reach keeps the minimum frame", () => {
    expect(halfM(resolvePlanSurface(base, 0.001)!)).toBe(halfM(resolvePlanSurface(base)!));
    expect(halfM(resolvePlanSurface(base)!)).toBeGreaterThanOrEqual(40);
  });

  it("a huge reach is capped at the maximum half size", () => {
    const r = resolvePlanSurface(base, 1e12)!;
    expect(halfM(r)).toBeCloseTo(10_000, 6);
  });

  it.each([Number.NaN, Infinity, -Infinity, -50])("ignores a non-usable reach (%s)", (bad) => {
    const r = resolvePlanSurface(base, bad)!;
    expect(halfM(r)).toBe(halfM(resolvePlanSurface(base)!));
    expect(Number.isFinite(r.image.mpp)).toBe(true);
  });

  it("objectsReachM measures the furthest edge and ignores unmeasurable geometry", () => {
    expect(objectsReachM([])).toBe(0);
    expect(
      objectsReachM([
        { type: "rect", x: 10, y: -5, w: 4, h: 2, rot: 0 },
        { type: "point", x: -300, y: 20 },
        { type: "polygon", points: [[Number.NaN, 1]] },
        null,
        "junk",
      ]),
    ).toBeCloseTo(300, 6);
  });

  it("objectsReachM skips malformed stored geometry instead of throwing", () => {
    expect(() =>
      objectsReachM([
        { type: "polygon" },
        { type: "multipolygon", polygons: [{}] },
        { type: "point", x: 3, y: 4 },
      ]),
    ).not.toThrow();
    expect(objectsReachM([{ type: "polygon" }, { type: "point", x: 3, y: -7 }])).toBe(7);
  });

  it("objectsReachM stays finite for huge or NaN coordinates", () => {
    expect(objectsReachM([{ type: "point", x: Number.NaN, y: 1 }])).toBe(0);
    expect(objectsReachM([{ type: "point", x: Infinity, y: 1 }])).toBe(0);
    expect(Number.isFinite(objectsReachM([{ type: "point", x: 1e300, y: 1 }]))).toBe(true);
  });

  it("an image garden is unaffected by object reach", () => {
    const g = {
      ...base,
      ...image,
      boundary: {
        type: "Polygon" as const,
        coordinates: [
          [
            [-0.0001, -0.0001],
            [0.0001, -0.0001],
            [0.0001, 0.0001],
            [-0.0001, 0.0001],
            [-0.0001, -0.0001],
          ],
        ],
      },
      originLat: 0,
      originLng: 0,
    };
    expect(resolvePlanSurface(g, 5000)).toEqual(resolvePlanSurface(g));
  });
});

describe("hasPlanSurface (layout add menu == plan surface)", () => {
  const v1 = {
    ownerId: "o",
    backgroundUrl: null,
    backgroundWidthPx: null,
    backgroundHeightPx: null,
    backgroundMPerPx: null,
    boundary: null,
    originLat: null,
    originLng: null,
  };
  const poly = (coordinates: number[][][]) => ({ type: "Polygon" as const, coordinates });

  it("is false for a V1 garden", () => {
    expect(hasPlanSurface(v1)).toBe(false);
  });

  it("is true for a former map garden whose outline is unreadable and has no origin", () => {
    // resolvePlanCamera says null here, but the plan page draws a blank surface.
    const g = { ...v1, boundary: poly([[]]) };
    expect(resolvePlanCamera(g)).toBeNull();
    expect(resolvePlanSurface(g)).not.toBeNull();
    expect(hasPlanSurface(g)).toBe(true);
  });

  it("is false for an image garden whose boundary has no usable camera: the rule is surface !== null, not boundary presence", () => {
    // A picture is stored and the boundary row exists, but the outline is unreadable and
    // there is no origin, so resolvePlanCamera is null and the image branch yields no
    // surface. The plan then treats the garden as V1; the add menu must agree.
    const g = { ...image, boundary: poly([[]]), originLat: null, originLng: null };
    expect(resolveImagePlan(g)).not.toBeNull();
    expect(resolvePlanCamera(g)).toBeNull();
    expect(resolvePlanSurface(g)).toBeNull();
    expect(hasPlanSurface(g)).toBe(false);
  });

  it("agrees with resolvePlanSurface for every shape of garden", () => {
    const ring = [
      [0, 0],
      [0.0001, 0],
      [0.0001, 0.0001],
      [0, 0],
    ];
    const gardens = [
      v1,
      { ...v1, boundary: poly([ring]) },
      { ...v1, boundary: poly([ring]), originLat: 1, originLng: 1 },
      { ...v1, boundary: poly([[]]), originLat: Number.NaN, originLng: 1 },
      { ...image, boundary: poly([ring]), originLat: 0, originLng: 0 },
      { ...image, backgroundMPerPx: null, boundary: poly([ring]), originLat: 0, originLng: 0 },
    ];
    for (const g of gardens) expect(hasPlanSurface(g)).toBe(resolvePlanSurface(g) !== null);
  });
});
