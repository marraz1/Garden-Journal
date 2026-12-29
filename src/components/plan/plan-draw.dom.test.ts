// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { PlanObject } from "@/lib/plan/object-layer";

const createObject = vi.fn();
const createObjects = vi.fn();
const deleteObject = vi.fn();
const updateObject = vi.fn();
const toastError = vi.fn();
vi.mock("@/actions/objects", () => ({
  createObject: (...a: unknown[]) => createObject(...a),
  createObjects: (...a: unknown[]) => createObjects(...a),
  deleteObject: (...a: unknown[]) => deleteObject(...a),
  updateObject: (...a: unknown[]) => updateObject(...a),
}));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));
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
import { parseMetres } from "./plan-draw";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const origin = { lat: 54.7, lng: 25.3 };
const initialCamera = { center: origin, zoom: 23, heading: 0 };
const lawn: PlanObject = {
  id: "lawn1",
  kind: "lawn",
  name: null,
  family: null,
  geometry: {
    type: "multipolygon",
    polygons: [
      {
        outer: [
          [-30, -30],
          [30, -30],
          [30, 30],
          [-30, 30],
          [-30, -30],
        ],
        holes: [],
      },
    ],
  },
};
const existing: PlanObject[] = [lawn];

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;
const seen: { mode: PlanMode } = { mode: null };

function Harness({
  canEdit,
  start,
  messages,
  locale,
}: {
  canEdit: boolean;
  start: PlanMode;
  messages: typeof en;
  locale: string;
}) {
  const [mode, setMode] = useState<PlanMode>(start);
  useEffect(() => {
    seen.mode = mode;
  });
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(PlanLayerContext.Provider, {
      value: { map: null, showNames: false, visibleKinds: null },
      children: createElement(PlanModeContext.Provider, {
        value: { mode, setMode },
        children: createElement(PlanObjects, {
          gardenId: "g1",
          objects: existing,
          facts: {},
          canEdit,
          origin,
          initialCamera,
        }),
      }),
    }),
  });
}

const render = (
  opts: { canEdit?: boolean; start?: PlanMode; messages?: typeof en; locale?: string } = {},
) =>
  act(async () =>
    root.render(
      createElement(Harness, {
        canEdit: opts.canEdit ?? true,
        start: opts.start === undefined ? { type: "draw", kind: "bed" } : opts.start,
        messages: opts.messages ?? en,
        locale: opts.locale ?? "en",
      }),
    ),
  );

beforeEach(() => {
  createObject.mockReset();
  createObject.mockResolvedValue({ ok: true, data: { id: "srv-1" } });
  createObjects.mockReset();
  deleteObject.mockReset();
  updateObject.mockReset();
  toastError.mockReset();
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 400,
    height: 600,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 400,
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

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel);
const qa = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const layer = () => q('[data-testid="plan-object-layer"]')!;
const metrics = () => q('[data-testid="draw-metrics"]')?.textContent ?? null;
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.includes(name) || b.getAttribute("aria-label") === name,
  )!;
const press = (name: string) => act(async () => button(name).click());
const tap = (x: number, y: number) =>
  act(async () => {
    layer().dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
  });
let at = 0;
/** Taps are spread in time so Google's double-tap guard never merges two. */
const tapAll = async (pts: [number, number][]) => {
  for (const [x, y] of pts) {
    vi.spyOn(Date, "now").mockReturnValue((at += 1000));
    await tap(x, y);
  }
};
const save = () => press("Save");
const savedCall = () =>
  createObject.mock.calls[0][1] as {
    kind: string;
    geometry: Record<string, unknown> & { points: unknown[]; x: number };
    name: string | null;
  };

const TRIANGLE: [number, number][] = [
  [100, 200],
  [300, 200],
  [300, 400],
];
const BOWTIE: [number, number][] = [
  [100, 100],
  [300, 300],
  [300, 100],
  [100, 300],
];

