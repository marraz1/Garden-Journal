// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import type { PlanObject } from "@/lib/plan/object-layer";
import { localToScreen, objectTransform } from "@/lib/plan/object-layer";
import type { ImageCamera } from "@/lib/plan/image-camera";
import type { ObjectKind } from "@/db/schema";

// IMG-07: the plan shell over an uploaded image, with the real object layer on top.
const createObjects = vi.fn();
const updateObject = vi.fn();

vi.mock("@/actions/objects", () => ({
  createObjects: (...a: unknown[]) => createObjects(...a),
  createObject: vi.fn(),
  deleteObject: vi.fn(),
  updateObject: (...a: unknown[]) => updateObject(...a),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: undefined }) }));
vi.mock("@/i18n/navigation", async () => {
  const { createElement: c } = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
      c("a", { href, ...rest }, children),
    useRouter: () => ({ push: vi.fn() }),
  };
});

import { PlanObjects } from "./plan-objects";
import { PlanShell, type PlanShellProps } from "./plan-shell";
import { usePlanLayer } from "./plan-layer-context";
import { usePlanMode } from "./plan-mode-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg";
const IMAGE = { src: SRC, widthPx: 2000, heightPx: 1500, mpp: 0.05 };
const initialCamera = { center: { lat: 0, lng: 0 }, zoom: 18, heading: 0 };

const objects: PlanObject[] = [
  {
    id: "bed1",
    kind: "bed",
    name: "Morkos",
    family: "root",
    geometry: { type: "rect", x: 2, y: 2, w: 3, h: 1, rot: 0 },
  },
  {
    id: "tree1",
    kind: "tree",
    name: "Obelis",
    family: null,
    geometry: { type: "point", x: -3, y: 1, r: 1 },
  },
];

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;
let camera: ImageCamera | null = null;
let setMode: ReturnType<typeof usePlanMode>["setMode"] = () => {};

/** Reads what the shell hands to the plan layers, as the real children do. */
function Probe() {
  const layer = usePlanLayer();
  const { setMode: set } = usePlanMode();
  useEffect(() => {
    camera = layer.map as ImageCamera | null;
    setMode = set;
  });
  return null;
}

function tree(canEdit: boolean, props: Partial<PlanShellProps> = {}, messages: typeof en = en) {
  return createElement(NextIntlClientProvider, {
    locale: messages === lt ? "lt" : "en",
    messages,
    children: createElement(PlanShell, {
      gardenId: "g1",
      kindCounts: { bed: 1, tree: 1 },
      image: IMAGE,
      ...props,
      children: createElement(
        "div",
        null,
        createElement(Probe),
        createElement(PlanObjects, {
          gardenId: "g1",
          objects,
          facts: {},
          canEdit,
          origin: IMAGE_GARDEN_ORIGIN,
          initialCamera,
        }),
      ),
    }),
  });
}

async function render(canEdit = true, props: Partial<PlanShellProps> = {}, messages = en) {
  await act(async () => root.render(tree(canEdit, props, messages)));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

const tapSettled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });

const surface = () => container.querySelector<HTMLElement>('[data-testid="image-viewport"]')!;
const img = () => container.querySelector<HTMLImageElement>('[data-testid="image-background"]');
const card = () => container.querySelector('[data-testid="plan-object-card"]');
const byLabel = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const clickEl = (el: Element | null) =>
  act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

let ts = 1000;
function fire(el: Element, type: string, id: number, x: number, y: number, t: number) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: "touch" },
    timeStamp: { value: t },
  });
  act(() => {
    el.dispatchEvent(e);
  });
}
/** A finger tap on the image surface at screen (x, y). */
function tapSurface(x: number, y: number, id = 1) {
  ts += 1000; // never part of a double tap with an earlier call
  fire(surface(), "pointerdown", id, x, y, ts);
  fire(surface(), "pointerup", id, x, y, ts + 40);
}

/** Screen position of local metres (x, y) under the current camera. */
function screenOf(x: number, y: number) {
  const t = objectTransform(camera!.objectCamera()!, IMAGE_GARDEN_ORIGIN);
  return localToScreen(t, x, y);
}

const markedTrees = () => container.querySelectorAll('[data-kind="tree"]').length;

