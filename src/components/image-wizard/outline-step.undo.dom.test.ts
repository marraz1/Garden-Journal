// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
// #118 / #190: Undo in the outline step after a crossing, at the corner cap, and after Back/forward.
// BoundaryEditor has its own suite; here it is a stub that lets the test deliver its onChange.
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { LngLat } from "@/lib/geo";
import type { PixelPoint } from "@/lib/image-plan";
import { lngLatToRingPx, MAX_CORNERS, seedRingPx } from "@/lib/image-wizard/outline";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const editor = vi.hoisted(() => ({ onChange: null as null | ((ring: LngLat[]) => void) }));
vi.mock("@/components/boundary/boundary-editor", () => ({
  BoundaryEditor: (p: { onChange: (ring: LngLat[]) => void }) => {
    editor.onChange = p.onChange;
    return null;
  },
}));

import { OutlineStep } from "./outline-step";
import { ringPxToLngLat } from "@/lib/image-wizard/outline";

const IMAGE = { previewUrl: "blob:plot", widthPx: 1000, heightPx: 800 };
const SIZE = { widthPx: IMAGE.widthPx, heightPx: IMAGE.heightPx };
const MPP = 0.05;
const E = en.errors.boundaryInvalid;

const seed = seedRingPx(SIZE, MPP);
/** Same four corners with two swapped: a bow-tie, so the outline crosses itself. */
const bowTie: PixelPoint[] = [seed[0], seed[2], seed[1], seed[3]];
const circle = (n: number): PixelPoint[] =>
  Array.from({ length: n }, (_, i): PixelPoint => {
    const a = (2 * Math.PI * i) / n;
    return [500 + 100 * Math.cos(a), 400 + 100 * Math.sin(a)];
  });

let host: HTMLDivElement;
let root: Root;
let current: PixelPoint[] | null;

function Harness({ initial }: { initial: PixelPoint[] }) {
  const [ring, setRing] = useState<PixelPoint[] | null>(initial);
  useEffect(() => {
    current = ring;
  });
  return createElement(OutlineStep, { image: IMAGE, mpp: MPP, ringPx: ring, onRing: setRing });
}

const mount = (initial: PixelPoint[]) =>
  act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Harness, { initial }),
      }),
    ),
  );
/** What the editor does after a drag / add: hand the step a new ring. */
const edit = (ring: PixelPoint[]) =>
  act(async () => editor.onChange!(ringPxToLngLat(ring, SIZE, MPP)));
const alert = () => host.querySelector('[role="alert"]');
const undoButton = () =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Undo"));
const clickUndo = () => act(async () => undoButton()!.click());
const roughly = (a: PixelPoint[] | null, b: PixelPoint[]) => {
  expect(a).toHaveLength(b.length);
  a!.forEach((p, i) => {
    expect(p[0]).toBeCloseTo(b[i][0], 3);
    expect(p[1]).toBeCloseTo(b[i][1], 3);
  });
};

beforeEach(() => {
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
  editor.onChange = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OutlineStep Undo", () => {
  it("offers Undo after a crossing and restores the last valid outline", async () => {
    await mount(seed);
    expect(alert()).toBeNull();
    expect(undoButton()).toBeUndefined();

    await edit(bowTie);
    expect(alert()?.textContent).toContain(E);
    expect(undoButton()).toBeDefined();

    await clickUndo();
    roughly(current, seed);
    expect(alert()).toBeNull();
  });

  it("Undo goes back to the LAST valid outline, not the first", async () => {
    await mount(seed);
    const moved = seed.map(([x, y]): PixelPoint => [x + 10, y + 10]);
    await edit(moved);
    await edit(bowTie);
    await clickUndo();
    roughly(current, moved);
  });

  it("at the corner cap: the limit is announced, one more corner is refused, and Undo returns to the cap ring", async () => {
    const atCap = circle(MAX_CORNERS);
    await mount(atCap);
    expect(host.textContent).toContain(`Corner limit reached (${MAX_CORNERS})`);

    await edit(circle(MAX_CORNERS + 1));
    expect(alert()?.textContent).toContain(E);
    await clickUndo();
    roughly(current, atCap);
    expect(alert()).toBeNull();
    expect(host.textContent).toContain(`Corner limit reached (${MAX_CORNERS})`);
  });

  it("after Back/forward the step remounts from the stored ring: a valid one can still be undone to", async () => {
    await mount(seed);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount(seed); // forward again: lastValid is seeded from the valid stored ring
    await edit(bowTie);
    await clickUndo();
    roughly(current, seed);
  });

  /**
   * KNOWN GAP (#118 item 1), pinned as it is today: leaving the step while the
   * outline crosses itself and coming back loses the last valid outline, so
   * the error shows WITHOUT an Undo (the user must move a corner by hand).
   * If this is fixed, flip this test on purpose.
   */
  it("CURRENT behaviour: back/forward while crossing shows the error with NO Undo", async () => {
    await mount(bowTie);
    expect(alert()?.textContent).toContain(E);
    expect(undoButton()).toBeUndefined();
  });

  it("lngLatToRingPx round-trips the stub's ring (guards the test helper itself)", () => {
    roughly(lngLatToRingPx(ringPxToLngLat(seed, SIZE, MPP), SIZE, MPP), seed);
  });
});
