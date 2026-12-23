// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { ObjectPickerData } from "@/actions/object-picker";

// IMG-07: the picker's "Pick on map" draws the garden's picture, or a blank plan.
const h = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock("@/actions/object-picker", () => ({
  loadObjectPickerData: (...a: unknown[]) => h.load(...a),
}));

import { ObjectPicker } from "./object-picker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg";
const data: ObjectPickerData = {
  objects: [
    {
      id: "t1",
      kind: "tree",
      name: "Obelis",
      geometry: { type: "point", x: -3, y: 1 },
      family: null,
    },
    {
      id: "b1",
      kind: "bed",
      name: "Morkos",
      geometry: { type: "rect", x: 2, y: 2, w: 3, h: 1, rot: 0 },
      family: "other",
    },
  ],
  info: {},
  map: {
    origin: { lat: 0, lng: 0 },
    center: { lat: 0, lng: 0 },
    zoom: 18,
    heading: 0,
    image: { src: SRC, widthPx: 2000, heightPx: 1500, mpp: 0.05 },
    blank: false,
  },
};

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel);
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

beforeEach(() => {
  onChange.mockReset();
  h.load.mockReset().mockResolvedValue({ ok: true, data });
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: (now: number) => void) =>
    setTimeout(() => cb(performance.now()), 0),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 600,
    height: 500,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 600,
    bottom: 500,
    toJSON() {},
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openMap() {
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(ObjectPicker, {
          gardenId: "g1",
          value: null,
          onChange,
          id: "pick",
        }),
      }),
    ),
  );
  await act(async () => q<HTMLButtonElement>("#pick")!.click());
  await flush();
  const pickOnMap = [...document.body.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(en.objectPicker.pickOnMap),
  )!;
  await act(async () => pickOnMap.click());
  await flush();
}

describe("ObjectPicker on an image garden", () => {
  it("shows the image with the objects on it", async () => {
    await openMap();
    const map = q('[data-testid="object-picker-map"]')!;
    expect(map.querySelector('[data-testid="image-background"]')!.getAttribute("src")).toBe(SRC);
    expect(map.querySelector('[data-gj-object="t1"]')).not.toBeNull();
    expect(map.querySelector('[data-gj-object="b1"]')).not.toBeNull();
  });

  it("a garden that began on the old map has no picture: objects on a plain plan, no failure notice", async () => {
    h.load.mockResolvedValue({
      ok: true,
      data: {
        ...data,
        map: { ...data.map!, image: { ...data.map!.image, src: null }, blank: true },
      },
    });
    await openMap();
    const map = q('[data-testid="object-picker-map"]')!;
    expect(map.querySelector('[data-testid="image-background"]')).toBeNull();
    expect(map.querySelector('[role="alert"]')).toBeNull();
    expect(map.querySelector('[data-gj-object="t1"]')).not.toBeNull();
    await act(async () => q<HTMLButtonElement>('button[data-gj-object="t1"]')!.click());
    expect(onChange).toHaveBeenCalledWith("t1");
  });

  it("picking a point on the image chooses the object", async () => {
    await openMap();
    await act(async () => q<HTMLButtonElement>('button[data-gj-object="t1"]')!.click());
    expect(onChange).toHaveBeenCalledWith("t1");
  });

  it("picking an area by tapping the image chooses it after the double-tap window", async () => {
    await openMap();
    const surface = q<HTMLElement>('[data-testid="image-viewport"]')!;
    // Local (3.5, 2.5) under the fitted camera (a tap anywhere is hit-tested in metres).
    const cam = (await import("@/lib/plan/image-camera")).createImageCamera({
      spec: { size: { widthPx: 2000, heightPx: 1500 }, mpp: 0.05 },
    });
    cam.setViewport(600, 500);
    const { localToScreen, objectTransform } = await import("@/lib/plan/object-layer");
    const { IMAGE_GARDEN_ORIGIN } = await import("@/lib/image-plan");
    const p = localToScreen(objectTransform(cam.objectCamera()!, IMAGE_GARDEN_ORIGIN), 3.5, 2.5);
    for (const [type, t] of [
      ["pointerdown", 100],
      ["pointerup", 140],
    ] as const) {
      const e = new MouseEvent(type, { clientX: p.x, clientY: p.y, button: 0, bubbles: true });
      Object.defineProperties(e, {
        pointerId: { value: 1 },
        pointerType: { value: "touch" },
        timeStamp: { value: t },
      });
      act(() => {
        surface.dispatchEvent(e);
      });
    }
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    expect(onChange).toHaveBeenCalledWith("b1");
  });
});
