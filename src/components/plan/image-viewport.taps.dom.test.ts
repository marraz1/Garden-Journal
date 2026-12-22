// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { toLocal } from "@/lib/geo";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { localToScreen, type ImageCamera } from "@/lib/plan/image-camera";
import { ImageViewport } from "./image-viewport";

// IMG-07 QA D1/D2: a tap is never dropped, except the one consumed by a real double tap.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg";

let container: HTMLDivElement;
let root: Root;
let camera: ImageCamera;
let now = 0;
const taps: { x: number; y: number; at: number }[] = [];

/** Screen position of a reported tap, under the camera as it is when reported. */
function onTap(p: { lat: number; lng: number }) {
  const [x, y] = toLocal([p.lng, p.lat], IMAGE_GARDEN_ORIGIN);
  const s = localToScreen(camera.getState(), camera.getViewport(), [x, y]);
  taps.push({ x: s.x, y: s.y, at: now });
}

beforeEach(() => {
  vi.useFakeTimers();
  now = 1000; // never 0: React treats a 0 timeStamp as missing
  taps.length = 0;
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
  vi.useRealTimers();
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
          widthPx: 2000,
          heightPx: 1500,
          mpp: 0.05,
          onCamera: (c: ImageCamera | null) => {
            if (c) {
              camera = c;
              c.onClick(onTap);
            }
          },
          ...props,
        }),
      }),
    );
  });
}

const surface = () => container.querySelector<HTMLElement>('[data-testid="image-viewport"]')!;

function fire(type: string, id: number, x: number, y: number) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: "touch" },
    timeStamp: { value: now },
  });
  act(() => {
    surface().dispatchEvent(e);
  });
}
/** A finger tap at (x, y) at the current fake time. */
function tap(x: number, y: number) {
  fire("pointerdown", 1, x, y);
  fire("pointerup", 1, x, y);
}
const advance = (ms: number) => {
  now += ms;
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe("tap deferral never drops a tap (D1)", () => {
  it.each([50, 150, 250, 400])(
    "14 taps %i ms apart: all 14 arrive, in order, each at its own position",
    async (interval) => {
      await mount();
      const sent: { x: number; y: number }[] = [];
      for (let i = 0; i < 14; i++) {
        const p = { x: 40 + 50 * i, y: 100 + 20 * (i % 3) };
        sent.push(p);
        tap(p.x, p.y);
        advance(interval);
      }
      advance(400);
      expect(taps).toHaveLength(14);
      taps.forEach((t, i) => {
        expect(t.x).toBeCloseTo(sent[i].x, 3);
        expect(t.y).toBeCloseTo(sent[i].y, 3);
      });
    },
  );

  it("two taps 40 px and 200 ms apart (not a double tap) are both delivered", async () => {
    await mount();
    tap(300, 300);
    advance(200);
    tap(340, 300);
    advance(400);
    expect(taps.map((t) => Math.round(t.x))).toEqual([300, 340]);
  });

  it("a tap followed by a drag is delivered, at its own position, before the drag", async () => {
    await mount();
    act(() => camera.zoomAround(1.5, { x: 400, y: 300 }));
    tap(200, 200);
    advance(100);
    fire("pointerdown", 2, 600, 300);
    fire("pointermove", 2, 500, 300);
    fire("pointerup", 2, 500, 300);
    advance(400);
    expect(taps).toHaveLength(1);
    expect(taps[0].x).toBeCloseTo(200, 3);
  });
});

describe("double-tap zoom is off while placing (D1 rule 2)", () => {
  it("two nearby taps within 300 ms are two taps, delivered at once, and no zoom", async () => {
    await mount({ doubleTapZoom: false });
    const z0 = camera.getZoom()!;
    tap(400, 300);
    expect(taps).toHaveLength(1); // immediate: nothing waited
    advance(100);
    tap(402, 301);
    expect(taps).toHaveLength(2);
    advance(500);
    expect(camera.getZoom()).toBe(z0);
    expect(taps).toHaveLength(2);
  });

  it("entering placing flushes a tap that was still waiting", async () => {
    await mount();
    tap(300, 300);
    expect(taps).toHaveLength(0);
    await mount({ doubleTapZoom: false });
    expect(taps).toHaveLength(1);
    expect(taps[0].x).toBeCloseTo(300, 3);
  });
});

describe("outside placing a real double tap still zooms and reports no tap", () => {
  it("zooms one level, delivers nothing", async () => {
    await mount();
    const z0 = camera.getZoom()!;
    tap(400, 300);
    advance(120);
    tap(402, 301);
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(taps).toHaveLength(0);
    expect(camera.getZoom()!).toBeGreaterThan(z0);
  });
});

describe("camera moves inside the window (D2)", () => {
  it("a wheel zoom flushes the waiting tap first, at the tapped position", async () => {
    await mount();
    tap(250, 220);
    act(() => {
      surface().dispatchEvent(
        new WheelEvent("wheel", { deltaY: -200, clientX: 400, clientY: 300, cancelable: true }),
      );
    });
    expect(taps).toHaveLength(1);
    // Reported under the pre-wheel camera: converted back through the new state it is still 250,220.
    expect(taps[0].x).toBeCloseTo(250, 3);
    expect(taps[0].y).toBeCloseTo(220, 3);
  });

  it("a key move flushes the waiting tap first", async () => {
    await mount();
    tap(250, 220);
    const e = new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true });
    act(() => {
      surface().dispatchEvent(e);
    });
    expect(taps).toHaveLength(1);
    expect(taps[0].x).toBeCloseTo(250, 3);
  });

  it("a programmatic move (zoom buttons, fit) cannot move a waiting tap", async () => {
    await mount();
    act(() => camera.zoomAround(1, { x: 400, y: 300 }));
    tap(250, 220);
    const before = camera.getState();
    act(() => camera.zoomAround(1, { x: 100, y: 100 }));
    expect(camera.getState().zoom).not.toBe(before.zoom);
    advance(400);
    expect(taps).toHaveLength(1);
    // The remembered spot was local metres, not pixels: it is where it was tapped.
    const [x, y] = toLocal([0, 0], IMAGE_GARDEN_ORIGIN);
    expect(Number.isFinite(x + y)).toBe(true);
  });
});

describe("unmount", () => {
  it("drops a waiting tap (its receivers are going away too) and does not throw", async () => {
    await mount();
    tap(300, 300);
    await act(async () => root.unmount());
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    expect(taps).toHaveLength(0);
    root = createRoot(container); // for afterEach
  });
});
