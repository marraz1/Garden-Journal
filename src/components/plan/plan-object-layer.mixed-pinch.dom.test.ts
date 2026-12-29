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

// #253: a pinch zooms however the two fingers land (point/surface mix), and never taps.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const objects: PlanObject[] = [
  { id: "t", kind: "tree", name: "T", family: null, geometry: { type: "point", x: 0, y: 0 } },
  { id: "u", kind: "tree", name: "U", family: null, geometry: { type: "point", x: 3, y: 0 } },
];
let container: HTMLDivElement;
let root: Root;
const holder = { camera: null as unknown as ImageCamera };
const onSelect = vi.fn();
const onClear = vi.fn();

beforeEach(() => {
  onSelect.mockClear();
  onClear.mockClear();
  vi.useFakeTimers();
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Module-level so the component body stays pure for the react-hooks lint rules.
function remember(c: ImageCamera | null) {
  if (c) holder.camera = c;
}

/** The production composition (plan-shell.tsx): the layer is a SIBLING of the viewport, not inside it. */
let shown = objects;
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
            objects: shown,
            origin: IMAGE_GARDEN_ORIGIN,
            initialCamera: { center: IMAGE_GARDEN_ORIGIN, zoom: 20, heading: 0 },
            onSelect,
            onClearSelection: onClear,
          }),
        ),
    ),
  );
}

async function mount() {
  shown = objects;
  await render();
  act(() => holder.camera.zoomAround(1.5, { x: 400, y: 300 })); // room to pan
}

async function render() {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Harness),
      }),
    );
  });
}

const buttons = () => [...container.querySelectorAll("[data-gj-object]")];
const surface = () => container.querySelector('[data-testid="image-viewport"]')!;

function pointer(
  el: Element,
  type: string,
  id: number,
  x: number,
  y: number,
  pointerType = "touch",
) {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: pointerType },
    timeStamp: { value: 1000 },
  });
  act(() => {
    el.dispatchEvent(e);
  });
}

const zoom = () => holder.camera.getZoom()!;
const tapSettle = () => act(() => void vi.advanceTimersByTime(500));