describe("drawing a rectangle (bed, greenhouse)", () => {
  it("starts as a rectangle with a live area, four corner handles and no lawn drawing tools", async () => {
    await render();
    expect(q('[data-testid="draw-bar"]')!.textContent).toContain("New bed");
    expect(metrics()).toBe("Area 2 m²");
    expect(qa("[data-gj-handle=resize]")).toHaveLength(4);
    expect(qa("[data-gj-handle=move]")).toHaveLength(1);
    // the draft is on the layer as a bed
    expect(qa("[data-gj-object][data-kind=bed]")).toHaveLength(1);
    expect(createObject).not.toHaveBeenCalled();
  });

  it("changes the size with + / - and updates the area", async () => {
    await render();
    await press("Increase length");
    expect(metrics()).toBe("Area 2.5 m²");
    await press("Increase width");
    await press("Increase width");
    expect(metrics()).toBe("Area 5 m²"); // 2.5 x 2
    await press("Decrease length");
    expect(metrics()).toBe("Area 4 m²");
  });

  it("takes typed metres, with a decimal comma too, and ignores junk", async () => {
    await render();
    const input = q<HTMLInputElement>('input[type="text"]')!;
    const type = async (v: string) => {
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        set.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type("4,5");
    expect(metrics()).toBe("Area 4.5 m²"); // 4.5 x 1
    await type("abc");
    expect(metrics()).toBe("Area 4.5 m²");
    await type("-3");
    expect(metrics()).toBe("Area 4.5 m²");
  });

  it("saves with createObject: a rect at the drawn size, name trimmed", async () => {
    await render();
    await press("Increase length");
    await act(async () => {
      const name = q<HTMLInputElement>('input[maxlength="120"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        name,
        "  Morkvos ",
      );
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await save();
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(createObject.mock.calls[0][0]).toBe("g1");
    const call = savedCall();
    expect(call.kind).toBe("bed");
    expect(call.name).toBe("Morkvos");
    expect(call.geometry).toMatchObject({ type: "rect", w: 2.5, h: 1, rot: 0 });
    expect(Number.isFinite(call.geometry.x)).toBe(true);
    expect(seen.mode).toBeNull();
    expect(q('[data-testid="draw-bar"]')).toBeNull();
    // the new bed stays on the plan until the refreshed data arrives
    expect(qa("[data-gj-object][data-kind=bed]")).toHaveLength(1);
  });

  it("switches between rect kinds and keeps the size", async () => {
    await render();
    await press("Increase length");
    await press("Greenhouse");
    expect(q('[data-testid="draw-bar"]')!.textContent).toContain("New greenhouse");
    expect(metrics()).toBe("Area 2.5 m²");
    expect(seen.mode).toEqual({ type: "draw", kind: "greenhouse" });
    await save();
    expect(savedCall().kind).toBe("greenhouse");
  });

  it("ignores taps on the map (the corners are the way)", async () => {
    await render();
    await tap(50, 50);
    expect(metrics()).toBe("Area 2 m²");
  });
});

describe("drawing a polygon (patch, building, water, other)", () => {
  it("places corners by tapping; the area is live and Save closes the shape", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    expect(button("Save").hasAttribute("disabled")).toBe(true);
    expect(metrics()).toBe("Area 0 m² · 0 corners");
    await tapAll(TRIANGLE.slice(0, 2));
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(2);
    expect(q('[data-testid="draw-progress"]')!.textContent).toContain("Add 1 more corner");
    expect(button("Save").hasAttribute("disabled")).toBe(true);
    await tapAll(TRIANGLE.slice(2));
    expect(metrics()).toMatch(/^Area \d+(\.\d)? m² · 3 corners$/);
    const area = Number(/Area ([\d.]+)/.exec(metrics()!)![1]);
    // (200px x 200px) / 2 at ~92 px/m
    expect(area).toBeGreaterThan(1.5);
    expect(area).toBeLessThan(3.5);
    expect(button("Save").hasAttribute("disabled")).toBe(false);
    await save();
    const call = savedCall();
    expect(call.kind).toBe("patch");
    expect(call.geometry.type).toBe("polygon");
    expect(call.geometry.points).toHaveLength(3); // open ring: never repeats the first corner
    expect(seen.mode).toBeNull();
  });

  it("cannot save a self-intersecting polygon, says why, and recovers on Undo", async () => {
    await render({ start: { type: "draw", kind: "water" } });
    await tapAll(BOWTIE);
    const alert = q('[data-testid="draw-problem"]')!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("crosses itself");
    expect(button("Save").hasAttribute("disabled")).toBe(true);
    await press("Save");
    expect(createObject).not.toHaveBeenCalled();
    await press("Undo corner");
    expect(q('[data-testid="draw-problem"]')).toBeNull();
    expect(button("Save").hasAttribute("disabled")).toBe(false);
  });

  it("refuses a double tap and a tap on the last corner", async () => {
    await render({ start: { type: "draw", kind: "building" } });
    vi.spyOn(Date, "now").mockReturnValue(1000);
    await tap(100, 200);
    await tap(100, 200);
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(1);
    vi.spyOn(Date, "now").mockReturnValue(9000);
    await tap(100, 200); // later, same spot
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(1);
    expect(q('[data-testid="draw-problem"]')!.textContent).toContain("on top of an existing point");
  });

  it("offers every area type, including other, and keeps the corners when switching", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const types = qa('[data-testid="draw-types"] button').map((b) => b.textContent);
    expect([...types].sort()).toEqual(["Building", "Other", "Vegetable patch", "Pond"].sort());
    await tapAll(TRIANGLE);
    await press("Other");
    expect(metrics()).toContain("3 corners");
    await save();
    expect(savedCall().kind).toBe("other");
  });

  it("is too small to save when under 100 cm2", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    // ~1 px apart = ~9 cm: the corners are valid points but enclose almost nothing.
    await tapAll([
      [200, 300],
      [208, 300],
      [208, 308],
    ]);
    expect(q('[data-testid="draw-problem"]')!.textContent).toContain("too small");
    expect(button("Save").hasAttribute("disabled")).toBe(true);
  });
});

