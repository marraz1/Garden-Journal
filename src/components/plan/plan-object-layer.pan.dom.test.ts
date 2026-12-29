// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import type { ImageCamera } from "@/lib/plan/image-camera";
import type { PlanObject } from "@/lib/plan/object-layer";
import { ImageViewport } from "./image-viewport";
import { PlanLayerContext } from "./plan-layer-context";
import { PlanObjectLayer } from "./plan-object-layer";

// #241: a drag that STARTS on a point pans the map; a still tap on it selects it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const objects: PlanObject[] = [
  { id: "t", kind: "tree", name: "T", family: null, geometry: { type: "point", x: 0, y: 0 } },
];
let container: HTMLDivElement;
let root: Root;
const holder = { camera: null as unknown as ImageCamera };
const onSelect = vi.fn();

beforeEach(() => {
  onSelect.mockClear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 800,
    height: 600,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 800,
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

// Module-level so the component body stays pure for the react-hooks lint rules.
function remember(c: ImageCamera | null) {
  if (c) holder.camera = c;
}

/** The production composition (plan-shell.tsx): the layer is a SIBLING of the viewport, not inside it. */
function Harness() {
  const [cam, setCam] = useState<ImageCamera | null>(null);
  return createElement(
    "div",
    { className: "relative size-full overflow-hidden" },
    createElement(ImageViewport, {
      src: "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg",
      widthPx: 2000,
      heightPx: 1500,
      mpp: 0.05,
      onCamera: (c: ImageCamera | null) => {
        remember(c);
        setCam(c);
      },
      showControls: false,
    }),
    createElement(
      "div",
      { className: "pointer-events-none absolute inset-0 z-10" },
      cam &&
        createElement(
          PlanLayerContext.Provider,
          { value: { map: cam, showNames: false, visibleKinds: null } },
          createElement(PlanObjectLayer, {
            objects,
            origin: IMAGE_GARDEN_ORIGIN,
            initialCamera: { center: IMAGE_GARDEN_ORIGIN, zoom: 20, heading: 0 },
            onSelect,
          }),
        ),
    ),
  );
}

async function mount() {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Harness),
      }),
    );
  });
  act(() => holder.camera.zoomAround(1.5, { x: 400, y: 300 })); // room to pan
}

const pointBtn = () => container.querySelector("[data-gj-object]")!;

function pointer(el: Element, type: string, id: number, x: number, y: number) {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: "touch" },
    timeStamp: { value: 1000 },
  });
  act(() => {
    el.dispatchEvent(e);
  });
}

describe("drag starting on a point (#241)", () => {
  it("the point is NOT inside the viewport surface (so its events need forwarding)", async () => {
    await mount();
    const surface = container.querySelector('[data-testid="image-viewport"]')!;
    expect(surface.contains(pointBtn())).toBe(false);
  });

  it("pans the camera and does not select", async () => {
    await mount();
    const x0 = holder.camera.getState().cx;
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 400, 300);
    pointer(btn, "pointermove", 1, 380, 300);
    pointer(btn, "pointermove", 1, 300, 300);
    pointer(btn, "pointerup", 1, 300, 300);
    expect(holder.camera.getState().cx).toBeGreaterThan(x0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a pinch with one finger on the point still zooms", async () => {
    await mount();
    const z0 = holder.camera.getZoom()!;
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 380, 300);
    pointer(btn, "pointerdown", 2, 420, 300);
    pointer(btn, "pointermove", 2, 520, 300);
    pointer(btn, "pointerup", 2, 520, 300);
    pointer(btn, "pointerup", 1, 380, 300);
    expect(holder.camera.getZoom()!).toBeGreaterThan(z0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a drag ending in a click on the point does not select", async () => {
    await mount();
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 400, 300);
    pointer(btn, "pointermove", 1, 300, 300);
    pointer(btn, "pointerup", 1, 300, 300);
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a press that stays inside the slop is a tap, not a pan", async () => {
    await mount();
    const x0 = holder.camera.getState().cx;
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 400, 300);
    pointer(btn, "pointermove", 1, 403, 300);
    pointer(btn, "pointerup", 1, 403, 300);
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(holder.camera.getState().cx).toBe(x0);
    expect(onSelect).toHaveBeenCalledWith("t");
  });

  it("two fingers, both on points, zoom", async () => {
    await mount();
    const z0 = holder.camera.getZoom()!;
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 380, 300);
    pointer(btn, "pointerdown", 2, 420, 300);
    pointer(btn, "pointermove", 1, 330, 300);
    pointer(btn, "pointermove", 2, 470, 300);
    expect(holder.camera.getZoom()!).toBeGreaterThan(z0);
  });

  it("a press on an edit handle (which stops pointerdown) never pans", async () => {
    await mount();
    const handle = document.createElement("button");
    handle.addEventListener("pointerdown", (e) => e.stopPropagation());
    container.querySelector('[data-testid="plan-object-layer"]')!.appendChild(handle);
    const x0 = holder.camera.getState().cx;
    pointer(handle, "pointerdown", 1, 400, 300);
    pointer(handle, "pointermove", 1, 300, 300);
    pointer(handle, "pointerup", 1, 300, 300);
    expect(holder.camera.getState().cx).toBe(x0);
  });

  it("a still tap on it selects it", async () => {
    await mount();
    const btn = pointBtn();
    pointer(btn, "pointerdown", 1, 400, 300);
    pointer(btn, "pointerup", 1, 400, 300);
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("t");
  });
});
