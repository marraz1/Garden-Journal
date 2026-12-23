// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { zoomForScale } from "@/lib/plan/image-camera";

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
const camera = { center: { lat: 0, lng: 0 }, zoom: zoomForScale(SCALE), heading: 0 };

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
      value: { map: null, showNames: false, visibleKinds: null },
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
      width: 375,
      height: bottom - top,
      x: 0,
      y: top,
      top,
      left: 0,
      right: 375,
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

describe("a new shape on an image garden at 375 px", () => {
  it("starts inside the picture, so Save sends a geometry the server accepts", async () => {
    await act(async () => root.render(createElement(Harness)));
    const saveBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Save"),
    )!;
    await act(async () => saveBtn.click());
    expect(createObject).toHaveBeenCalledTimes(1);
    const g = createObject.mock.calls[0][1].geometry as {
      x: number;
      y: number;
      w: number;
      h: number;
    };
    expect(Math.abs(g.x) + g.w / 2).toBeLessThanOrEqual(picture.widthM / 2);
    expect(Math.abs(g.y) + g.h / 2).toBeLessThanOrEqual(picture.heightM / 2);
  });

  it("starts inside the visible band (above the draw sheet), not just inside the picture", async () => {
    // A short layer and a huge picture: the band (20-50 % of the height) is narrower than
    // the rectangle, so it is aimed at the band's middle, 35 % down the layer.
    layerH = 150;
    pic = { widthM: 1000, heightM: 1000 };
    await act(async () => root.render(createElement(Harness)));
    const saveBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Save"),
    )!;
    await act(async () => saveBtn.click());
    const g = createObject.mock.calls[0][1].geometry as { y: number };
    const screenY = layerH / 2 - SCALE * g.y;
    expect(screenY).toBeGreaterThan(layerH * 0.34);
    expect(screenY).toBeLessThan(layerH * 0.36);
  });

  it("uses the measured bar and sheet rects instead of the 20-50 % estimates", async () => {
    // Bar and hint end at 170 px (tall picture, handles must clear them); the sheet starts at
    // 290 px, far higher than the 0.5 estimate (333). Band = 170+28 .. 290-28 = 198..262; its
    // middle, 230 px, is where a shape too big for the band is aimed.
    layerH = 667;
    pic = { widthM: 1000, heightM: 1000 };
    chromeRects = { "draw-bar": [72, 120], "draw-hint": [136, 170], "draw-sheet": [290, 667] };
    await act(async () => root.render(createElement(Harness)));
    const saveBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Save"),
    )!;
    await act(async () => saveBtn.click());
    const g = createObject.mock.calls[0][1].geometry as { y: number; h: number };
    const screenY = layerH / 2 - SCALE * g.y;
    // The estimate would put it at 0.35 * 667 = 233; the measured band puts it at 230.
    expect(screenY).toBeGreaterThan(228);
    expect(screenY).toBeLessThan(232);
  });

  it("falls back to the estimates when the measured rects are unusable", async () => {
    layerH = 150;
    pic = { widthM: 1000, heightM: 1000 };
    // Sheet above the bar: no band.
    chromeRects = { "draw-bar": [72, 120], "draw-hint": [136, 170], "draw-sheet": [0, 150] };
    await act(async () => root.render(createElement(Harness)));
    const saveBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Save"),
    )!;
    await act(async () => saveBtn.click());
    const g = createObject.mock.calls[0][1].geometry as { y: number };
    const screenY = layerH / 2 - SCALE * g.y;
    expect(screenY).toBeGreaterThan(layerH * 0.34);
    expect(screenY).toBeLessThan(layerH * 0.36);
  });

  describe("re-aiming the untouched rectangle when the chrome moves", () => {
    const start = async () => {
      layerH = 667;
      pic = { widthM: 1000, heightM: 1000 };
      chromeRects = { "draw-bar": [72, 120], "draw-hint": [136, 170], "draw-sheet": [290, 667] };
      await act(async () => root.render(createElement(Harness)));
    };
    const button = (text: string) =>
      [...container.querySelectorAll("button")].find(
        (b) => b.textContent?.includes(text) || b.getAttribute("aria-label") === text,
      )!;
    const saveY = async () => {
      await act(async () => button("Save").click());
      const g = createObject.mock.calls.at(-1)![1].geometry as { y: number };
      return layerH / 2 - SCALE * g.y;
    };
    const moveChrome = () => {
      chromeRects = { ...chromeRects, "draw-hint": [136, 300], "draw-sheet": [600, 667] };
    };

    it("moves an untouched rectangle when the measured rects change", async () => {
      await start();
      moveChrome();
      await fireResize();
      // The band is now 328..572: the shape sits at its top edge, far below the old 228.
      expect(await saveY()).toBeGreaterThan(330);
    });

    it("does not move a draft the user has changed", async () => {
      await start();
      await act(async () => button("Increase width").click());
      moveChrome();
      await fireResize();
      expect(await saveY()).toBeLessThan(232);
    });

    it("does not move a draft while it is saving", async () => {
      await start();
      let reject!: (v: unknown) => void;
      createObject.mockReset();
      createObject.mockImplementationOnce(() => new Promise((r) => (reject = r)));
      createObject.mockResolvedValue({ ok: true, data: { id: "srv-1" } });
      await act(async () => button("Save").click());
      const first = createObject.mock.calls[0][1].geometry as { y: number };
      moveChrome();
      await fireResize();
      await act(async () => reject({ ok: false, error: "generic" }));
      await act(async () => button("Save").click());
      expect(createObject).toHaveBeenCalledTimes(2);
      expect((createObject.mock.calls[1][1].geometry as { y: number }).y).toBe(first.y);
    });

    it("disconnects its ResizeObserver when the draw ends", async () => {
      await start();
      const mine = FakeRO.all.filter((o) => o.targets.length > 0);
      expect(mine.length).toBeGreaterThan(0);
      await act(async () => root.unmount());
      expect(mine.every((o) => o.disconnected)).toBe(true);
      root = createRoot(container);
    });

    it("forgets the measured band when the draft goes away", async () => {
      await start();
      await act(async () => setModeOut(null));
      // Next session: rects are unusable, so the estimate must apply, not the old band (the
      // plain 30 % start, 200 px, is inside the estimated band; the old band gave 228).
      chromeRects = { "draw-bar": [72, 120], "draw-hint": [136, 170], "draw-sheet": [0, 667] };
      createObject.mockClear();
      await act(async () => setModeOut({ type: "draw", kind: "greenhouse" }));
      const y = await saveY();
      expect(y).toBeGreaterThan(195);
      expect(y).toBeLessThan(205);
    });
  });
});