beforeEach(() => {
  camera = null;
  createObjects.mockReset().mockImplementation(async (_g: string, batch: unknown[]) => ({
    ok: true,
    data: { ids: batch.map((_, i) => `n${i}`) },
  }));
  updateObject.mockReset().mockResolvedValue({ ok: true, data: { id: "x" } });
  window.localStorage.clear();
  vi.stubGlobal("ResizeObserver", FakeRO);
  // Asynchronous, with a timestamp: the camera animates through it.
  vi.stubGlobal("requestAnimationFrame", (cb: (now: number) => void) =>
    setTimeout(() => cb(performance.now()), 0),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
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
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("image plan: background (AC1)", () => {
  it("shows the image under the objects, with the veil", async () => {
    await render();
    expect(img()!.getAttribute("src")).toBe(SRC);
    expect(container.querySelector('[data-testid="map-veil"]')).not.toBeNull();
    // The object layer is above the image in the stack and holds the objects.
    const layer = container.querySelector('[data-testid="plan-object-layer"]')!;
    expect(layer.querySelector('[data-gj-object="tree1"]')).not.toBeNull();
    expect(
      surface().compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("hands the image camera to the plan layers (zoom controls work, no locate button)", async () => {
    await render();
    expect(camera).not.toBeNull();
    expect(camera!.getCenter()).toEqual({ lat: 0, lng: 0 });
    const z0 = camera!.getZoom()!;
    await clickEl(byLabel(en.planShell.zoomIn));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
    expect(container.querySelector('button[aria-label*="location" i]')).toBeNull();
    expect(byLabel(en.planShell.imageFit)).not.toBeNull();
  });

  it("a stored URL that does not normalise shows the failure state, never a raw src", async () => {
    await render(true, { image: { ...IMAGE, src: null } });
    expect(img()).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(en.planShell.imageFailed);
    // The plan still works over the empty frame.
    expect(container.querySelector('[data-gj-object="tree1"]')).not.toBeNull();
  });

  it("a garden with no picture (it began on the old map) shows the plain plan: objects, no image, no failure notice, names-only layers menu", async () => {
    await render(true, { image: { ...IMAGE, src: null, blank: true } });
    expect(img()).toBeNull();
    expect(container.querySelector('[data-testid="map-veil"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[data-gj-object="tree1"]')).not.toBeNull();
    expect(container.querySelector('[data-gj-object="bed1"]')).not.toBeNull();
    // Pan, zoom and fit still work (the camera exists).
    expect(camera).not.toBeNull();
    const z0 = camera!.getZoom()!;
    await clickEl(byLabel(en.planShell.zoomIn));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
    // Nothing to switch off or veil: the layers menu offers only the names switch.
    await clickEl(byLabel(en.planShell.backgroundMenuImage));
    expect(document.body.querySelector('input[type="range"]')).toBeNull();
    expect(document.body.textContent).not.toContain(en.planShell.backgroundShowImage);
    expect(document.body.textContent).toContain(en.planObjects.showNames);
  });

  it("is localised in Lithuanian (menu labels)", async () => {
    await render(true, {}, lt as unknown as typeof en);
    expect(byLabel(lt.planShell.backgroundMenuImage)).not.toBeNull();
    expect(byLabel(lt.planShell.imageFit)).not.toBeNull();
  });
});

describe("image plan: veil, filters and the background toggle (AC1, AC3)", () => {
  it("the veil slider drives the veil and persists per garden", async () => {
    await render();
    await clickEl(byLabel(en.planShell.backgroundMenuImage));
    const slider = document.querySelector<HTMLInputElement>("input[type=range]")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(slider, "20");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector<HTMLElement>('[data-testid="map-veil"]')!.style.opacity).toBe(
      "0.2",
    );
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!)).toEqual({ veil: 20 });
  });

  it("filters hide and show object types over the image", async () => {
    await render();
    const chip = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(en.objectKinds.tree),
    )!;
    await clickEl(chip);
    expect(container.querySelector('[data-gj-object="tree1"]')).toBeNull();
    expect(container.querySelector('[data-gj-object="bed1"]')).not.toBeNull();
    await clickEl(chip);
    expect(container.querySelector('[data-gj-object="tree1"]')).not.toBeNull();
  });

  it("the toggle hides the image and keeps the camera, the objects and the view", async () => {
    await render();
    await clickEl(byLabel(en.planShell.zoomIn));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    const cam = camera;
    const state = { ...camera!.getState() };

    await clickEl(byLabel(en.planShell.backgroundMenuImage));
    await clickEl(document.querySelector("button[role=switch]"));
    expect(img()!.style.display).toBe("none");
    expect(container.querySelector('[data-testid="map-veil"]')).toBeNull();
    expect(camera).toBe(cam); // same camera object: nothing was recreated
    expect(camera!.getState()).toEqual(state);
    expect(container.querySelector('[data-gj-object="tree1"]')).not.toBeNull();
    expect(byLabel(en.planShell.zoomIn)!.disabled).toBe(false);
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!)).toMatchObject({
      background: false,
    });

    await clickEl(document.querySelector("button[role=switch]"));
    expect(img()!.style.display).toBe("");
    expect(container.querySelector('[data-testid="map-veil"]')).not.toBeNull();
    expect(camera!.getState()).toEqual(state);
  });

  it("a stored 'background off' applies on load", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ background: false }));
    await render();
    expect(img()!.style.display).toBe("none");
  });
});