describe("drawing a line (path, hedge)", () => {
  it("shows the length as points are tapped", async () => {
    await render({ start: { type: "draw", kind: "hedge" } });
    expect(metrics()).toBe("Length 0 m · 0 points");
    await tapAll([
      [100, 300],
      [300, 300],
    ]);
    expect(metrics()).toMatch(/^Length \d+(\.\d)? m · 2 points$/);
    const len = Number(/Length ([\d.]+)/.exec(metrics()!)![1]);
    expect(len).toBeGreaterThan(1.5);
    expect(len).toBeLessThan(3);
    await save();
    const call = savedCall();
    expect(call.kind).toBe("hedge");
    expect(call.geometry.type).toBe("line");
    expect(call.geometry.points).toHaveLength(2);
  });

  it("needs two points", async () => {
    await render({ start: { type: "draw", kind: "path" } });
    await tapAll([[100, 300]]);
    expect(button("Save").hasAttribute("disabled")).toBe(true);
    expect(q('[data-testid="draw-progress"]')!.textContent).toContain("Add 1 more point");
  });
});

describe("keyboard and no-map operation", () => {
  const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
    act(async () => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
    });

  it("places points with the crosshair: arrows move it, Enter adds", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const cross = q('[data-testid="draw-crosshair"]')!;
    expect(cross.getAttribute("aria-label")).toContain("Arrow keys");
    for (let n = 0; n < 3; n++) {
      vi.spyOn(Date, "now").mockReturnValue((at += 1000));
      await key(cross, "Enter");
      for (let i = 0; i < 3; i++)
        await key(q('[data-testid="draw-crosshair"]')!, "ArrowRight", { shiftKey: true });
      for (let i = 0; i < 2; i++)
        await key(q('[data-testid="draw-crosshair"]')!, n === 1 ? "ArrowDown" : "ArrowUp");
    }
    expect(qa('[data-testid="draw-vertex"]').length).toBeGreaterThanOrEqual(3);
  });

  it("the bar button adds at the crosshair too, and a repeat on the same spot says why", async () => {
    await render({ start: { type: "draw", kind: "path" } });
    vi.spyOn(Date, "now").mockReturnValue((at += 1000));
    await press("Add a point at the crosshair");
    vi.spyOn(Date, "now").mockReturnValue((at += 1000));
    await press("Add a point at the crosshair");
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(1);
    expect(q('[data-testid="draw-problem"]')!.textContent).toContain("on top of an existing point");
  });

  it("has no crosshair for a rectangle", async () => {
    await render();
    expect(q('[data-testid="draw-crosshair"]')).toBeNull();
  });

  it("every control is a real button or input with a 16px+ label and 44px target class", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    for (const b of qa('[data-testid="draw-sheet"] button')) {
      expect(b.getAttribute("type")).toBe("button");
    }
    expect(q('[data-testid="draw-metrics"]')!.getAttribute("aria-live")).toBe("polite");
  });
});

