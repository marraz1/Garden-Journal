// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { defaultRectangle, project, type Camera } from "@/lib/boundary/screen";
import type { LngLat } from "@/lib/geo";
import { BoundaryEditor, type LoupeRenderProps } from "./boundary-editor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIZE = { width: 390, height: 600 };
const CENTER = { lat: 54.687, lng: 25.28 };
const ZOOM = 19;
const CAM: Camera = { center: CENTER, zoom: ZOOM, ...SIZE };
const E = en.boundaryEditor;

let host: HTMLDivElement;
let root: Root;
let latest: LngLat[] | null;
let loupeCalls: LoupeRenderProps[];
let captured: Element[];

function Harness({ initial, maxCorners }: { initial: LngLat[] | null; maxCorners?: number }) {
  const [ring, setRing] = useState<LngLat[] | null>(initial);
  useEffect(() => {
    latest = ring;
  });
  return createElement(BoundaryEditor, {
    ring,
    onChange: setRing,
    maxCorners,
    camera: { center: CENTER, zoom: ZOOM },
    renderLoupe: (p) => {
      loupeCalls.push(p);
      return createElement("i", { "data-loupe": "map" });
    },
  });
}

async function mount(initial: LngLat[] | null = defaultRectangle(CAM), maxCorners?: number) {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Harness, { initial, maxCorners }),
      }),
    );
  });
}

