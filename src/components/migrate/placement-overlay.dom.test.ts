// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { project } from "@/lib/boundary/screen";
import { toLngLat, type LngLat } from "@/lib/geo";
import { blockCorners, type Placement } from "@/lib/v1-migration";
import { PlacementOverlay } from "./placement-overlay";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIZE = { width: 400, height: 600 };
const ORIGIN = { lat: 54.0, lng: 25.0 };
const CAMERA = { center: ORIGIN, zoom: 19 };
const GRID = { cols: 6, rows: 4 };
const RING: LngLat[] = [
  [24.9998, 53.9998],
  [25.0002, 53.9998],
  [25.0002, 54.0002],
  [24.9998, 54.0002],
];
const START: Placement = { cellM: 2, rotationDeg: 0, offset: { x: 0, y: 0 } };

let host: HTMLDivElement;
let root: Root;
let latest: Placement;
let captured: Element[];

function Harness() {
  const [p, setP] = useState(START);
  useEffect(() => {
    latest = p;
  });
  return createElement(PlacementOverlay, {
    camera: CAMERA,
    origin: ORIGIN,
    ring: RING,
    grid: GRID,
    beds: [{ gridX: 0, gridY: 0, gridW: 2, gridH: 1 }],
    placement: p,
    onChange: setP,
  });
}

function fire(target: Element, type: string, at: { x: number; y: number }) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
  });
  act(() => {
    target.dispatchEvent(ev);
  });
}

const block = () => host.querySelector<SVGPolygonElement>('[data-testid="old-plan-block"]')!;
const handle = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const centreOf = (el: HTMLElement) => ({
  x: parseFloat(el.style.left) + parseFloat(el.style.width) / 2,
  y: parseFloat(el.style.top) + parseFloat(el.style.height) / 2,
});
const screenOf = (local: [number, number]) =>
  project({ ...CAMERA, ...SIZE }, toLngLat(local, ORIGIN));

beforeEach(() => {
  captured = [];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: SIZE.width,
    bottom: SIZE.height,
    width: SIZE.width,
    height: SIZE.height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  Element.prototype.setPointerCapture = function (this: Element) {
    captured.push(this);
  };
  Element.prototype.releasePointerCapture = () => undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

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
}

describe("PlacementOverlay", () => {
  it("draws the block where blockCorners puts it, plus bed cells and the plot outline", async () => {
    await mount();
    const pts = block()
      .getAttribute("points")!
      .split(" ")
      .map((p) => p.split(",").map(Number));
    const expected = blockCorners(GRID, START).map((c) => screenOf(c as [number, number]));
    expected.forEach((e, i) => {
      expect(pts[i][0]).toBeCloseTo(e.x, 3);
      expect(pts[i][1]).toBeCloseTo(e.y, 3);
    });
    // outline + block + 1 bed
    expect(host.querySelectorAll("polygon")).toHaveLength(3);
    expect(host.querySelector(`[aria-label="${en.migrate.overlayLabel}"]`)).toBeTruthy();
  });

  it("dragging the block moves it by the pointer delta", async () => {
    await mount();
    const c = screenOf([0, 0]);
    fire(block(), "pointerdown", c);
    expect(captured).toContain(block());
    fire(block(), "pointermove", { x: c.x + 50, y: c.y - 30 });
    fire(block(), "pointerup", { x: c.x + 50, y: c.y - 30 });
    // zoom 19 at 54 N is ~0.17 m per px, so 50 px east and 30 px up is a few metres east/north.
    expect(latest.offset.x).toBeGreaterThan(5);
    expect(latest.offset.y).toBeGreaterThan(3);
    expect(latest.cellM).toBe(2);
    expect(latest.rotationDeg).toBe(0);
  });

  it("a cancelled drag puts the block back", async () => {
    await mount();
    const c = screenOf([0, 0]);
    fire(block(), "pointerdown", c);
    fire(block(), "pointermove", { x: c.x + 80, y: c.y });
    expect(latest.offset.x).not.toBe(0);
    fire(block(), "pointercancel", { x: c.x + 80, y: c.y });
    expect(latest.offset).toEqual({ x: 0, y: 0 });
  });

  it("the round handle rotates about the centre", async () => {
    await mount();
    const h = handle("rotate-handle");
    const down = centreOf(h);
    const c = screenOf([0, 0]);
    // Sweep from straight above the centre to straight left: +90 degrees counter-clockwise.
    fire(h, "pointerdown", { x: c.x, y: c.y - 100 });
    fire(h, "pointermove", { x: c.x - 100, y: c.y });
    fire(h, "pointerup", { x: c.x - 100, y: c.y });
    expect(down.y).toBeLessThan(c.y);
    expect(latest.rotationDeg).toBe(90);
    expect(latest.offset).toEqual({ x: 0, y: 0 });
  });

  it("the corner handle resizes the cell", async () => {
    await mount();
    const h = handle("scale-handle");
    const c = screenOf([0, 0]);
    const corner = centreOf(h);
    fire(h, "pointerdown", corner);
    // Twice as far from the centre = twice the cell size.
    fire(h, "pointermove", { x: c.x + (corner.x - c.x) * 2, y: c.y + (corner.y - c.y) * 2 });
    expect(latest.cellM).toBe(4);
  });

  it("arrow keys nudge the block, Shift moves further, up is north", async () => {
    await mount();
    const key = (k: string, shiftKey = false) =>
      act(() => {
        block().dispatchEvent(
          new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }),
        );
      });
    key("ArrowUp");
    expect(latest.offset).toEqual({ x: 0, y: 0.5 });
    key("ArrowRight", true);
    expect(latest.offset).toEqual({ x: 5, y: 0.5 });
    key("a");
    expect(latest.offset).toEqual({ x: 5, y: 0.5 });
  });

  it("the block is keyboard reachable and described; the pointer-only handles are hidden from AT", async () => {
    await mount();
    expect(block().getAttribute("tabindex")).toBe("0");
    expect(block().getAttribute("aria-label")).toBe(en.migrate.blockLabel);
    expect(host.textContent).toContain(en.migrate.blockHint);
    for (const id of ["rotate-handle", "scale-handle"]) {
      expect(handle(id).getAttribute("aria-hidden")).toBe("true");
      expect(handle(id).style.width).toBe("44px");
    }
  });
});
