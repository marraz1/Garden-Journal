import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireGardenAccess: vi.fn(),
  getGarden: vi.fn(),
  listPlanObjects: vi.fn(),
  listPlanObjectInfo: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/lib/queries/members", () => ({ getGarden: h.getGarden }));
vi.mock("@/lib/queries/plan-objects", () => ({
  listPlanObjects: h.listPlanObjects,
  listPlanObjectInfo: h.listPlanObjectInfo,
}));

import { loadObjectPickerData } from "@/actions/object-picker";
import { GardenNotFoundError } from "@/lib/guards";

const v2 = {
  boundary: {
    type: "Polygon" as const,
    coordinates: [
      [
        [25, 54],
        [25.001, 54],
        [25.001, 54.001],
        [25, 54.001],
        [25, 54],
      ],
    ],
  },
  originLat: 54,
  originLng: 25,
  bearingDeg: 12,
};

beforeEach(() => {
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "viewer" });
  h.getGarden.mockReset().mockResolvedValue(v2);
  h.listPlanObjects.mockReset().mockResolvedValue([{ id: "o1" }]);
  h.listPlanObjectInfo.mockReset().mockResolvedValue({});
});

describe("loadObjectPickerData", () => {
  it("authorises (view) before loading and scopes both queries to the garden", async () => {
    const r = await loadObjectPickerData("g1", "en");
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "view");
    expect(h.listPlanObjects).toHaveBeenCalledWith("g1");
    expect(h.listPlanObjectInfo).toHaveBeenCalledWith("g1", "en");
    expect(r).toMatchObject({ ok: true, data: { objects: [{ id: "o1" }] } });
    if (r.ok)
      expect(r.data.map).toMatchObject({ origin: { lat: 0, lng: 0 }, heading: 0, blank: true });
  });

  it("hides the garden from non-members and loads nothing", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await loadObjectPickerData("g1", "lt")).toMatchObject({ ok: false, error: "notFound" });
    expect(h.getGarden).not.toHaveBeenCalled();
    expect(h.listPlanObjects).not.toHaveBeenCalled();
  });

  it("returns no map for a V1 garden", async () => {
    h.getGarden.mockResolvedValue({ boundary: null, originLat: null, originLng: null });
    const r = await loadObjectPickerData("g1", "lt");
    expect(r).toMatchObject({ ok: true, data: { map: null } });
  });

  it("normalises an unknown locale to lt", async () => {
    await loadObjectPickerData("g1", "xx");
    expect(h.listPlanObjectInfo).toHaveBeenCalledWith("g1", "lt");
  });
});
