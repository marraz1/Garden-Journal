// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  mapProps: [] as Record<string, unknown>[],
  listeners: {} as Record<string, () => void>,
  tilt: 30,
  heading: 40,
  setTilt: vi.fn(),
  setHeading: vi.fn(),
  moveCamera: vi.fn(),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  APIProvider: (p: { children: unknown }) => p.children,
  useApiLoadingStatus: () => "LOADED",
  Map: (p: Record<string, unknown>) => {
    h.mapProps.push(p);
    return null;
  },
  useMap: () => ({
    setTilt: (v: number) => {
      h.tilt = v;
      h.setTilt(v);
    },
    setHeading: (v: number) => {
      h.heading = v;
      h.setHeading(v);
    },
    getTilt: () => h.tilt,
    getHeading: () => h.heading,
    getCenter: () => ({ lat: () => 54, lng: () => 25 }),
    getZoom: () => 19,
    moveCamera: h.moveCamera,
    addListener: (name: string, fn: () => void) => {
      h.listeners[name] = fn;
      return { remove: () => {} };
    },
  }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("@/components/boundary/boundary-editor", () => ({ BoundaryEditor: () => null }));

import BoundaryScene, { LoupeMap } from "./boundary-scene";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  h.mapProps.length = 0;
  h.setTilt.mockClear();
  h.setHeading.mockClear();
  h.moveCamera.mockClear();
  h.tilt = 30;
  h.heading = 40;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("BoundaryScene orientation (D3)", () => {
  it("disables rotate/tilt interaction on the main map and pins it north-up", async () => {
    await act(async () => {
      root.render(
        createElement(BoundaryScene, {
          config: { apiKey: "k" },
          initialView: { center: { lat: 54, lng: 25 }, zoom: 19 },
          ring: null,
          onRingChange: () => {},
          onStatusChange: () => {},
        }),
      );
    });
    const main = h.mapProps.find((p) => p.id === "plan-background")!;
    expect(main.headingInteractionEnabled).toBe(false);
    expect(main.tiltInteractionEnabled).toBe(false);
    expect(main.defaultTilt).toBe(0);
    expect(h.setTilt).toHaveBeenCalledWith(0);
    expect(h.setHeading).toHaveBeenCalledWith(0);

    // Safeguard: if the map is tilted/rotated anyway, it is put back.
    h.tilt = 45;
    h.heading = 90;
    act(() => h.listeners["tilt_changed"]());
    act(() => h.listeners["heading_changed"]());
    expect(h.tilt).toBe(0);
    expect(h.heading).toBe(0);
  });

  it("keeps the loupe map flat too", async () => {
    await act(async () => {
      root.render(createElement(LoupeMap, { center: { lat: 54, lng: 25 }, zoom: 21, size: 112 }));
    });
    const loupe = h.mapProps.find((p) => p.id === "boundary-loupe")!;
    expect(loupe.defaultTilt).toBe(0);
    expect(loupe.defaultHeading).toBe(0);
    expect(loupe.headingInteractionEnabled).toBe(false);
    expect(loupe.tiltInteractionEnabled).toBe(false);
    expect(h.moveCamera).toHaveBeenCalledWith(expect.objectContaining({ tilt: 0, heading: 0 }));
  });
});