describe("image plan: taps and gestures (AC2)", () => {
  it("a tap on an object badge selects it and neither pans nor taps the image", async () => {
    await render();
    const before = { ...camera!.getState() };
    const taps = vi.fn();
    camera!.onClick(taps);
    const badge = container.querySelector<HTMLElement>('button[data-gj-object="tree1"]')!;
    // The badge is not inside the pan surface, so its pointer events never reach it.
    expect(surface().contains(badge)).toBe(false);
    // A still press (inside the slop) is a tap: it selects and does not move the view.
    fire(badge, "pointerdown", 1, 100, 100, 5000);
    fire(badge, "pointermove", 1, 103, 100, 5010);
    fire(badge, "pointerup", 1, 103, 100, 5020);
    await clickEl(badge);
    await tapSettled();
    expect(card()).not.toBeNull();
    expect(camera!.getState()).toEqual(before);
    expect(taps).not.toHaveBeenCalled();
  });

  // #241 owner decision: a drag that starts on a badge pans the plan (it used to be swallowed).
  it("a drag starting on an object badge pans the image and does not select it", async () => {
    await render();
    const before = { ...camera!.getState() };
    const badge = container.querySelector<HTMLElement>('button[data-gj-object="tree1"]')!;
    expect(surface().contains(badge)).toBe(false);
    fire(badge, "pointerdown", 1, 100, 100, 5000);
    fire(badge, "pointermove", 1, 140, 100, 5010);
    fire(badge, "pointerup", 1, 140, 100, 5020);
    await clickEl(badge);
    await tapSettled();
    expect(card()).toBeNull();
    expect(camera!.getState().cx).not.toBe(before.cx);
  });

  it("a tap on an area (through the surface) selects it after the double-tap window", async () => {
    await render();
    const p = screenOf(3.5, 2.5);
    tapSurface(p.x, p.y);
    expect(card()).toBeNull(); // deferred
    await tapSettled();
    expect(card()).not.toBeNull();
    expect(card()!.textContent).toContain("Morkos");
  });

  it("a double tap zooms and does not select, place or deselect (justified deferral)", async () => {
    await render();
    const p = screenOf(3.5, 2.5);
    const z0 = camera!.getZoom()!;
    const a = ts + 1000;
    fire(surface(), "pointerdown", 1, p.x, p.y, a);
    fire(surface(), "pointerup", 1, p.x, p.y, a + 30);
    fire(surface(), "pointerdown", 2, p.x, p.y, a + 120);
    fire(surface(), "pointerup", 2, p.x, p.y, a + 150);
    await tapSettled();
    expect(card()).toBeNull();
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
  });

  it("a drag over an area pans and selects nothing", async () => {
    await render();
    const p = screenOf(3.5, 2.5);
    act(() => camera!.zoomAround(1.5, { x: 400, y: 300 }));
    const before = { ...camera!.getState() };
    fire(surface(), "pointerdown", 1, p.x, p.y, 9000);
    fire(surface(), "pointermove", 1, p.x - 30, p.y, 9010);
    fire(surface(), "pointermove", 1, p.x - 60, p.y, 9020);
    fire(surface(), "pointerup", 1, p.x - 60, p.y, 9030);
    await tapSettled();
    expect(camera!.getState().cx).not.toBe(before.cx);
    expect(card()).toBeNull();
  });

  it.each([0, 3])(
    "the move handle drags an object by the finger distance in metres (zoomed in %s levels)",
    async (levels) => {
      await render();
      if (levels) act(() => camera!.zoomAround(levels, { x: 400, y: 300 }));
      await clickEl(container.querySelector('button[data-gj-object="tree1"]'));
      const handle = container.querySelector<HTMLElement>('[data-gj-handle="move"]')!;
      const view = { ...camera!.getState() };
      const s = objectTransform(camera!.objectCamera()!, IMAGE_GARDEN_ORIGIN).s;
      fire(handle, "pointerdown", 1, 300, 300, 100);
      fire(handle, "pointermove", 1, 300 + 2 * s, 300, 110); // two metres east
      fire(handle, "pointerup", 1, 300 + 2 * s, 300, 120);
      await tapSettled();
      expect(updateObject).toHaveBeenCalledTimes(1);
      const patch = updateObject.mock.calls[0][2] as { geometry: { x: number; y: number } };
      expect(patch.geometry.x).toBeCloseTo(-1, 2); // -3 + 2
      expect(patch.geometry.y).toBeCloseTo(1, 2);
      expect(camera!.getState()).toEqual(view); // the image did not pan
    },
  );

  it("quick mark places a point where the finger lands, at fit zoom and zoomed in", async () => {
    await render();
    await act(async () => setMode({ type: "mark", kind: "tree" as ObjectKind }));
    expect(container.querySelector('[data-testid="quick-mark-bar"]')).not.toBeNull();
    const base = markedTrees();

    const p = screenOf(10, -5);
    tapSurface(p.x, p.y);
    await tapSettled();
    expect(markedTrees()).toBe(base + 1);

    act(() => camera!.zoomAround(3, { x: 400, y: 300 }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const q = screenOf(0.5, -0.5);
    tapSurface(q.x, q.y, 2);
    await tapSettled();
    expect(markedTrees()).toBe(base + 2);
    expect(createObjects).not.toHaveBeenCalled(); // saved on Done, as on the map
  });

  it("two quick nearby taps while marking place two points at once and never zoom", async () => {
    await render();
    await act(async () => setMode({ type: "mark", kind: "tree" as ObjectKind }));
    const base = markedTrees();
    const z0 = camera!.getZoom();
    const a = ts + 1000;
    fire(surface(), "pointerdown", 1, 400, 300, a);
    fire(surface(), "pointerup", 1, 400, 300, a + 30);
    fire(surface(), "pointerdown", 2, 440, 300, a + 100);
    fire(surface(), "pointerup", 2, 440, 300, a + 130);
    expect(markedTrees()).toBe(base + 2); // immediate, no wait
    await tapSettled();
    expect(markedTrees()).toBe(base + 2);
    expect(camera!.getZoom()).toBe(z0);
  });

  it("draw mode shows the aim mark over the image (camera present, no crosshair)", async () => {
    await render();
    await act(async () => setMode({ type: "draw", kind: "patch" as ObjectKind }));
    expect(container.querySelector('[data-testid="draw-bar"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="draw-aim"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="draw-crosshair"]')).toBeNull();
  });
});

describe("image plan: viewers (AC4)", () => {
  it("can pan and zoom, and see no edit handles or add UI", async () => {
    await render(false);
    expect(byLabel(en.planShell.zoomIn)!.disabled).toBe(false);
    const z0 = camera!.getZoom()!;
    act(() => camera!.zoomAround(1, { x: 400, y: 300 }));
    expect(camera!.getZoom()!).toBeGreaterThan(z0);
    // Arming quick mark does nothing for a viewer.
    await act(async () => setMode({ type: "mark", kind: "tree" as ObjectKind }));
    expect(container.querySelector('[data-testid="quick-mark-bar"]')).toBeNull();
    // Selecting shows the card without edit actions or handles.
    const badge = container.querySelector<HTMLElement>('button[data-gj-object="tree1"]')!;
    await clickEl(badge);
    expect(card()).not.toBeNull();
    expect(container.querySelector("[data-gj-handle]")).toBeNull();
    // The layers menu holds only the toggles and the veil: no scale or image editing.
    await act(async () => setMode(null));
    await clickEl(byLabel(en.planShell.backgroundMenuImage));
    const menu = document
      .querySelector("input[type=range]")!
      .closest("[data-radix-popper-content-wrapper]")!;
    expect(menu.querySelectorAll("button[role=switch]")).toHaveLength(2);
    expect(menu.querySelectorAll("input[type=range]")).toHaveLength(1);
    expect(menu.querySelectorAll("button:not([role=switch])")).toHaveLength(0);
  });

  it("an editor sees the edit handles for a selected object", async () => {
    await render(true);
    await clickEl(container.querySelector('button[data-gj-object="tree1"]'));
    expect(container.querySelector("[data-gj-handle]")).not.toBeNull();
  });
});
