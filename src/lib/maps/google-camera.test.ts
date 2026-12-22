import { describe, expect, it, vi } from "vitest";
import { googlePlanCamera } from "./google-camera";

type Handler = (e?: unknown) => void;

function fakeMap(init: { tilt?: number; center?: { lat: number; lng: number } | null } = {}) {
  const handlers = new Map<string, Set<Handler>>();
  const state = {
    tilt: init.tilt ?? 0,
    center: init.center === undefined ? { lat: 54.7, lng: 25.3 } : init.center,
  };
  const map = {
    getCenter: () =>
      state.center ? { lat: () => state.center!.lat, lng: () => state.center!.lng } : undefined,
    getZoom: () => 18,
    getHeading: () => 30,
    getTilt: () => state.tilt,
    setTilt: vi.fn((t: number) => {
      state.tilt = t;
    }),
    setZoom: vi.fn(),
    panTo: vi.fn(),
    addListener: (ev: string, cb: Handler) => {
      if (!handlers.has(ev)) handlers.set(ev, new Set());
      handlers.get(ev)!.add(cb);
      return { remove: () => handlers.get(ev)!.delete(cb) };
    },
  };
  const count = () => [...handlers.values()].reduce((n, s) => n + s.size, 0);
  const fire = (ev: string, e?: unknown) => handlers.get(ev)?.forEach((f) => f(e));
  return { map: map as unknown as google.maps.Map, raw: map, state, count, fire };
}

describe("googlePlanCamera", () => {
  it("reads centre as {lat,lng} (not swapped) and undefined before the map has one", () => {
    expect(googlePlanCamera(fakeMap().map).getCenter()).toEqual({ lat: 54.7, lng: 25.3 });
    expect(googlePlanCamera(fakeMap({ center: null }).map).getCenter()).toBeUndefined();
  });

  it("delegates zoom, heading, setZoom and panTo", () => {
    const f = fakeMap();
    const cam = googlePlanCamera(f.map);
    expect(cam.getZoom()).toBe(18);
    expect(cam.getHeading()).toBe(30);
    cam.setZoom(19);
    cam.panTo({ lat: 1, lng: 2 });
    expect(f.raw.setZoom).toHaveBeenCalledWith(19);
    expect(f.raw.panTo).toHaveBeenCalledWith({ lat: 1, lng: 2 });
  });

  it.each(["bounds_changed", "center_changed", "zoom_changed", "heading_changed"])(
    "onMove fires on %s",
    (ev) => {
      const f = fakeMap();
      const cb = vi.fn();
      googlePlanCamera(f.map).onMove(cb);
      f.fire(ev);
      expect(cb).toHaveBeenCalledTimes(1);
    },
  );

  it("onMove does not fire the callback for tilt, but forces tilt back to 0", () => {
    const f = fakeMap({ tilt: 45 });
    const cb = vi.fn();
    googlePlanCamera(f.map).onMove(cb);
    f.fire("tilt_changed");
    expect(f.raw.setTilt).toHaveBeenCalledWith(0);
    expect(f.state.tilt).toBe(0);
    expect(cb).not.toHaveBeenCalled();
    f.fire("tilt_changed"); // already flat: no extra write
    expect(f.raw.setTilt).toHaveBeenCalledTimes(1);
  });

  it("onMove unsubscribe removes every listener, tilt lock included", () => {
    const f = fakeMap({ tilt: 45 });
    const cb = vi.fn();
    const off = googlePlanCamera(f.map).onMove(cb);
    expect(f.count()).toBe(5);
    off();
    expect(f.count()).toBe(0);
    f.fire("zoom_changed");
    f.fire("tilt_changed");
    expect(cb).not.toHaveBeenCalled();
    expect(f.raw.setTilt).not.toHaveBeenCalled();
  });

  it("onClick maps latLng to {lat,lng}, ignores clicks without one, and unsubscribes", () => {
    const f = fakeMap();
    const cb = vi.fn();
    const off = googlePlanCamera(f.map).onClick(cb);
    f.fire("click", { latLng: { lat: () => 1.5, lng: () => 2.5 } });
    expect(cb).toHaveBeenCalledWith({ lat: 1.5, lng: 2.5 });
    f.fire("click", {});
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    expect(f.count()).toBe(0);
  });
});
