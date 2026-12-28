// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { toLngLat, toLocal } from "@/lib/geo";
import { scaleForZoom, zoomForScale } from "@/lib/plan/image-camera";
import type { PlanCamera } from "@/lib/plan/plan-camera";

const createObject = vi.fn();
vi.mock("@/actions/objects", () => ({
  createObject: (...a: unknown[]) => createObject(...a),
  createObjects: vi.fn(),
  deleteObject: vi.fn(),
  updateObject: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
      h("a", { href, ...rest }, children),
    useRouter: () => ({ push: vi.fn() }),
  };
});

import { PlanLayerContext } from "./plan-layer-context";
import { PlanModeContext, type PlanMode } from "./plan-mode-context";
import { PlanObjects } from "./plan-objects";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeRO {
  static all: FakeRO[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(public cb: () => void) {
    FakeRO.all.push(this);
  }
  observe(e: Element) {
    this.targets.push(e);
  }
  disconnect() {
    this.disconnected = true;
  }
}
/** Layout changed: every live observer is told. */
const fireResize = () =>
  act(async () => FakeRO.all.filter((o) => !o.disconnected).forEach((o) => o.cb()));

// A phone-sized layer (375 x 667) over a wide, short picture: 3 px per metre,
// 100 m x 30 m, so the picture covers only screen y 288..378 and the old start
// (30 % down the layer, y = 200) lay above it.
const SCALE = 3;
// Deliberately not centimetre-friendly: rounding to the nearest cm used to cross the edge.
const picture = { widthM: 100.0169, heightM: 30.0676 };
let layerH = 667;
let pic = picture;
let setModeOut: (m: PlanMode) => void = () => {};
/** Measured [top, bottom] of the draw chrome by test id; absent ids span the whole layer. */
let chromeRects: Record<string, [number, number]> = {};
/** Horizontal extent (left, right) per test id; the whole 375 px layer when absent. */
let chromeCols: Record<string, [number, number]> = {};
const camera = { center: { lat: 0, lng: 0 }, zoom: zoomForScale(SCALE), heading: 0 };

/** An image camera stand-in: moves instantly, counts calls that move it, can be moved "by the user". */
function makeCamera(withCount: boolean) {
  let cx = 0;
  let cy = 0;
  let zoom = zoomForScale(SCALE);
  let count = 0;
  const subs = new Set<() => void>();
  const calls = { panTo: 0, setZoom: 0 };
  const draftOpen: Array<{ open: boolean; free: unknown }> = [];
  let frozen = false;
  const cam: PlanCamera & {
    calls: typeof calls;
    draftOpen: typeof draftOpen;
    freeze(): void;
    user(): void;
    local(): [number, number];
  } = {
    calls,
    draftOpen,
    setDraftOpen(open, free) {
      draftOpen.push({ open, free });
    },
    getCenter() {
      const [lng, lat] = toLngLat([cx, cy], { lat: 0, lng: 0 });
      return { lat, lng };
    },
    getZoom: () => zoom,
    getHeading: () => 0,
    minZoom: zoomForScale(SCALE) - 3,
    maxZoom: zoomForScale(SCALE) + 3,
    setZoom(z) {
      calls.setZoom++;
      count++;
      if (frozen) return;
      zoom = z;
      subs.forEach((f) => f());
    },
    panTo(p) {
      calls.panTo++;
      count++;
      if (frozen) return;
      [cx, cy] = toLocal([p.lng, p.lat], { lat: 0, lng: 0 });
      subs.forEach((f) => f());
    },
    onMove(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    onClick: () => () => {},
    freeze() {
      frozen = true;
    },
    user() {
      count++;
    },
    local: () => [cx, cy],
  };
  if (withCount) cam.getInteractionCount = () => count;
  return cam;
}
let fake: ReturnType<typeof makeCamera>;

let container: HTMLDivElement;
let root: Root;

function Harness() {
  const [mode, setMode] = useState<PlanMode>({ type: "draw", kind: "greenhouse" });
  useEffect(() => {
    setModeOut = setMode;
  }, []);
  return createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(PlanLayerContext.Provider, {
      value: { map: fake, showNames: false, visibleKinds: null },
      children: createElement(PlanModeContext.Provider, {
        value: { mode, setMode },
        children: createElement(PlanObjects, {
          gardenId: "g1",
          objects: [],
          facts: {},
          canEdit: true,
          origin: { lat: 0, lng: 0 },
          initialCamera: camera,
          pictureM: pic,
        }),
      }),
    }),
  });
}

