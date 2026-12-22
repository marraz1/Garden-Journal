// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import type { ImageCamera } from "@/lib/plan/image-camera";
import { localToScreen, objectTransform } from "@/lib/plan/object-layer";
import { ImageViewport } from "./image-viewport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg";
const W = 2000;
const H = 1500;
const MPP = 0.05;

let container: HTMLDivElement;
let root: Root;
let camera: ImageCamera | null = null;

beforeEach(() => {
  camera = null;
  vi.stubGlobal("ResizeObserver", undefined);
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

async function mount(props: Partial<Parameters<typeof ImageViewport>[0]> = {}) {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(ImageViewport, {
          src: SRC,
          widthPx: W,
          heightPx: H,
          mpp: MPP,
          onCamera: (c: ImageCamera | null) => {
            if (c) camera = c;
          },
          ...props,
        }),
      }),
    );
  });
}

const surface = () => container.querySelector<HTMLElement>('[data-testid="image-viewport"]')!;
const img = () => container.querySelector<HTMLImageElement>('[data-testid="image-background"]')!;
const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name)!;

function key(el: Element, k: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(e);
  });
  return e;
}

function pointer(
  el: Element,
  type: string,
  id: number,
  x: number,
  y: number,
  ts = 0,
  opts: { pointerType?: string; button?: number } = {},
) {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: opts.button ?? 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: opts.pointerType ?? "touch" },
    timeStamp: { value: ts },
  });
  act(() => {
    el.dispatchEvent(e);
  });
}

/** A tap is reported once the double-tap window (300 ms) has passed without a second one. */
const tapSettled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });

describe("ImageViewport", () => {
  it("renders a decorative <img> from the given src, fitted on load", async () => {
    await mount();
    expect(img().getAttribute("alt")).toBe("");
    expect(img().getAttribute("src")).toBe(SRC);
    expect(img().style.width).toBe(`${W}px`);
    expect(img().style.visibility).toBe("visible");
    expect(img().style.transform).toMatch(/^matrix\(/);
    expect(camera!.getZoom()).toBeCloseTo(camera!.getState().zoom);
  });

  it("AC1: the drawn <img> matrix is widthPx * mpp * scale wide and matches the object transform", async () => {
    await mount();
    const nums = img()
      .style.transform.match(/-?[\d.]+(?:e-?\d+)?/g)!
      .map(Number);
    const [scale, , , , tx, ty] = nums;
    const t = objectTransform(camera!.objectCamera()!, IMAGE_GARDEN_ORIGIN);
    expect(W * scale).toBeCloseTo(W * MPP * t.s, 3);
    // Local (0,0) is the image centre.
    const o = localToScreen(t, 0, 0);
    expect(scale * (W / 2) + tx).toBeCloseTo(o.x, 2);
    expect(scale * (H / 2) + ty).toBeCloseTo(o.y, 2);
  });

  it("AC2: the <img> follows the camera when the camera moves", async () => {
    await mount();
    const before = img().style.transform;
    act(() => camera!.dragBy(40, 10));
    expect(img().style.transform).not.toBe(before);
  });

  it("AC2: pointer drag pans, a still tap reports a click", async () => {
    await mount();
    const clicks = vi.fn();
    camera!.onClick(clicks);
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 })); // room to pan
    const x0 = camera!.getState().cx;
    pointer(surface(), "pointerdown", 1, 400, 300);
    pointer(surface(), "pointermove", 1, 380, 300);
    pointer(surface(), "pointermove", 1, 300, 300);
    pointer(surface(), "pointerup", 1, 300, 300);
    expect(camera!.getState().cx).toBeGreaterThan(x0); // dragged left => view east
    expect(clicks).not.toHaveBeenCalled(); // a drag is not a tap

    pointer(surface(), "pointerdown", 2, 200, 200);
    pointer(surface(), "pointerup", 2, 200, 200);
    await tapSettled();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("IMG-07: a double tap zooms and reports no tap (the tap waits out the double-tap window)", async () => {
    await mount();
    const clicks = vi.fn();
    camera!.onClick(clicks);
    pointer(surface(), "pointerdown", 1, 400, 300, 1000);
    pointer(surface(), "pointerup", 1, 400, 300, 1030);
    expect(clicks).not.toHaveBeenCalled(); // deferred, not fired before the zoom
    pointer(surface(), "pointerdown", 2, 402, 301, 1150);
    pointer(surface(), "pointerup", 2, 402, 301, 1180);
    await tapSettled();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("IMG-07: a tap that is followed by a drag is still delivered (flushed before the drag)", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const clicks = vi.fn();
    camera!.onClick(clicks);
    pointer(surface(), "pointerdown", 1, 400, 300, 1000);
    pointer(surface(), "pointerup", 1, 400, 300, 1030);
    pointer(surface(), "pointerdown", 2, 600, 300, 1100);
    pointer(surface(), "pointermove", 2, 500, 300, 1110);
    pointer(surface(), "pointerup", 2, 500, 300, 1120);
    await tapSettled();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("IMG-07: no src (it did not normalise) shows the failure state and no <img>", async () => {
    await mount({ src: null });
    expect(img()).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(en.planShell.imageFailed);
  });

  it("IMG-07: backgroundHidden hides the image and veil but keeps the camera working", async () => {
    await mount({ backgroundHidden: true });
    expect(img().style.display).toBe("none");
    expect(container.querySelector('[data-testid="map-veil"]')).toBeNull();
    const z0 = camera!.getZoom()!;
    act(() => camera!.zoomAround(1, { x: 400, y: 300 }));
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
  });

  it("AC2: two pointers pinch-zoom", async () => {
    await mount();
    const z0 = camera!.getZoom()!;
    pointer(surface(), "pointerdown", 1, 350, 300);
    pointer(surface(), "pointerdown", 2, 450, 300);
    pointer(surface(), "pointermove", 1, 300, 300);
    pointer(surface(), "pointermove", 2, 500, 300);
    pointer(surface(), "pointerup", 1, 300, 300);
    pointer(surface(), "pointerup", 2, 500, 300);
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
  });

  it("double-tap zooms in one level", async () => {
    await mount({});
    const z0 = camera!.getZoom()!;
    pointer(surface(), "pointerdown", 1, 400, 300, 1000);
    pointer(surface(), "pointerup", 1, 400, 300, 1000);
    pointer(surface(), "pointerdown", 2, 402, 301, 1150);
    pointer(surface(), "pointerup", 2, 402, 301, 1150);
    // No rAF in this env's camera? jsdom has one; reduced motion is off, so wait a frame budget.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(camera!.getZoom()! - z0).toBeCloseTo(1, 3);
  });

  it("wheel zooms and the handler is non-passive (preventDefault works)", async () => {
    await mount();
    const z0 = camera!.getZoom()!;
    const e = new WheelEvent("wheel", {
      deltaY: -100,
      clientX: 400,
      clientY: 300,
      cancelable: true,
    });
    act(() => {
      surface().dispatchEvent(e);
    });
    expect(e.defaultPrevented).toBe(true);
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
  });

  it("AC3: zoom stays inside the camera's clamp under repeated + presses", async () => {
    await mount();
    for (let i = 0; i < 60; i++) act(() => button("Zoom in").click());
    expect(camera!.getZoom()!).toBeLessThanOrEqual(camera!.maxZoom + 1e-9);
    for (let i = 0; i < 60; i++) act(() => button("Zoom out").click());
    expect(camera!.getZoom()!).toBeGreaterThanOrEqual(camera!.minZoom - 1e-9);
  });

  it("AC4: arrow keys pan, +/- zoom, 0 fits, only when the surface itself has focus", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const x0 = camera!.getState().cx;
    expect(key(surface(), "ArrowRight").defaultPrevented).toBe(true);
    expect(camera!.getState().cx).toBeGreaterThan(x0);
    const z1 = camera!.getZoom()!;
    key(surface(), "-");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(camera!.getZoom()!).toBeLessThan(z1);
    key(surface(), "0");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(camera!.getState().cx).toBeCloseTo(0, 9);
    // A key from a focusable child must be left to that child.
    const child = document.createElement("button");
    surface().appendChild(child);
    const before = camera!.getState();
    expect(key(child, "ArrowLeft").defaultPrevented).toBe(false);
    expect(camera!.getState()).toEqual(before);
    // Unrelated keys keep their default behaviour (Tab must still move focus).
    expect(key(surface(), "Tab").defaultPrevented).toBe(false);
  });

  it("AC4: the surface is focusable, labelled and described; touch-action is none", async () => {
    await mount();
    expect(surface().tabIndex).toBe(0);
    expect(surface().getAttribute("aria-label")).toBe("Garden image");
    const hint = container.querySelector(
      `#${CSS.escape(surface().getAttribute("aria-describedby")!)}`,
    );
    expect(hint?.textContent).toMatch(/Arrow keys/);
    expect(surface().style.touchAction).toBe("none");
    expect(surface().className).toContain("focus-visible:ring");
  });

  it("AC4: every control is a labelled 44px (size-11) button, locate is hidden", async () => {
    await mount();
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-label")).sort()).toEqual(
      ["Fit image to screen", "Zoom in", "Zoom out"].sort(),
    );
    for (const b of buttons) {
      expect(b.className).toContain("size-11");
      expect(b.className).toContain("focus-visible:ring");
      expect(b.tagName).toBe("BUTTON"); // reachable by Tab, no tabindex games
      expect(b.getAttribute("tabindex")).toBeNull();
    }
    expect(container.querySelector('[aria-label="My location"]')).toBeNull();
  });

  it("showControls=false hides the buttons", async () => {
    await mount({ showControls: false });
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("AC4: with prefers-reduced-motion a +/- press jumps at once; otherwise it animates", async () => {
    const raf = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", raf);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
      addEventListener() {},
      removeEventListener() {},
    }));
    await mount();
    const z0 = camera!.getZoom()!;
    act(() => button("Zoom in").click());
    expect(raf).not.toHaveBeenCalled();
    expect(camera!.getZoom()!).toBeGreaterThan(z0 + 0.5);

    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    act(() => button("Zoom in").click());
    expect(raf).toHaveBeenCalled();
  });

  it("AC5: veil strength drives the veil opacity; undefined defers to the theme CSS variable", async () => {
    await mount({ veil: 80 });
    const veil = () => container.querySelector<HTMLElement>('[data-testid="map-veil"]')!;
    expect(veil().style.opacity).toBe("0.8");
    expect(veil().className).toContain("bg-background"); // same token the AA object contrast is measured against
    expect(veil().style.maskImage).toBe(""); // no Google attribution to keep clear
    await mount({ veil: 10 });
    expect(veil().style.opacity).toBe("0.1");
    await mount({ veil: undefined });
    expect(veil().style.opacity).toBe("");
    expect(veil().className).toContain("opacity-(--map-veil)");
  });

  it("renders children above the veil and passes them the camera", async () => {
    await mount({
      children: (c: ImageCamera) =>
        createElement("i", { "data-testid": "kid", "data-zoom": String(c.getZoom()) }),
    });
    expect(container.querySelector('[data-testid="kid"]')).not.toBeNull();
  });

  it("shows an alert when the image fails to load", async () => {
    await mount();
    act(() => {
      img().dispatchEvent(new Event("error"));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/could not be loaded/);
  });

  it("ignores Ctrl/Alt/Meta + arrow so browser and OS shortcuts keep working", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const before = camera!.getState();
    for (const mod of ["ctrlKey", "altKey", "metaKey"] as const) {
      expect(key(surface(), "ArrowRight", { [mod]: true }).defaultPrevented).toBe(false);
    }
    expect(camera!.getState()).toEqual(before);
  });

  it("ignores the right and middle mouse buttons", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const before = camera!.getState();
    const clicks = vi.fn();
    camera!.onClick(clicks);
    for (const button of [1, 2]) {
      pointer(surface(), "pointerdown", 1, 400, 300, 0, { pointerType: "mouse", button });
      pointer(surface(), "pointermove", 1, 100, 100, 0, { pointerType: "mouse", button });
      pointer(surface(), "pointerup", 1, 100, 100, 0, { pointerType: "mouse", button });
    }
    expect(camera!.getState()).toEqual(before);
    expect(clicks).not.toHaveBeenCalled();
    // The left button still works.
    pointer(surface(), "pointerdown", 1, 400, 300, 0, { pointerType: "mouse" });
    pointer(surface(), "pointerup", 1, 400, 300, 0, { pointerType: "mouse" });
    await tapSettled();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("pointercancel and lostpointercapture end the gesture without a tap (R3)", async () => {
    await mount();
    const clicks = vi.fn();
    camera!.onClick(clicks);
    for (const end of ["pointercancel", "lostpointercapture"]) {
      pointer(surface(), "pointerdown", 1, 400, 300);
      pointer(surface(), end, 1, 400, 300);
      // A stray pointerup afterwards must not resurrect the tap.
      pointer(surface(), "pointerup", 1, 400, 300);
    }
    expect(clicks).not.toHaveBeenCalled();
    // The tracker was cleared: a fresh tap works.
    pointer(surface(), "pointerdown", 2, 400, 300);
    pointer(surface(), "pointerup", 2, 400, 300);
    await tapSettled();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("lostpointercapture mid-drag stops the drag", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    pointer(surface(), "pointerdown", 1, 400, 300);
    pointer(surface(), "pointermove", 1, 300, 300);
    pointer(surface(), "lostpointercapture", 1, 300, 300);
    const after = camera!.getState();
    pointer(surface(), "pointermove", 1, 100, 100);
    expect(camera!.getState()).toEqual(after);
  });

  it("lifting one finger of a pinch leaves a drag with no jump and no tap", async () => {
    await mount();
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const clicks = vi.fn();
    camera!.onClick(clicks);
    pointer(surface(), "pointerdown", 1, 350, 300);
    pointer(surface(), "pointerdown", 2, 450, 300);
    pointer(surface(), "pointermove", 2, 470, 300);
    pointer(surface(), "pointerup", 1, 350, 300);
    const settled = camera!.getState();
    // A 1px move of the remaining finger must move the view by ~1px, not by the pinch history.
    pointer(surface(), "pointermove", 2, 471, 300);
    const s = camera!.getState();
    const px = (settled.cx - s.cx) * (camera!.getMatrix()!.scale / MPP);
    expect(Math.abs(px - 1)).toBeLessThan(1e-6);
    pointer(surface(), "pointerup", 2, 471, 300);
    expect(clicks).not.toHaveBeenCalled();
  });

  it("releases pointer capture when the pointer ends", async () => {
    const release = vi
      .spyOn(HTMLElement.prototype, "releasePointerCapture")
      .mockImplementation(() => {});
    const set = vi.spyOn(HTMLElement.prototype, "setPointerCapture").mockImplementation(() => {});
    await mount();
    pointer(surface(), "pointerdown", 7, 400, 300);
    expect(set).toHaveBeenCalledWith(7);
    pointer(surface(), "pointerup", 7, 400, 300);
    expect(release).toHaveBeenCalledWith(7);
  });

  it("survives a pointer that is already gone when capture is attempted", async () => {
    vi.spyOn(HTMLElement.prototype, "setPointerCapture").mockImplementation(() => {
      throw new DOMException("gone", "NotFoundError");
    });
    await mount();
    expect(() => pointer(surface(), "pointerdown", 1, 400, 300)).not.toThrow();
  });

  it("hands the camera out and takes it back with null on unmount", async () => {
    const onCamera = vi.fn();
    await mount({ onCamera });
    expect(onCamera).toHaveBeenLastCalledWith(expect.objectContaining({ spec: expect.anything() }));
    await act(async () => root.unmount());
    expect(onCamera).toHaveBeenLastCalledWith(null);
    root = createRoot(container); // afterEach unmounts again
  });

  it("observes the box with ResizeObserver, re-fits on a resize, and disconnects on unmount", async () => {
    const disconnect = vi.fn();
    let notify: () => void = () => {};
    class RO {
      constructor(cb: () => void) {
        notify = cb;
      }
      observe() {}
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", RO);
    await mount();
    const z0 = camera!.getZoom()!;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      width: 1600,
      height: 1200,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1600,
      bottom: 1200,
      toJSON() {},
    });
    act(() => notify());
    expect(camera!.getViewport()).toEqual({ width: 1600, height: 1200 });
    expect(camera!.getZoom()!).toBeGreaterThanOrEqual(z0);
    await act(async () => root.unmount());
    expect(disconnect).toHaveBeenCalled();
    root = createRoot(container);
  });

  it("removes its wheel listener on unmount", async () => {
    const remove = vi.spyOn(HTMLElement.prototype, "removeEventListener");
    await mount();
    await act(async () => root.unmount());
    expect(remove.mock.calls.some(([type]) => type === "wheel")).toBe(true);
    root = createRoot(container);
  });

  it("D2: two quick presses on + from the real button reach two levels", async () => {
    const raf = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", raf);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    await mount();
    const z0 = camera!.getZoom()!;
    act(() => button("Zoom in").click());
    act(() => button("Zoom in").click());
    expect(camera!.getTargetZoom()).toBeCloseTo(Math.round(z0) + 2, 9);
  });
});