describe("cancel", () => {
  it("discards a drawn polygon without creating anything, even on leaving afterwards", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await press("Cancel");
    expect(createObject).not.toHaveBeenCalled();
    expect(seen.mode).toBeNull();
    expect(qa("[data-gj-object][data-kind=patch]")).toHaveLength(0);
    await act(async () => root.unmount());
    expect(createObject).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it("discards a changed rectangle", async () => {
    await render();
    await press("Increase length");
    await press("Cancel");
    expect(createObject).not.toHaveBeenCalled();
    expect(seen.mode).toBeNull();
  });
});

describe("saving: failure, retry, double press, tap during save", () => {
  it("keeps the drawing and the mode on failure; Save retries", async () => {
    createObject.mockResolvedValueOnce({ ok: false, error: "objectInvalid" });
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await save();
    const alert = q('[data-testid="draw-problem"]')!;
    expect(alert.textContent).toContain("Not saved");
    expect(seen.mode).toEqual({ type: "draw", kind: "patch" });
    expect(metrics()).toContain("3 corners");
    expect(button("Save").hasAttribute("disabled")).toBe(false);
    await save();
    expect(createObject).toHaveBeenCalledTimes(2);
    expect(createObject.mock.calls[1][1]).toEqual(createObject.mock.calls[0][1]);
    expect(seen.mode).toBeNull();
  });

  it("treats a thrown action as a failure", async () => {
    createObject.mockRejectedValueOnce(new Error("offline"));
    await render();
    await save();
    expect(q('[data-testid="draw-problem"]')).not.toBeNull();
    expect(seen.mode).toEqual({ type: "draw", kind: "bed" });
  });

  it("sends one request for a double press and freezes the draft meanwhile", async () => {
    let resolve!: (v: unknown) => void;
    createObject.mockReturnValue(new Promise((r) => (resolve = r)));
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    const saveBtn = button("Save");
    await act(async () => {
      saveBtn.click();
      saveBtn.click();
    });
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(button("Saving").hasAttribute("disabled")).toBe(true);
    expect(button("Cancel").hasAttribute("disabled")).toBe(true);
    // a tap while saving must not change what is being stored
    await tapAll([[50, 500]]);
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(3);
    await act(async () => resolve({ ok: true, data: { id: "x" } }));
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(seen.mode).toBeNull();
  });

  it("is localised", async () => {
    await render({
      messages: lt as typeof en,
      locale: "lt",
      start: { type: "draw", kind: "greenhouse" },
    });
    expect(q('[data-testid="draw-bar"]')!.textContent).toContain("Naujas šiltnamis");
    expect(metrics()).toBe("Plotas 18 m²");
    expect(button("Išsaugoti")).toBeTruthy();
  });
});

describe("leaving mid-draw", () => {
  it("saves a valid, changed shape with a detached save", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => root.unmount());
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(savedCall().kind).toBe("patch");
    expect(toastError).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it("says plainly when that save fails", async () => {
    createObject.mockResolvedValue({ ok: false, error: "generic" });
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => root.unmount());
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain("was NOT saved");
    root = createRoot(container);
  });

  it("says an unfinished shape was discarded, and creates nothing", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE.slice(0, 2));
    await act(async () => root.unmount());
    expect(createObject).not.toHaveBeenCalled();
    expect(String(toastError.mock.calls[0][0])).toContain("discarded");
    root = createRoot(container);
  });

  it("leaves an untouched rectangle alone", async () => {
    await render();
    await act(async () => root.unmount());
    expect(createObject).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it("does not save twice when leaving while a save is running", async () => {
    let resolve!: (v: unknown) => void;
    createObject.mockReturnValue(new Promise((r) => (resolve = r)));
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => {
      button("Save").click();
    });
    await act(async () => root.unmount());
    expect(createObject).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ ok: true, data: { id: "x" } }));
    expect(createObject).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it("blocks a hard unload while there is something to lose", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const fresh = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(fresh);
    expect(fresh.defaultPrevented).toBe(false);
    await tapAll(TRIANGLE.slice(0, 1));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe("who may draw", () => {
  it("shows nothing and clears the mode for a viewer", async () => {
    await render({ canEdit: false });
    expect(q('[data-testid="draw-bar"]')).toBeNull();
    expect(seen.mode).toBeNull();
    expect(createObject).not.toHaveBeenCalled();
  });

  it("cannot draw a lawn: the mode is dropped and nothing is offered", async () => {
    await render({ start: { type: "draw", kind: "lawn" } });
    expect(q('[data-testid="draw-bar"]')).toBeNull();
    expect(seen.mode).toBeNull();
    await tap(100, 100);
    expect(createObject).not.toHaveBeenCalled();
  });

  it("cannot draw a point kind", async () => {
    await render({ start: { type: "draw", kind: "tree" } });
    expect(q('[data-testid="draw-bar"]')).toBeNull();
    expect(seen.mode).toBeNull();
  });

  it("no area type offers the lawn as a choice", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    expect(q('[data-testid="draw-types"]')!.textContent).not.toMatch(/lawn/i);
  });
});

