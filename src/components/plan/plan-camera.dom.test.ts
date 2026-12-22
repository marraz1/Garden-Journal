// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { objectTransform, type PlanObject } from "@/lib/plan/object-layer";
import type { PlanCamera, PlanLatLng } from "@/lib/plan/plan-camera";
import { PlanLayerContext } from "./plan-layer-context";
import { PlanMapControls } from "./plan-map-controls";
import { PlanObjectLayer } from "./plan-object-layer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const origin = { lat: 54.7, lng: 25.3 };
const initialCamera = { center: origin, zoom: 20, heading: 0 };

const objects: PlanObject[] = [
  {
    id: "tree1",
    kind: "tree",
    name: "Obelis",
    family: null,
    geometry: { type: "point", x: -6, y: -6 },
  },
  {
    id: "bed1",
    kind: "bed",
    name: "Morkos",
    family: "root",
    geometry: { type: "rect", x: 2, y: 2, w: 3, h: 1, rot: 0 },
  },
];

/** A camera with no Google in sight: state is plain fields, events are plain sets. */
function fakeCamera(start: { center?: PlanLatLng; zoom?: number; heading?: number } = {}) {
  const state = {
    center: start.center ?? origin,
    zoom: start.zoom ?? 20,
    heading: start.heading ?? 0,
  };
  const moveSubs = new Set<() => void>();
  const clickSubs = new Set<(p: PlanLatLng) => void>();
  const camera: PlanCamera & Record<string, unknown> = {
    getCenter: () => state.center,
    getZoom: () => state.zoom,
    getHeading: () => state.heading,
    setZoom: vi.fn((z: number) => {
      state.zoom = z;
    }),
    panTo: vi.fn(),
    onMove: (cb) => {
      moveSubs.add(cb);
      return () => moveSubs.delete(cb);
    },
    onClick: (cb) => {
      clickSubs.add(cb);
      return () => clickSubs.delete(cb);
    },
  };
  return {
    camera: camera as PlanCamera,
    state,
    moveSubs,
    clickSubs,
    move: () => moveSubs.forEach((f) => f()),
    click: (p: PlanLatLng) => clickSubs.forEach((f) => f(p)),
  };
}

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;

function wrap(children: ReturnType<typeof createElement>, map: PlanCamera | null) {
  return createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(PlanLayerContext.Provider, {
      value: { map, showNames: false, visibleKinds: null },
      children,
    }),
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 400,
    height: 600,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 400,
    bottom: 600,
    toJSON() {},
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const q = (sel: string) => container.querySelector<HTMLElement>(sel);

describe("PlanObjectLayer over a PlanCamera", () => {
  const renderLayer = async (
    cam: PlanCamera | null,
    props: Partial<Parameters<typeof PlanObjectLayer>[0]> = {},
  ) =>
    act(async () =>
      root.render(
        wrap(createElement(PlanObjectLayer, { objects, origin, initialCamera, ...props }), cam),
      ),
    );

  it("positions the layer from the camera's centre, zoom and heading, and follows moves", async () => {
    const f = fakeCamera();
    await renderLayer(f.camera);
    const html = () => q("[data-gj-wrap]")!.parentElement!;
    const expected = (c: PlanLatLng, zoom: number, heading: number) =>
      objectTransform({ width: 400, height: 600, center: c, zoom, heading }, origin);
    const s = () => Number(q("[data-testid=plan-object-layer]")!.style.getPropertyValue("--gj-s"));

    expect(s()).toBeCloseTo(expected(origin, 20, 0).s, 5);
    const before = html().style.transform;

    f.state.zoom = 18;
    f.state.center = { lat: 54.7001, lng: 25.3001 };
    await act(async () => f.move());
    expect(s()).toBeCloseTo(expected(f.state.center, 18, 0).s, 5);
    expect(html().style.transform).not.toBe(before);
  });

  it("subscribes on mount and unsubscribes on unmount", async () => {
    const f = fakeCamera();
    await renderLayer(f.camera);
    expect(f.moveSubs.size).toBe(1);
    expect(f.clickSubs.size).toBe(1);
    await act(async () => root.render(wrap(createElement("div"), f.camera)));
    expect(f.moveSubs.size).toBe(0);
    expect(f.clickSubs.size).toBe(0);
  });

  it("turns camera clicks into local placement / selection", async () => {
    const f = fakeCamera();
    const onPlace = vi.fn();
    await renderLayer(f.camera, { onPlace });
    // The origin is local (0,0).
    await act(async () => f.click(origin));
    expect(onPlace).toHaveBeenCalledTimes(1);
    const [x, y] = onPlace.mock.calls[0];
    expect(Math.abs(x)).toBeLessThan(0.01);
    expect(Math.abs(y)).toBeLessThan(0.01);
  });

  it("selects the object under a camera click and clears on empty ground", async () => {
    const f = fakeCamera();
    const onSelect = vi.fn();
    const onClear = vi.fn();
    await renderLayer(f.camera, { onSelect, onClearSelection: onClear });
    // 1 m east / 1 m north of origin is inside the tree's slop? Use the bed: x 2..5, y 2..3.
    const mPerDegLat = 111_320;
    const mPerDegLng = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
    await act(async () =>
      f.click({ lat: origin.lat + 2.5 / mPerDegLat, lng: origin.lng + 3.5 / mPerDegLng }),
    );
    expect(onSelect).toHaveBeenCalledWith("bed1");
    await act(async () => f.click({ lat: origin.lat - 30 / mPerDegLat, lng: origin.lng }));
    expect(onClear).toHaveBeenCalled();
  });

  it("is click-through with a camera and takes taps itself without one", async () => {
    await renderLayer(fakeCamera().camera);
    expect(q("[data-testid=plan-object-layer]")!.className).toContain("pointer-events-none");
    await renderLayer(null);
    expect(q("[data-testid=plan-object-layer]")!.className).toContain("pointer-events-auto");
  });
});

describe("PlanMapControls over a PlanCamera", () => {
  const renderControls = (cam: PlanCamera | null) =>
    act(async () => root.render(wrap(createElement(PlanMapControls, { map: cam }), cam)));
  const btn = (label: string) => q(`button[aria-label="${label}"]`) as HTMLButtonElement;

  it("zooms by one level through setZoom", async () => {
    const f = fakeCamera({ zoom: 18 });
    await renderControls(f.camera);
    await act(async () => btn(en.planShell.zoomIn).click());
    expect(f.camera.setZoom).toHaveBeenLastCalledWith(19);
    await act(async () => btn(en.planShell.zoomOut).click());
    expect(f.camera.setZoom).toHaveBeenLastCalledWith(18);
  });

  it("pans to the user's position and zooms in when further out", async () => {
    const f = fakeCamera({ zoom: 15 });
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (ok: (p: unknown) => void) =>
          ok({ coords: { latitude: 54.1, longitude: 25.9 } }),
      },
    });
    await renderControls(f.camera);
    await act(async () => btn(en.planShell.myLocation).click());
    expect(f.camera.panTo).toHaveBeenCalledWith({ lat: 54.1, lng: 25.9 });
    expect(f.camera.setZoom).toHaveBeenLastCalledWith(19);
  });

  it("is inert without a camera", async () => {
    await renderControls(null);
    expect(btn(en.planShell.zoomIn).disabled).toBe(true);
    expect(btn(en.planShell.zoomOut).disabled).toBe(true);
    expect(btn(en.planShell.myLocation).disabled).toBe(true);
  });
});
