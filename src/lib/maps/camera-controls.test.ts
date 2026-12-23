import { describe, expect, it, vi } from "vitest";
import { cameraForRing, CAMERA_FALLBACK_ZOOM } from "./camera";
import { CONTROL_MAX_ZOOM, CONTROL_MIN_ZOOM, zoomBy, type ControllableMap } from "./controls";

const fakeMap = (zoom: number | undefined): ControllableMap & { zoom: number | undefined } => {
  const m = {
    zoom,
    getZoom: () => m.zoom,
    setZoom: vi.fn((z: number) => {
      m.zoom = z;
    }),
    panTo: vi.fn(),
  };
  return m;
};

describe("cameraForRing", () => {
  // ~100 m x 70 m plot in Vilnius
  const ring: [number, number][] = [
    [25.27, 54.68],
    [25.2714, 54.68],
    [25.2714, 54.6807],
    [25.27, 54.6807],
  ];

  it("centers on the bounds and picks a close zoom for a small plot", () => {
    const cam = cameraForRing(ring)!;
    expect(cam.center.lng).toBeCloseTo(25.2707, 4);
    expect(cam.center.lat).toBeCloseTo(54.68035, 4);
    expect(cam.zoom).toBeGreaterThanOrEqual(17);
    expect(cam.zoom).toBeLessThanOrEqual(19);
  });

  it("zooms out for a bigger plot", () => {
    const big = ring.map(([lng, lat]) => [lng * 1, lat] as [number, number]);
    big[1] = [25.29, 54.68];
    big[2] = [25.29, 54.69];
    expect(cameraForRing(big)!.zoom).toBeLessThan(cameraForRing(ring)!.zoom);
  });

  it("falls back for a single point and returns null for no usable points", () => {
    expect(cameraForRing([[25.27, 54.68]])!.zoom).toBe(CAMERA_FALLBACK_ZOOM);
    expect(cameraForRing([])).toBeNull();
    expect(cameraForRing([[Number.NaN, 54]])).toBeNull();
  });
});

describe("zoomBy", () => {
  it("steps by whole levels", () => {
    const m = fakeMap(18);
    expect(zoomBy(m, 1)).toBe(19);
    expect(zoomBy(m, -1)).toBe(18);
    expect(zoomBy(m, -1)).toBe(17);
  });

  it("clamps at the limits without calling setZoom", () => {
    const hi = fakeMap(CONTROL_MAX_ZOOM);
    expect(zoomBy(hi, 1)).toBe(CONTROL_MAX_ZOOM);
    expect(hi.setZoom).not.toHaveBeenCalled();
    const lo = fakeMap(CONTROL_MIN_ZOOM);
    expect(zoomBy(lo, -1)).toBe(CONTROL_MIN_ZOOM);
    expect(lo.setZoom).not.toHaveBeenCalled();
  });

  it("does nothing before the map has a zoom", () => {
    const m = fakeMap(undefined);
    expect(zoomBy(m, 1)).toBeNull();
    expect(m.setZoom).not.toHaveBeenCalled();
  });
});