describe("mixed pinch (#253)", () => {
  it("one finger on a point, one on empty map: zooms", async () => {
    await mount();
    const z0 = zoom();
    pointer(buttons()[0], "pointerdown", 1, 380, 300);
    pointer(surface(), "pointerdown", 2, 600, 300);
    pointer(buttons()[0], "pointermove", 1, 330, 300);
    pointer(surface(), "pointermove", 2, 650, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("the same with the surface finger first", async () => {
    await mount();
    const z0 = zoom();
    pointer(surface(), "pointerdown", 2, 600, 300);
    pointer(buttons()[0], "pointerdown", 1, 380, 300);
    pointer(surface(), "pointermove", 2, 650, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("both on empty map: zooms", async () => {
    await mount();
    const z0 = zoom();
    pointer(surface(), "pointerdown", 1, 300, 300);
    pointer(surface(), "pointerdown", 2, 500, 300);
    pointer(surface(), "pointermove", 2, 600, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("both on the same point: zooms", async () => {
    await mount();
    const z0 = zoom();
    pointer(buttons()[0], "pointerdown", 1, 380, 300);
    pointer(buttons()[0], "pointerdown", 2, 420, 300);
    pointer(buttons()[0], "pointermove", 2, 520, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("on two different points: zooms", async () => {
    await mount();
    const z0 = zoom();
    pointer(buttons()[0], "pointerdown", 1, 380, 300);
    pointer(buttons()[1], "pointerdown", 2, 520, 300);
    pointer(buttons()[1], "pointermove", 2, 600, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("a finger that left leaves the other one still: it does not jump or tap", async () => {
    await mount();
    pointer(buttons()[0], "pointerdown", 1, 380, 300);
    pointer(surface(), "pointerdown", 2, 600, 300);
    pointer(surface(), "pointermove", 2, 650, 300);
    pointer(surface(), "pointerup", 2, 650, 300);
    const x0 = holder.camera.getState().cx;
    pointer(buttons()[0], "pointermove", 1, 380, 301);
    expect(holder.camera.getState().cx).toBe(x0);
  });
});

describe("a pinch never selects (#253)", () => {
  async function pinchThenLift(order: "surfaceFirst" | "pointFirst", moveFinger: "point" | "none") {
    await mount();
    const btn = buttons()[0];
    pointer(surface(), "pointerdown", 2, 600, 300); // the still finger
    pointer(btn, "pointerdown", 1, 380, 300);
    if (moveFinger === "point") pointer(btn, "pointermove", 1, 300, 300);
    if (order === "surfaceFirst") {
      pointer(surface(), "pointerup", 2, 600, 300);
      pointer(btn, "pointerup", 1, 300, 300);
    } else {
      pointer(btn, "pointerup", 1, 300, 300);
      act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      pointer(surface(), "pointerup", 2, 600, 300);
    }
    tapSettle();
  }

  for (const order of ["surfaceFirst", "pointFirst"] as const) {
    for (const moveFinger of ["point", "none"] as const) {
      it(`still surface finger + point finger (${order}, moving: ${moveFinger})`, async () => {
        await pinchThenLift(order, moveFinger);
        expect(onSelect).not.toHaveBeenCalled();
        expect(onClear).not.toHaveBeenCalled();
      });
    }
  }

  it("the click after a mixed pinch on the point is swallowed", async () => {
    await mount();
    const btn = buttons()[0];
    pointer(surface(), "pointerdown", 2, 600, 300);
    pointer(btn, "pointerdown", 1, 380, 300);
    pointer(btn, "pointerup", 1, 380, 300);
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    pointer(surface(), "pointerup", 2, 600, 300);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("harness: a lone tap on empty map clears", async () => {
    await mount();
    pointer(surface(), "pointerdown", 6, 100, 100);
    pointer(surface(), "pointerup", 6, 100, 100);
    tapSettle();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("afterwards a plain tap on a point and on the map work again", async () => {
    await mount();
    await pinchThenLift("surfaceFirst", "point");
    act(() => void vi.advanceTimersByTime(10));
    const btn = buttons()[0];
    pointer(btn, "pointerdown", 5, 400, 300);
    pointer(btn, "pointerup", 5, 400, 300);
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSelect).toHaveBeenCalledWith("t");
    pointer(surface(), "pointerdown", 6, 100, 100);
    pointer(surface(), "pointerup", 6, 100, 100);
    tapSettle();
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("a pointer that never ends cannot turn later drags into pinches (#253 D2)", () => {
  /** A one-finger drag on empty map must pan, not pinch. */
  function expectPan(type: string, id: number, x0: number) {
    const s0 = holder.camera.getState();
    const z0 = zoom();
    pointer(surface(), "pointerdown", id, x0, 300, type);
    pointer(surface(), "pointermove", id, x0 - 20, 300, type);
    pointer(surface(), "pointermove", id, x0 - 80, 300, type);
    pointer(surface(), "pointerup", id, x0 - 80, 300, type);
    expect(zoom()).toBe(z0);
    expect(holder.camera.getState().cx).not.toBe(s0.cx);
  }

  it("a point button that unmounts mid-gesture releases its finger", async () => {
    await mount();
    pointer(buttons()[0], "pointerdown", 21, 380, 300);
    shown = [objects[1]];
    await render();
    expect(buttons()).toHaveLength(1);
    expectPan("touch", 22, 600);
  });

  it("a finger whose up never arrives expires", async () => {
    await mount();
    pointer(surface(), "pointerdown", 31, 100, 100);
    act(() => void vi.advanceTimersByTime(11_000));
    expectPan("touch", 32, 600);
  });

  it("a finger that is merely slow does not expire (a held two-finger pinch still works)", async () => {
    await mount();
    const z0 = zoom();
    pointer(surface(), "pointerdown", 41, 300, 300);
    act(() => void vi.advanceTimersByTime(3_000));
    pointer(buttons()[0], "pointerdown", 42, 420, 300);
    pointer(buttons()[0], "pointermove", 42, 520, 300);
    expect(zoom()).toBeGreaterThan(z0);
  });

  it("a mouse press drops stale touch pointers: a mouse cannot pinch", async () => {
    await mount();
    pointer(buttons()[0], "pointerdown", 51, 380, 300);
    expectPan("mouse", 1, 600);
  });

  it("a repeated pointerId replaces its stale entry and starts a fresh gesture (a tap taps)", async () => {
    await mount();
    pointer(surface(), "pointerdown", 61, 100, 100);
    pointer(surface(), "pointerdown", 62, 200, 100); // multi: this gesture is no tap
    pointer(surface(), "pointerup", 62, 200, 100);
    pointer(surface(), "pointerdown", 61, 100, 100); // 61 is back without having ended
    pointer(surface(), "pointerup", 61, 100, 100);
    tapSettle();
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