const corner = (n: number) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="Corner ${n} of ${latest?.length}"]`)!;
const plus = (from: number, to: number) =>
  host.querySelector<HTMLButtonElement>(
    `button[aria-label="Add a corner between corner ${from} and corner ${to}"]`,
  )!;
const loupe = () => host.querySelector<HTMLElement>('[data-testid="boundary-loupe"]');

function fire(
  target: Element,
  type: string,
  at: { x: number; y: number },
  extra: { pointerType?: string; button?: number; pointerId?: number; isPrimary?: boolean } = {},
) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
    pointerId: extra.pointerId ?? 1,
    pointerType: extra.pointerType ?? "touch",
    isPrimary: extra.isPrimary ?? true,
    button: extra.button ?? 0,
  });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev;
}

const centreOf = (el: Element) => {
  const b = el as HTMLElement;
  return {
    x: parseFloat(b.style.left) + parseFloat(b.style.width) / 2,
    y: parseFloat(b.style.top) + parseFloat(b.style.height) / 2,
  };
};

beforeEach(() => {
  latest = null;
  loupeCalls = [];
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
  Element.prototype.releasePointerCapture = () => {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("BoundaryEditor", () => {
  it("seeds a four-corner rectangle at the screen centre when there is no ring", async () => {
    await mount(null);
    expect(latest).toHaveLength(4);
    const pts = latest!.map((p) => project(CAM, p));
    expect(pts.reduce((s, p) => s + p.x, 0) / 4).toBeCloseTo(195, 3);
    expect(pts.reduce((s, p) => s + p.y, 0) / 4).toBeCloseTo(300, 3);
  });

  it("does not replace an existing ring", async () => {
    const ring = defaultRectangle(CAM).slice(0, 3);
    await mount(ring);
    expect(latest).toBe(ring);
  });

  it("renders a labelled corner handle and a + handle per edge, all 44px", async () => {
    await mount();
    for (let n = 1; n <= 4; n++) {
      expect(corner(n)).toBeTruthy();
      expect(corner(n).style.width).toBe("44px");
      expect(corner(n).style.height).toBe("44px");
    }
    expect(plus(1, 2)).toBeTruthy();
    expect(plus(4, 1)).toBeTruthy();
    expect(plus(1, 2).style.width).toBe("44px");
  });

  it("drags a corner with the pointer: ring follows live, loupe shows magnified, then hides", async () => {
    await mount();
    const c = corner(1);
    const start = centreOf(c);
    const down = fire(c, "pointerdown", start);
    expect(down.defaultPrevented).toBe(true);
    expect(captured).toContain(c);
    expect(loupe()).toBeNull();

    const to = { x: start.x + 40, y: start.y + 30 };
    const move = fire(c, "pointermove", to);
    expect(move.defaultPrevented).toBe(true);
    const now = project(CAM, latest![0]);
    expect(now.x).toBeCloseTo(to.x, 3);
    expect(now.y).toBeCloseTo(to.y, 3);
    expect(latest![1]).toEqual(defaultRectangle(CAM)[1]);

    expect(loupe()?.dataset.active).toBe("true");
    const last = loupeCalls[loupeCalls.length - 1];
    expect(last.zoom).toBe(ZOOM + 2);
    const centre = project(CAM, [last.center.lng, last.center.lat]);
    expect(centre.x).toBeCloseTo(to.x, 3);
    expect(centre.y).toBeCloseTo(to.y, 3);

    fire(c, "pointerup", to);
    expect(loupe()?.dataset.active).toBe("false");
    expect(project(CAM, latest![0]).x).toBeCloseTo(to.x, 3);
  });

  it("keeps the grab offset so the corner does not jump under the finger", async () => {
    await mount();
    const c = corner(1);
    const start = centreOf(c);
    fire(c, "pointerdown", { x: start.x + 10, y: start.y + 8 });
    fire(c, "pointermove", { x: start.x + 30, y: start.y + 8 });
    const p = project(CAM, latest![0]);
    expect(p.x).toBeCloseTo(start.x + 20, 3);
    expect(p.y).toBeCloseTo(start.y, 3);
  });

  it("never lets the loupe overlap the attribution strip", async () => {
    await mount();
    const c = corner(3);
    const start = centreOf(c);
    fire(c, "pointerdown", start);
    fire(c, "pointermove", { x: 20, y: 590 });
    const el = loupe()!;
    const bottom = parseFloat(el.style.top) + parseFloat(el.style.height);
    expect(bottom).toBeLessThanOrEqual(SIZE.height - 32);
  });

  it("restores the corner when the gesture is cancelled", async () => {
    await mount();
    const before = latest;
    const c = corner(2);
    const start = centreOf(c);
    fire(c, "pointerdown", start);
    fire(c, "pointermove", { x: start.x - 50, y: start.y + 50 });
    expect(latest).not.toEqual(before);
    fire(c, "pointercancel", start);
    expect(latest).toEqual(before);
    expect(loupe()?.dataset.active).toBe("false");
  });

  it("ignores a second pointer and non-primary mouse buttons", async () => {
    await mount();
    const c = corner(1);
    const start = centreOf(c);
    const before = latest;
    fire(c, "pointerdown", start, { pointerType: "mouse", button: 2 });
    fire(c, "pointermove", { x: start.x + 50, y: start.y }, { pointerType: "mouse" });
    expect(latest).toBe(before);

    fire(c, "pointerdown", start, { pointerId: 1 });
    fire(c, "pointermove", { x: start.x + 50, y: start.y }, { pointerId: 2 });
    expect(latest).toBe(before);
  });

  it("works with the mouse as well", async () => {
    await mount();
    const c = corner(4);
    const start = centreOf(c);
    fire(c, "pointerdown", start, { pointerType: "mouse" });
    fire(c, "pointermove", { x: start.x + 25, y: start.y }, { pointerType: "mouse" });
    fire(c, "pointerup", start, { pointerType: "mouse" });
    expect(project(CAM, latest![3]).x).toBeCloseTo(start.x + 25, 3);
  });

  it("adds a corner at the edge midpoint when + is tapped", async () => {
    await mount();
    const before = latest!;
    const p = plus(1, 2);
    const at = centreOf(p);
    fire(p, "pointerdown", at);
    fire(p, "pointerup", at);
    expect(latest).toHaveLength(5);
    expect(latest![0]).toEqual(before[0]);
    expect(latest![2]).toEqual(before[1]);
    const a = project(CAM, before[0]);
    const b = project(CAM, before[1]);
    const m = project(CAM, latest![1]);
    expect(m.x).toBeCloseTo((a.x + b.x) / 2, 3);
    expect(m.y).toBeCloseTo((a.y + b.y) / 2, 3);
  });

  it("does not add a corner when the + press turns into a drag", async () => {
    await mount();
    const p = plus(1, 2);
    const at = centreOf(p);
    fire(p, "pointerdown", at);
    fire(p, "pointermove", { x: at.x, y: at.y + 40 });
    fire(p, "pointerup", at);
    expect(latest).toHaveLength(4);
  });

  it("long-press removes a corner", async () => {
    vi.useFakeTimers();
    await mount();
    const c = corner(2);
    fire(c, "pointerdown", centreOf(c));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(latest).toHaveLength(3);
    expect(host.textContent).toContain("Corner removed. 3 corners left.");
  });

  it("long-press is refused with a message at 3 corners", async () => {
    vi.useFakeTimers();
    await mount(defaultRectangle(CAM).slice(0, 3));
    const c = corner(2);
    fire(c, "pointerdown", centreOf(c));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(latest).toHaveLength(3);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(E.minCorners);
  });

  it("a short tap or a drag does not trigger the long-press", async () => {
    vi.useFakeTimers();
    await mount();
    const c = corner(2);
    const at = centreOf(c);
    fire(c, "pointerdown", at);
    fire(c, "pointerup", at);
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(latest).toHaveLength(4);

    fire(c, "pointerdown", at);
    fire(c, "pointermove", { x: at.x + 30, y: at.y });
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(latest).toHaveLength(4);
  });

  it("suppresses the context menu a long press raises on touch devices", async () => {
    await mount();
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => {
      corner(1).dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
  });

  it("hides the + handles and refuses to add at the corner cap", async () => {
    await mount(defaultRectangle(CAM), 4);
    expect(plus(1, 2)).toBeNull();
    expect(latest).toHaveLength(4);
    await mount(defaultRectangle(CAM), 5);
    expect(plus(1, 2)).not.toBeNull();
    act(() => plus(1, 2).click());
    expect(latest).toHaveLength(5);
    expect(plus(1, 2)).toBeNull();
  });

  it("moves, adds and removes corners from the keyboard", async () => {
    await mount();
    const before = project(CAM, latest![0]);
    const key = (el: Element, k: string, shiftKey = false) =>
      act(() => {
        el.dispatchEvent(
          new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }),
        );
      });
    key(corner(1), "ArrowRight");
    key(corner(1), "ArrowDown", true);
    const after = project(CAM, latest![0]);
    expect(after.x - before.x).toBeCloseTo(4, 3);
    expect(after.y - before.y).toBeCloseTo(16, 3);

    act(() => plus(1, 2).click());
    expect(latest).toHaveLength(5);
    expect(document.activeElement).toBe(corner(2));

    key(corner(2), "Delete");
    expect(latest).toHaveLength(4);
    key(corner(1), "Delete");
    key(corner(1), "Delete");
    expect(latest).toHaveLength(3);
    key(corner(1), "Delete");
    expect(latest).toHaveLength(3);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(E.minCorners);
  });

  it("D1: a long-press removal frees the editor even if pointerup never arrives", async () => {
    vi.useFakeTimers();
    await mount();
    const c = corner(2);
    fire(c, "pointerdown", centreOf(c));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(latest).toHaveLength(3);
    // No pointerup / pointercancel / lostpointercapture is delivered.
    const c1 = corner(1);
    const at = centreOf(c1);
    fire(c1, "pointerdown", at);
    fire(c1, "pointermove", { x: at.x + 30, y: at.y });
    expect(project(CAM, latest![0]).x).toBeCloseTo(at.x + 30, 3);
    fire(c1, "pointerup", at);
    const p = plus(1, 2);
    fire(p, "pointerdown", centreOf(p));
    fire(p, "pointerup", centreOf(p));
    expect(latest).toHaveLength(4);
  });

  it("D1: a stale gesture is replaced by the next primary press", async () => {
    await mount();
    const c = corner(1);
    fire(c, "pointerdown", centreOf(c));
    // pointerup lost; a new press elsewhere must still work.
    const c3 = corner(3);
    const at = centreOf(c3);
    fire(c3, "pointerdown", at);
    fire(c3, "pointermove", { x: at.x + 30, y: at.y });
    expect(project(CAM, latest![2]).x).toBeCloseTo(at.x + 30, 3);
  });

  it("D2: + activates from a click without a pointer gesture, once", async () => {
    await mount();
    act(() => plus(1, 2).click());
    expect(latest).toHaveLength(5);
  });

  it("D2: a pointer tap adds one corner, not two, when the browser then sends a click", async () => {
    await mount();
    const p = plus(1, 2);
    const at = centreOf(p);
    fire(p, "pointerdown", at);
    fire(p, "pointerup", at);
    act(() => {
      p.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(latest).toHaveLength(5);
  });

  it("D2: every corner has a remove control; it shows when the corner is focused and refuses at 3", async () => {
    await mount();
    const rm = (n: number) =>
      host.querySelector<HTMLButtonElement>(`button[aria-label="Remove corner ${n}"]`)!;
    expect(rm(1)).toBeTruthy();
    expect(rm(1).className).toContain("sr-only");
    act(() => corner(1).focus());
    expect(rm(1).className).not.toContain("sr-only");
    act(() => rm(1).click());
    expect(latest).toHaveLength(3);
    act(() => rm(1).click());
    expect(latest).toHaveLength(3);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(E.minCorners);
  });

  it("D2: corner precedes its remove control and its + in tab order", async () => {
    await mount();
    const labels = [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels.slice(0, 3)).toEqual([
      "Corner 1 of 4",
      "Remove corner 1",
      "Add a corner between corner 1 and corner 2",
    ]);
  });

  it("D2: keeps one status and one alert live region mounted, never swapping roles", async () => {
    vi.useFakeTimers();
    await mount();
    const status = host.querySelector('[role="status"]');
    const alert = host.querySelector('[role="alert"]');
    expect(status).toBeTruthy();
    expect(alert).toBeTruthy();
    act(() => plus(1, 2).click());
    expect(host.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toContain("Corner added");
    expect(alert?.textContent).toBe("");
  });

  it("D4: a pending long press does not call onChange after unmount", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(BoundaryEditor, {
            ring: defaultRectangle(CAM),
            onChange,
            camera: { center: CENTER, zoom: ZOOM },
          }),
        }),
      );
    });
    const c = host.querySelector<HTMLButtonElement>('button[aria-label="Corner 2 of 4"]')!;
    fire(c, "pointerdown", centreOf(c));
    act(() => root.unmount());
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(onChange).not.toHaveBeenCalled();
    root = createRoot(host);
  });

  it("D6: a press anywhere in the 44px square starts the drag (square corners included)", async () => {
    await mount();
    const c = corner(1);
    const at = centreOf(c);
    fire(c, "pointerdown", { x: at.x + 20, y: at.y + 20 });
    fire(c, "pointermove", { x: at.x + 60, y: at.y + 20 });
    expect(project(CAM, latest![0]).x).toBeCloseTo(at.x + 40, 3);
  });

  it("T1: holding 300 ms then releasing does not remove the corner", async () => {
    vi.useFakeTimers();
    await mount();
    const c = corner(2);
    const at = centreOf(c);
    fire(c, "pointerdown", at);
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    fire(c, "pointerup", at);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(latest).toHaveLength(4);
  });

  it("T2: a non-primary touch (second finger) neither drags nor starts a long press", async () => {
    vi.useFakeTimers();
    await mount();
    const c = corner(2);
    const at = centreOf(c);
    const before = latest;
    fire(c, "pointerdown", at, { pointerId: 2, isPrimary: false });
    fire(c, "pointermove", { x: at.x + 40, y: at.y }, { pointerId: 2, isPrimary: false });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(latest).toBe(before);
  });
});
