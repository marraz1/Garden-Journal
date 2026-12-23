// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useState } from "react";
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
  observe() {}
  disconnect() {}
}

// A phone-sized layer (375 x 667) over a wide, short picture: 3 px per metre,
// 100 m x 30 m, so the picture covers only screen y 288..378 and the old start
// (30 % down the layer, y = 200) lay above it.
const SCALE = 3;
// Deliberately not centimetre-friendly: rounding to the nearest cm used to cross the edge.
const picture = { widthM: 100.0169, heightM: 30.0676 };
let layerH = 667;
let pic = picture;
const camera = { center: { lat: 0, lng: 0 }, zoom: zoomForScale(SCALE), heading: 0 };

let container: HTMLDivElement;
let root: Root;

function Harness() {
  const [mode, setMode] = useState<PlanMode>({ type: "draw", kind: "greenhouse" });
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
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 375,
    get height() {
      return layerH;
    },
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 375,
    get bottom() {
      return layerH;
    },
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
});