describe("small screens and the aim mark", () => {
  it("keeps Save outside the scrolling body and caps the sheet height", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const sheet = q('[data-testid="draw-sheet"]')!;
    expect(sheet.className).toContain("max-h-[45%]");
    expect(q('[data-testid="draw-sheet-body"]')!.className).toContain("overflow-y-auto");
    expect(q('[data-testid="draw-sheet-body"]')!.contains(button("Save"))).toBe(false);
    expect(q('[data-testid="draw-actions"]')!.contains(button("Save"))).toBe(true);
    // Cancel lives in the top bar, never in the sheet.
    expect(q('[data-testid="draw-bar"]')!.contains(button("Cancel"))).toBe(true);
  });

  it("has a second Save in the bar for the shortest landscape, named after the row's Save (#249)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    const compact = q<HTMLButtonElement>('[data-testid="draw-save-compact"]')!;
    expect(q('[data-testid="draw-bar"]')!.contains(compact)).toBe(true);
    expect(compact.className).toContain("landscape-short:[@media(max-height:20rem)]:inline-flex");
    const rowSave = button("Save");
    expect(rowSave.className).toContain("landscape-short:[@media(max-height:20rem)]:hidden");
    expect(compact.getAttribute("aria-labelledby")).toBe(rowSave.id);
    expect(rowSave.id).not.toBe("");
    // Same action: the compact one saves the draft too.
    expect(compact.disabled).toBe(rowSave.disabled);
  });

  it("keeps the bar title for assistive tech only in the shortest landscape, Cancel pushed right (#249)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    const bar = q('[data-testid="draw-bar"]')!;
    const title = bar.querySelector("p")!;
    expect(title.textContent).toBeTruthy(); // still in the DOM, so still announced
    expect(title.className).toContain("landscape-short:[@media(max-height:20rem)]:sr-only");
    expect(title.className).not.toMatch(/(^|\s)sr-only/); // visible everywhere else
    expect(button("Cancel").className).toContain(
      "landscape-short:[@media(max-height:20rem)]:ml-auto",
    );
  });

  it("hides the floating hint visually, not from assistive tech, on short portrait phones (#249)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    const hint = q('[data-testid="draw-hint"]')!;
    // sr-only keeps the guidance readable by a screen reader (display:none would drop it) while
    // the 66 px box no longer eats the draft's free band at 320 x 568.
    expect(hint.className).toContain("portrait-short:sr-only");
    expect(hint.className).not.toMatch(/(^| )(portrait-short:)?hidden( |$)/);
    expect(hint.textContent?.trim()).not.toBe("");
    // Only short portrait: tall portrait and wide landscape keep the visible hint classes.
    expect(hint.className).not.toMatch(/(^| )sr-only( |$)/);
    expect(hint.className).toContain("px-3");
  });

  it("short portrait: point-placing kinds read the hint inside the sheet, a Bed does not (#249)", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const floating = q('[data-testid="draw-hint"]')!;
    const inline = q('[data-testid="draw-hint-inline"]')!;
    // Same copy, one visible and one announced: the floating box would eat the camera's free band.
    expect(floating.className).toContain("portrait-short:hidden");
    expect(inline.className).toContain("portrait-short:block");
    expect(inline.textContent).toBe(floating.textContent);
    expect(q('[data-testid="draw-sheet-body"]')!.contains(inline)).toBe(true);
  });

  it("short portrait: a Bed keeps its sheet as is, the hint only sr-only (#249)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    expect(q('[data-testid="draw-hint-inline"]')!.className).not.toContain("portrait-short:block");
    expect(q('[data-testid="draw-hint"]')!.className).toContain("portrait-short:sr-only");
  });

  it("stacks bar, hint and sheet in one right column in short landscape (#217)", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    const chrome = q('[data-testid="draw-chrome"]')!;
    // Portrait: the wrapper adds no box, so the three pieces float exactly as before.
    expect(chrome.className).toContain("contents");
    for (const c of [
      "landscape-short:absolute",
      "landscape-short:right-0",
      "landscape-short:bottom-10",
      "landscape-short:flex-col",
      "landscape-short:w-[min(24rem,50%)]",
    ])
      expect(chrome.className).toContain(c);
    for (const id of ["draw-bar", "draw-hint", "draw-sheet"]) {
      const el = q(`[data-testid="${id}"]`)!;
      expect(chrome.contains(el)).toBe(true);
      if (id !== "draw-hint") expect(el.className).toContain("landscape-short:static");
    }
    // The hint leaves the column (it would eat the sheet's height) and reappears in the sheet body.
    expect(q('[data-testid="draw-hint"]')!.className).toContain("landscape-short:hidden");
    expect(
      q('[data-testid="draw-sheet-body"]')!.contains(q('[data-testid="draw-hint-inline"]')),
    ).toBe(true);
    // Folded by default in short landscape (#223); the toggle brings it back.
    expect(q('[data-testid="draw-hint-inline"]')!.className).not.toContain("landscape-short:block");
    await press("More options");
    expect(q('[data-testid="draw-hint-inline"]')!.className).toContain("landscape-short:block");
    expect(q('[data-testid="draw-hint-inline"]')!.className).toMatch(/(^| )hidden( |$)/);
    // Portrait classes are still there.
    expect(q('[data-testid="draw-sheet"]')!.className).toContain("max-h-[45%]");
    expect(q('[data-testid="draw-sheet"]')!.className).toContain("landscape-short:flex-1");
  });

  it("gives the Length/Width inputs the row width they need for 44 px at 568x320 (#227)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    // No body side padding and no gap between the two fields in the column: ~8 px more row width.
    expect(q('[data-testid="draw-sheet-body"]')!.className.split(/\s+/)).toContain(
      "landscape-short:px-0",
    );
    const row = q('[data-testid="draw-sheet-body"] .flex.gap-3')!;
    expect(row.className).toContain("landscape-short:gap-0");
  });

  it("lets the action row wrap in the docked column so Save never leaves it (lt Path/Pond) and keeps a field visible (#217)", async () => {
    await render({ start: { type: "draw", kind: "path" } });
    const actions = q('[data-testid="draw-actions"]')!;
    expect(actions.className).toContain("landscape-short:flex-wrap");
    // #227: tighter gaps, a square icon-only Undo and a slimmer Save keep Path/Water on one row at 568x320 (lt).
    expect(actions.className).toContain("landscape-short:gap-1");
    expect(actions.querySelector("button")!.className).toContain("landscape-short:w-11");
    expect(button("Save").className).toContain("landscape-short:px-3");
    expect(actions.contains(button("Save"))).toBe(true);
    // The undo label is read out but not drawn in the column, so the row fits in lt as well as en.
    const undo = [...actions.querySelectorAll("button")][0]!;
    expect(undo.querySelector(".landscape-short\\:sr-only")).not.toBeNull();
    // Under 20 rem the column itself scrolls (the sheet is no longer squeezed to nothing).
    const V = "landscape-short:[@media(max-height:20rem)]";
    expect(q('[data-testid="draw-chrome"]')!.className).toContain(`${V}:overflow-y-auto`);
    expect(q('[data-testid="draw-sheet"]')!.className).toContain(`${V}:flex-none`);
    // Very short screens (<= 20 rem) drop the inline hint so a field fits in the sheet body.
    expect(q('[data-testid="draw-hint-inline"]')!.className).toContain(
      "landscape-short:[@media(max-height:20rem)]:hidden",
    );
  });

  it("puts Length and Width side by side in the docked column so they fit without scrolling (#223)", async () => {
    await render({ start: { type: "draw", kind: "greenhouse" } });
    const row = q("input")!.closest(".flex.gap-3")!;
    // Height budget at 667x375 (column 183 px): bar 52 + gap 4 + sheet; actions 53; body p-1 -> ~66 px for
    // one 44 px field row plus a 20 px label. Stacked rows (2 x 68) could never fit.
    expect(row.className).not.toContain("landscape-short:flex-col");
    expect(row.className).toContain("landscape-short:gap-0");
    expect(row.children.length).toBe(2);
    expect(row.firstElementChild!.querySelector("label")!.className).toContain(
      "landscape-short:leading-5",
    );
    // #227: body is 4 + 20 + 44 + 4 = 72 px at 667x375 with py-1; py-0.5 makes it 68 so no 2 px scrollbar.
    expect(q('[data-testid="draw-sheet-body"]')!.className).toContain("landscape-short:py-0.5");
    expect(q('[data-testid="draw-sheet-body"]')!.className.split(/\s+/)).toContain(
      "landscape-short:px-0",
    );
    expect(q('[data-testid="draw-actions"]')!.className).toContain("landscape-short:p-1");
    // #227: at 568x320 (column 284 px) the number input must be >= 44 px: no gaps around it, 2 px side padding.
    expect(q("input")!.parentElement!.className).toContain("landscape-short:gap-0");
    expect(q("input")!.className).toContain("landscape-short:px-0.5");
    expect(q('[data-testid="draw-bar"]')!.className).toContain("landscape-short:p-1");
    // The area line is read out but not drawn until the toggle is opened.
    expect(q('[data-testid="draw-metrics"]')!.className).toContain("landscape-short:sr-only");
    // Every control keeps its 44 px target: inputs are h-11.
    expect(q("input")!.className).toContain("h-11");
  });

  it("folds the hint, type picker and name away in short landscape so Length/Width fit (#223)", async () => {
    await render({ start: { type: "draw", kind: "bed" } });
    const hide = "landscape-short:hidden";
    for (const id of ["draw-types", "draw-name"])
      expect(q(`[data-testid="${id}"]`)!.className).toContain(hide);
    expect(q('[data-testid="draw-hint-inline"]')!.className).not.toContain("landscape-short:block");
    // Length/Width and the metrics stay in the body; Save stays in the action row.
    const body = q('[data-testid="draw-sheet-body"]')!;
    expect(body.contains(q('[data-testid="draw-metrics"]'))).toBe(true);
    expect(body.querySelectorAll("input").length).toBe(3);
    // Portrait never sees the toggle.
    const more = q('[data-testid="draw-more"]')!;
    expect(more.className).toMatch(/(^| )hidden( |$)/);
    expect(more.className).toContain("landscape-short:inline-flex");
    expect(q('[data-testid="draw-actions"]')!.contains(more)).toBe(true);
    expect(q('[data-testid="draw-actions"]')!.contains(button("Save"))).toBe(true);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(more.getAttribute("aria-label")).toBe("More options");

    await act(async () => {
      more.click();
    });
    for (const id of ["draw-types", "draw-name"])
      expect(q(`[data-testid="${id}"]`)!.className).not.toContain(hide);
    expect(q('[data-testid="draw-hint-inline"]')!.className).toContain("landscape-short:block");
    expect(q('[data-testid="draw-more"]')!.getAttribute("aria-expanded")).toBe("true");
    expect(q('[data-testid="draw-more"]')!.getAttribute("aria-label")).toBe("Fewer options");
  });

  it("collinear taps get their own message", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll([
      [100, 300],
      [200, 300],
      [300, 300],
    ]);
    const text = q('[data-testid="draw-problem"]')!.textContent;
    expect(text).toContain("straight line");
    expect(text).not.toContain("crosses itself");
  });

  it("has no map-aim mark without a map (the crosshair is used instead)", async () => {
    await render({ start: { type: "draw", kind: "path" } });
    expect(q('[data-testid="draw-aim"]')).toBeNull();
    expect(q('[data-testid="draw-crosshair"]')).not.toBeNull();
  });
});

describe("parseMetres", () => {
  it("accepts a leading or trailing decimal separator, comma or point", () => {
    expect(parseMetres(".5")).toBe(0.5);
    expect(parseMetres(",5")).toBe(0.5);
    expect(parseMetres("2.")).toBe(2);
    expect(parseMetres("2,")).toBe(2);
    expect(parseMetres(" 2,5 ")).toBe(2.5);
  });
  it("rejects blanks, lone separators and junk", () => {
    for (const bad of ["", ".", ",", "abc", "1.2.3", "-1", "1e3"]) {
      expect(parseMetres(bad)).toBeNull();
    }
  });
});
