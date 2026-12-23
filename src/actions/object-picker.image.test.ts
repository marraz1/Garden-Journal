import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getGarden: vi.fn(), listPlanObjects: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => ({
  requireGardenAccess: vi.fn().mockResolvedValue({ user: { id: "viewer1" }, role: "viewer" }),
  GardenNotFoundError: class extends Error {},
  ForbiddenError: class extends Error {},
  AuthError: class extends Error {},
}));
vi.mock("@/lib/queries/members", () => ({ getGarden: h.getGarden }));
vi.mock("@/lib/queries/plan-objects", () => ({
  listPlanObjects: h.listPlanObjects,
  listPlanObjectInfo: vi.fn().mockResolvedValue({}),
}));

import { loadObjectPickerData } from "@/actions/object-picker";
import { objectsReachM, resolvePlanSurface } from "@/lib/plan/image-garden";

const URL_OK = "https://abc123.public.blob.vercel-storage.com/backgrounds/owner1/plan.jpg";
const ring = [
  [-0.0001, -0.0001],
  [0.0001, -0.0001],
  [0.0001, 0.0001],
  [-0.0001, 0.0001],
  [-0.0001, -0.0001],
];
const imageGarden = {
  ownerId: "owner1",
  boundary: { type: "Polygon" as const, coordinates: [ring] },
  originLat: 0,
  originLng: 0,
  bearingDeg: 30,
  backgroundUrl: URL_OK,
  backgroundWidthPx: 2000,
  backgroundHeightPx: 1500,
  backgroundMPerPx: 0.05,
};

beforeEach(() => {
  h.getGarden.mockReset();
  h.listPlanObjects.mockReset().mockResolvedValue([]);
});

describe("loadObjectPickerData for an image garden", () => {
  it("returns the image (owner-prefixed url, even for a viewer) and the 0/0 origin, never rotated", async () => {
    h.getGarden.mockResolvedValue(imageGarden);
    const r = await loadObjectPickerData("g1", "en");
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.data.map).toMatchObject({
      origin: { lat: 0, lng: 0 },
      heading: 0,
      blank: false,
      image: { src: URL_OK, widthPx: 2000, heightPx: 1500, mpp: 0.05 },
    });
  });

  it("a stored url that fails normalisation yields src null, not the raw value", async () => {
    h.getGarden.mockResolvedValue({
      ...imageGarden,
      backgroundUrl: "https://evil.example.com/x.jpg",
    });
    const r = await loadObjectPickerData("g1", "en");
    expect(r.ok && r.data.map?.image.src).toBeNull();
  });

  it("a map-era garden gets a blank plan on the 0/0 origin: same local metres, never rotated", async () => {
    h.getGarden.mockResolvedValue({
      ...imageGarden,
      backgroundUrl: null,
      backgroundWidthPx: null,
      backgroundHeightPx: null,
      backgroundMPerPx: null,
      boundary: {
        type: "Polygon" as const,
        coordinates: [
          [
            [25.28, 54.68],
            [25.2802, 54.68],
            [25.2802, 54.6802],
            [25.28, 54.6802],
            [25.28, 54.68],
          ],
        ],
      },
      originLat: 54.6801,
      originLng: 25.2801,
    });
    const r = await loadObjectPickerData("g1", "en");
    expect(r.ok && r.data.map).toMatchObject({
      origin: { lat: 0, lng: 0 },
      heading: 0,
      blank: true,
      image: { src: null },
    });
  });

  it("a V1 garden (no boundary) has no map to pick on", async () => {
    h.getGarden.mockResolvedValue({
      ...imageGarden,
      boundary: null,
      backgroundUrl: null,
      backgroundWidthPx: null,
      backgroundHeightPx: null,
      backgroundMPerPx: null,
    });
    const r = await loadObjectPickerData("g1", "en");
    expect(r.ok && r.data.map).toBeNull();
  });
});

describe("picker and plan frame a former map garden identically", () => {
  it("passes the stored objects' reach to the surface, exactly like the plan page", async () => {
    const mapGarden = {
      ...imageGarden,
      backgroundUrl: null,
      backgroundWidthPx: null,
      backgroundHeightPx: null,
      backgroundMPerPx: null,
      boundary: {
        type: "Polygon" as const,
        coordinates: [
          [
            [25.28, 54.68],
            [25.2802, 54.68],
            [25.2802, 54.6802],
            [25.28, 54.6802],
            [25.28, 54.68],
          ],
        ],
      },
      originLat: 54.6801,
      originLng: 25.2801,
    };
    const objects = [
      { id: "o1", kind: "tree", name: null, geometry: { type: "point", x: 600, y: -20 } },
    ];
    h.getGarden.mockResolvedValue(mapGarden);
    h.listPlanObjects.mockResolvedValue(objects);
    const r = await loadObjectPickerData("g1", "en");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const plan = resolvePlanSurface(mapGarden, objectsReachM(objects.map((o) => o.geometry)))!;
    expect(r.data.map?.image).toEqual(plan.image);
    // ...and it is wider than the frame without the object.
    expect(plan.image.mpp).toBeGreaterThan(resolvePlanSurface(mapGarden)!.image.mpp);
  });
});