beforeEach(() => {
  createObject.mockReset();
  createObject.mockResolvedValue({ ok: true, data: { id: "srv-1" } });
  layerH = 667;
  pic = picture;
  chromeRects = {};
  chromeCols = {};
  fake = makeCamera(true);
  FakeRO.all = [];
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const id = this.getAttribute("data-testid");
    const top = id && chromeRects[id] ? chromeRects[id][0] : 0;
    const bottom = id && chromeRects[id] ? chromeRects[id][1] : layerH;
    return {
      width: id && chromeCols[id] ? chromeCols[id][1] - chromeCols[id][0] : 375,
      height: bottom - top,
      x: id && chromeCols[id] ? chromeCols[id][0] : 0,
      y: top,
      top,
      left: id && chromeCols[id] ? chromeCols[id][0] : 0,
      right: id && chromeCols[id] ? chromeCols[id][1] : 375,
      bottom,
      toJSON() {},
    };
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

const HANDLE = 22;
const FREE_TOP = 170;
const FREE_BOTTOM = 290;
// Bar and hint end at 170, the sheet starts at 290: 120 px of free area.
const chrome = (sheetTop = FREE_BOTTOM): typeof chromeRects => ({
  "draw-bar": [72, 120],
  "draw-hint": [136, 170],
  "draw-sheet": [sheetTop, 667],
});

const button = (text: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.includes(text) || b.getAttribute("aria-label") === text,
  )!;

/** Screen box of the saved rectangle plus handle reach, in the camera's CURRENT state. */
async function boxNow() {
  createObject.mockClear();
  await act(async () => button("Save").click());
  const g = createObject.mock.calls.at(-1)![1].geometry as {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  const [cx, cy] = fake.local();
  const s = scaleForZoom(fake.getZoom()!);
  const sx = 375 / 2 + s * (g.x - cx);
  const sy = layerH / 2 - s * (g.y - cy);
  return {
    top: sy - (g.h * s) / 2 - HANDLE,
    bottom: sy + (g.h * s) / 2 + HANDLE,
    left: sx - (g.w * s) / 2 - HANDLE,
    right: sx + (g.w * s) / 2 + HANDLE,
  };
}

describe("the camera is told a draft is open (#223)", () => {
  it("opens the relaxed clamp with the measured free area, and closes it when the draft ends", async () => {
    pic = { widthM: 1000, heightM: 1000 };
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    const last = fake.draftOpen.at(-1)!;
    expect(last.open).toBe(true);
    expect(last.free).toEqual({ top: FREE_TOP, bottom: FREE_BOTTOM });
    await act(async () => setModeOut(null));
    expect(fake.draftOpen.at(-1)!.open).toBe(false);
  });

  it("lets the automatic reveal use the relaxed bounds: a tiny picture's handles reach the free area", async () => {
    // 20 x 12 m at 3 px/m is 60 x 36 px around y = 333, below the free area (170..290): only a
    // centre outside the picture brings the rectangle and its handles up into it.
    pic = { widthM: 20, heightM: 12 };
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.panTo).toBeGreaterThan(0);
    const b = await boxNow();
    expect(b.top).toBeGreaterThanOrEqual(FREE_TOP - 0.01);
    expect(b.bottom).toBeLessThanOrEqual(FREE_BOTTOM + 0.01);
  });

  it("never opens it while only browsing", async () => {
    pic = { widthM: 1000, heightM: 1000 };
    await act(async () => root.render(createElement(Harness)));
    await act(async () => setModeOut(null));
    expect(fake.draftOpen.every((c) => !c.open || c.free !== undefined)).toBe(true);
    expect(fake.draftOpen.at(-1)!.open).toBe(false);
  });
});

describe("the camera follows an untouched new rectangle (#211)", () => {
  // 100 x 50 m at 3 px/m: the picture covers screen y 258..408, mostly behind the sheet (290+), and
  // a 20 m high rectangle must stay inside it, so the rectangle alone cannot reach the free area.
  const wide = { widthM: 100, heightM: 50 };

  it("pans so the rectangle and its handles are in the free area, and says nothing else", async () => {
    pic = wide;
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.panTo).toBe(1);
    const b = await boxNow();
    expect(b.top).toBeGreaterThanOrEqual(FREE_TOP - 0.01);
    expect(b.bottom).toBeLessThanOrEqual(FREE_BOTTOM + 0.01);
    expect(b.left).toBeGreaterThanOrEqual(-0.01);
    expect(b.right).toBeLessThanOrEqual(375 + 0.01);
  });

  it("does nothing when the rectangle is already clear of the chrome", async () => {
    pic = { widthM: 1000, heightM: 1000 };
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.panTo).toBe(0);
    expect(fake.calls.setZoom).toBe(0);
  });

  it("re-aims when the chrome moves and the draft is still untouched", async () => {
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    const before = fake.calls.panTo;
    chromeRects = chrome();
    await fireResize();
    expect(fake.calls.panTo).toBeGreaterThan(before);
    const b = await boxNow();
    expect(b.bottom).toBeLessThanOrEqual(FREE_BOTTOM + 0.01);
  });

  it("leaves the camera alone once the user has moved it", async () => {
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    const moves = fake.calls.panTo + fake.calls.setZoom;
    fake.user(); // a drag, pinch, wheel or +/- press
    chromeRects = chrome();
    await fireResize();
    expect(fake.calls.panTo + fake.calls.setZoom).toBe(moves);
  });

  it("keeps following after its own move (the user has not touched anything)", async () => {
    pic = wide;
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    const first = fake.calls.panTo;
    expect(first).toBeGreaterThan(0);
    chromeRects = chrome(280);
    await fireResize();
    expect(fake.calls.panTo).toBeGreaterThan(first);
    const b = await boxNow();
    expect(b.bottom).toBeLessThanOrEqual(280 + 0.01);
  });

  it("leaves the camera alone once the draft has been changed", async () => {
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    await act(async () => button("Increase width").click());
    const moves = fake.calls.panTo + fake.calls.setZoom;
    chromeRects = chrome();
    await fireResize();
    expect(fake.calls.panTo + fake.calls.setZoom).toBe(moves);
  });

  it("leaves the camera alone once a handle drag has started", async () => {
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    const moves = fake.calls.panTo + fake.calls.setZoom;
    const handle = container.querySelector<HTMLElement>('[data-gj-handle="move"]');
    expect(handle).not.toBeNull();
    const mouse = (type: string, x: number, y: number) =>
      act(async () => {
        handle!.dispatchEvent(
          new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }),
        );
      });
    await mouse("pointerdown", 187, 330);
    await mouse("pointermove", 190, 340);
    chromeRects = chrome();
    await fireResize();
    expect(fake.calls.panTo + fake.calls.setZoom).toBe(moves);
  });

  it("does not move a camera that cannot report its interactions", async () => {
    fake = makeCamera(false);
    pic = wide;
    chromeRects = chrome();
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.panTo + fake.calls.setZoom).toBe(0);
  });

  it("zooms out when rectangle and handles are taller than the free area (tiny / landscape)", async () => {
    pic = { widthM: 1000, heightM: 1000 };
    // 90 px free: a 60 px rectangle with 44 px of reach needs 104; at 2.3 px/m it needs 90.
    chromeRects = { "draw-bar": [72, 120], "draw-hint": [136, 170], "draw-sheet": [260, 667] };
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.setZoom).toBe(1);
    expect(fake.getZoom()!).toBeLessThan(zoomForScale(SCALE));
    const b = await boxNow();
    expect(b.top).toBeGreaterThanOrEqual(170 - 0.01);
    expect(b.bottom).toBeLessThanOrEqual(260 + 0.01);
  });

  it("forgets the draft's baseline when the session ends: the next draft is followed again", async () => {
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    fake.user();
    await act(async () => setModeOut(null));
    chromeRects = chrome();
    createObject.mockClear();
    const before = fake.calls.panTo;
    await act(async () => setModeOut({ type: "draw", kind: "greenhouse" }));
    expect(fake.calls.panTo).toBeGreaterThan(before);
  });

  it("leaves the camera alone in short landscape, where the sheet starts above the hint's end", async () => {
    // 667 x 375: bar ends 130, hint 178, sheet top 122 -> an inverted free area.
    layerH = 375;
    pic = wide;
    chromeRects = {
      "draw-bar": [72, 130],
      "draw-hint": [140, 178],
      "draw-sheet": [122, 375],
    };
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.panTo + fake.calls.setZoom).toBe(0);
  });

  it("short landscape: bar, hint and sheet stacked in a right column leave the whole left side (#217)", async () => {
    // The real 667 x 375 numbers (QA): bar y72-130, hint y136-202, sheet to y255, layer 295 high.
    // The column is the right half of the (375 px wide) mock layer. Stacked on the left, the
    // free span would be 202..255 (52 px) and the camera would never move.
    layerH = 295;
    pic = { widthM: 80, heightM: 30 };
    chromeRects = {
      "draw-bar": [110, 150],
      "draw-hint": [156, 202],
      "draw-sheet": [210, 255],
    };
    chromeCols = { "draw-bar": [200, 375], "draw-hint": [200, 375], "draw-sheet": [200, 375] };
    await act(async () => root.render(createElement(Harness)));
    const b = await boxNow();
    expect(b.top).toBeGreaterThanOrEqual(110 - 0.01);
    expect(b.bottom).toBeLessThanOrEqual(255 + 0.01);
    // The zoom buttons sit in the 56 px gutter left of the column: handles stay clear of it too.
    expect(b.right).toBeLessThanOrEqual(200 - 56 + 0.01);
    expect(b.left).toBeGreaterThanOrEqual(-0.01);
  });

  it("a scrollbar inside the column does not stop it counting as a dock (568 x 320, #217)", async () => {
    // The column scrolls under 20 rem, so its sheet is a scrollbar narrower than the column; the
    // sheet alone then stops short of the layer's edge.
    layerH = 240;
    pic = { widthM: 80, heightM: 30 };
    chromeRects = {
      "draw-chrome": [72, 200],
      "draw-bar": [72, 130],
      "draw-hint": [0, 0],
      "draw-sheet": [138, 480],
    };
    chromeCols = { "draw-chrome": [200, 375], "draw-bar": [208, 365], "draw-sheet": [200, 360] };
    await act(async () => root.render(createElement(Harness)));
    const b = await boxNow();
    expect(b.right).toBeLessThanOrEqual(200 - 56 + 0.01);
  });

  it("the same numbers, stacked across the full width as before, leave the camera alone", async () => {
    layerH = 295;
    pic = { widthM: 60, heightM: 30 };
    chromeRects = { "draw-bar": [72, 130], "draw-hint": [136, 202], "draw-sheet": [210, 295] };
    await act(async () => root.render(createElement(Harness)));
    expect(fake.calls.setZoom).toBe(0);
  });

  it("stops after a handful of moves when the camera never gets where it was told to go", async () => {
    // A target the camera cannot reach would otherwise be asked for on every chrome change.
    fake.freeze();
    pic = wide;
    chromeRects = chrome(600);
    await act(async () => root.render(createElement(Harness)));
    for (let i = 0; i < 20; i++) {
      chromeRects = chrome(290 - i);
      await fireResize();
    }
    expect(fake.calls.panTo).toBe(6);
  });

  describe("re-aiming the rectangle itself (refit) stops once a handle drag has started", () => {
    /** Where the rectangle ends up (Save geometry), with or without a chrome change after the start. */
    const run = async (drag: boolean, change: boolean) => {
      pic = { widthM: 1000, heightM: 1000 };
      chromeRects = chrome(600);
      await act(async () => root.render(createElement(Harness)));
      if (drag) {
        const handle = container.querySelector<HTMLElement>('[data-gj-handle="move"]')!;
        const mouse = (type: string, x: number, y: number) =>
          act(async () => {
            handle.dispatchEvent(
              new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }),
            );
          });
        await mouse("pointerdown", 187, 330);
        await mouse("pointermove", 190, 340);
      }
      if (change) {
        chromeRects = { ...chrome(600), "draw-hint": [136, 300] };
        await fireResize();
      }
      createObject.mockClear();
      await act(async () => button("Save").click());
      return (createObject.mock.calls[0][1].geometry as { y: number }).y;
    };

    it("control: an untouched rectangle is re-aimed", async () => {
      const still = await run(false, false);
      await act(async () => root.unmount());
      root = createRoot(container);
      expect(await run(false, true)).not.toBe(still);
    });

    it("a rectangle under a drag is not", async () => {
      const still = await run(true, false);
      await act(async () => root.unmount());
      root = createRoot(container);
      expect(await run(true, true)).toBe(still);
    });
  });
});
