// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { localToScreen, objectTransform, type PlanObject } from "@/lib/plan/object-layer";
import { googlePlanCamera } from "@/lib/maps/google-camera";
import { PlanLayerContext } from "./plan-layer-context";
import { PlanObjectLayer } from "./plan-object-layer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const origin = { lat: 54.7, lng: 25.3 };
const initialCamera = { center: origin, zoom: 20, heading: 0 };

const objects: PlanObject[] = [
  {
    id: "lawn1",
    kind: "lawn",
    name: null,
    family: null,
    geometry: {
      type: "multipolygon",
      polygons: [
        {
          outer: [
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ],
          holes: [],
        },
      ],
    },
  },
  {
    id: "bed1",
    kind: "bed",
    name: "Morkos",
    family: "root",
    geometry: { type: "rect", x: 2, y: 2, w: 3, h: 1, rot: 90 },
  },
  {
    id: "tree1",
    kind: "tree",
    name: "Obelis",
    family: null,
    geometry: { type: "point", x: -3, y: 1 },
  },
  {
    id: "hedge1",
    kind: "hedge",
    name: null,
    family: null,
    geometry: {
      type: "line",
      points: [
        [0, 5],
        [8, 5],
      ],
    },
  },
];

class FakeRO {
  observe() {}
  disconnect() {}
}

function fakeMap() {
  const handlers = new Map<string, ((e?: unknown) => void)[]>();
  return {
    handlers,
    getCenter: () => ({ lat: () => origin.lat, lng: () => origin.lng }),
    getZoom: () => 20,
    getHeading: () => 0,
    addListener: (ev: string, fn: (e?: unknown) => void) => {
      handlers.set(ev, [...(handlers.get(ev) ?? []), fn]);
      return {
        remove: () =>
          handlers.set(
            ev,
            (handlers.get(ev) ?? []).filter((f) => f !== fn),
          ),
      };
    },
  };
}

let container: HTMLDivElement;
let root: Root;

function tree(
  props: Partial<Parameters<typeof PlanObjectLayer>[0]> = {},
  ctx: { map: unknown; showNames: boolean } = { map: null, showNames: false },
  messages: typeof en = en,
  locale = "en",
) {
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(PlanLayerContext.Provider, {
      // The Google-shaped fake goes through the adapter, exactly as PlanShell wires the live map.
      value: {
        ...ctx,
        map: ctx.map ? googlePlanCamera(ctx.map as google.maps.Map) : null,
      } as never,
      children: createElement(PlanObjectLayer, { objects, origin, initialCamera, ...props }),
    }),
  });
}

async function render(...args: Parameters<typeof tree>) {
  await act(async () => root.render(tree(...args)));
}

beforeEach(() => {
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

const q = (sel: string) => container.querySelector<HTMLElement>(sel);

describe("PlanObjectLayer", () => {
  it("is click-through: only point buttons take pointer events", async () => {
    await render({}, { map: fakeMap(), showNames: false });
    const layer = q("[data-testid=plan-object-layer]")!;
    expect(layer.className).toContain("pointer-events-none");
    expect(q("button[data-gj-object=tree1]")!.className).toContain("pointer-events-auto");
    expect(q("g[data-gj-object=bed1]")!.style.pointerEvents).toBe("none");
  });

  it("draws every object with accessible names from the catalog kinds", async () => {
    await render();
    expect(q("g[data-gj-object=lawn1]")!.getAttribute("aria-label")).toBe("Lawn");
    expect(q("g[data-gj-object=bed1]")!.getAttribute("aria-label")).toBe("Morkos, Bed");
    expect(q("button[data-gj-object=tree1]")!.getAttribute("aria-label")).toBe("Obelis, Tree");
    expect(q("g[data-gj-object=hedge1]")!.getAttribute("aria-label")).toBe("Hedge / fence");
  });

  it("paints lawn first and keeps points in a layer above the SVG", async () => {
    await render();
    const order = [...container.querySelectorAll("g[data-gj-object]")].map((n) =>
      n.getAttribute("data-gj-object"),
    );
    expect(order).toEqual(["lawn1", "bed1", "hedge1"]);
    const svg = q("svg")!;
    const point = q("button[data-gj-object=tree1]")!;
    expect(svg.compareDocumentPosition(point) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders the lawn distinctly (even-odd, dashed, translucent)", async () => {
    await render();
    const path = q("g[data-gj-object=lawn1] path")!;
    expect(path.getAttribute("fill-rule")).toBe("evenodd");
    expect(path.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(path.getAttribute("fill")).toBe("var(--object-lawn)");
    expect(Number(path.getAttribute("fill-opacity"))).toBeLessThan(0.3);
  });

  it("colours beds by plant family and other kinds by their object token", async () => {
    await render();
    expect(q("g[data-gj-object=bed1] path")!.getAttribute("fill")).toBe("var(--family-root)");
    expect(q("g[data-gj-object=hedge1] path")!.getAttribute("stroke")).toBe("var(--object-hedge)");
    expect(q("button[data-gj-object=tree1] span")!.style.backgroundColor).toContain(
      "--object-tree",
    );
  });

  it("gives points a hit area of at least 44px at any zoom", async () => {
    await render();
    const btn = q("button[data-gj-object=tree1]")!;
    expect(btn.style.width).toBe("44px");
    expect(btn.style.height).toBe("44px");
    // inside the upright wrapper, so 44 CSS px on screen whatever the zoom
    expect(btn.closest(".gj-up")!.getAttribute("style")).toContain("--gj-up");
  });

  it("writes the camera as two transforms and one upright variable", async () => {
    await render();
    const layer = q("[data-testid=plan-object-layer]")!;
    const container = q("[data-gj-wrap]")!.parentElement!;
    const m = container.style.transform;
    expect(m).toMatch(/^matrix\(/);
    const n = m.match(/-?[\d.e-]+/g)!.map(Number);
    expect(n[4]).toBeCloseTo(200, 2);
    expect(n[5]).toBeCloseTo(300, 2);
    expect(q("svg g")!.style.transform).toBe(m);
    expect(container.style.getPropertyValue("--gj-up")).toMatch(/^matrix\(/);
    expect(layer.style.visibility).toBe("visible");
  });

  it("stays hidden until the camera is known (no stacked items before layout)", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON() {},
    });
    await render();
    expect(q("[data-testid=plan-object-layer]")!.style.visibility).toBe("hidden");
  });

  it("follows map camera events without re-rendering items", async () => {
    const map = fakeMap();
    await render({}, { map, showNames: false });
    const before = q("button[data-gj-object=tree1]");
    const container = q("[data-gj-wrap]")!.parentElement!;
    const mBefore = container.style.transform;
    map.getCenter = () => ({ lat: () => origin.lat, lng: () => origin.lng + 0.00001 });
    await act(async () => {
      map.handlers.get("bounds_changed")!.forEach((f) => f());
    });
    expect(container.style.transform).not.toBe(mBefore);
    expect(q("button[data-gj-object=tree1]")).toBe(before);
  });

  it("culls points far outside the view and brings them back", async () => {
    const far: PlanObject = {
      id: "far",
      kind: "tree",
      name: null,
      family: null,
      geometry: { type: "point", x: 5000, y: 0 },
    };
    const map = fakeMap();
    await render({ objects: [...objects, far] }, { map, showNames: false });
    const wrap = q("[data-gj-wrap=far]")!;
    expect(wrap.style.display).toBe("none");
    expect(q("[data-gj-wrap=tree1]")!.style.display).toBe("");
    // pan east by ~5000 m (0.07 deg of longitude at this latitude)
    map.getCenter = () => ({ lat: () => origin.lat, lng: () => origin.lng + 0.0775 });
    await act(async () => {
      map.handlers.get("center_changed")!.forEach((f) => f());
    });
    expect(wrap.style.display).toBe("");
  });

  it("re-pins tilt to 0 when the map tilts", async () => {
    const map = Object.assign(fakeMap(), {
      tilt: 45,
      getTilt() {
        return this.tilt;
      },
      setTilt: vi.fn(),
    });
    await render({}, { map, showNames: false });
    await act(async () => {
      map.handlers.get("tilt_changed")!.forEach((f) => f());
    });
    expect(map.setTilt).toHaveBeenCalledWith(0);
  });

  describe("without a map (background off, no key, loading, failed)", () => {
    const click = async (lx: number, ly: number) => {
      const tr = objectTransform({ ...initialCamera, width: 400, height: 600 }, origin);
      const p = localToScreen(tr, lx, ly);
      const layer = q("[data-testid=plan-object-layer]")!;
      await act(async () => {
        layer.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: p.x, clientY: p.y }));
      });
    };

    it("takes taps itself", async () => {
      await render();
      expect(q("[data-testid=plan-object-layer]")!.className).toContain("pointer-events-auto");
    });

    it("selects a bed, then the lawn around it", async () => {
      const onSelect = vi.fn();
      await render({ onSelect });
      await click(2, 2);
      expect(onSelect).toHaveBeenLastCalledWith("bed1");
      await click(-8, -8);
      expect(onSelect).toHaveBeenLastCalledWith("lawn1");
    });

    it("selects nothing outside every shape and honours a lawn hole", async () => {
      const onSelect = vi.fn();
      const holey: PlanObject[] = [
        {
          ...objects[0],
          geometry: {
            type: "multipolygon",
            polygons: [
              {
                outer: [
                  [-10, -10],
                  [10, -10],
                  [10, 10],
                  [-10, 10],
                  [-10, -10],
                ],
                holes: [
                  [
                    [-4, -4],
                    [4, -4],
                    [4, 4],
                    [-4, 4],
                    [-4, -4],
                  ],
                ],
              },
            ],
          },
        },
      ];
      await render({ onSelect, objects: holey });
      await click(0, 0);
      await click(60, 60);
      expect(onSelect).not.toHaveBeenCalled();
      await click(8, 8);
      expect(onSelect).toHaveBeenCalledWith("lawn1");
    });

    it("selects a thin hedge within finger slop", async () => {
      const onSelect = vi.fn();
      await render({ onSelect });
      // hedge is 0.6 m wide; 0.8 m off the centreline is ~9 px at this zoom
      await click(4, 5.8);
      expect(onSelect).toHaveBeenLastCalledWith("hedge1");
    });

    it("does not double-fire for point taps", async () => {
      const onSelect = vi.fn();
      await render({ onSelect });
      await act(async () => q("button[data-gj-object=tree1]")!.click());
      expect(onSelect).toHaveBeenCalledTimes(1);
    });
  });

  it("draws a focus indicator separate from the object stroke (not overridden by it)", async () => {
    await render();
    for (const id of ["bed1", "lawn1", "hedge1"]) {
      const g = q(`g[data-gj-object=${id}]`)!;
      expect(g.querySelector("path[data-gj-focus=outer]")).not.toBeNull();
      const inner = g.querySelector("path[data-gj-focus=inner]")!;
      expect(inner.getAttribute("stroke")).toBe("#000");
      expect(inner.getAttribute("class")).toContain("[g:focus-visible>&]:opacity-100");
      expect((inner as SVGElement).style.strokeWidth).toBe("4px");
    }
  });

  it("emits selection for point taps and for map clicks on shapes", async () => {
    const map = fakeMap();
    const onSelect = vi.fn();
    await render({ onSelect }, { map, showNames: false });
    await act(async () => q("button[data-gj-object=tree1]")!.click());
    expect(onSelect).toHaveBeenLastCalledWith("tree1");

    // a click on the bed (local 2,2 -> lat/lng) selects the bed, not the lawn beneath
    const lat = origin.lat + 2 / 111_195;
    const lng = origin.lng + 2 / (111_195 * Math.cos((origin.lat * Math.PI) / 180));
    await act(async () => {
      map.handlers.get("click")!.forEach((f) => f({ latLng: { lat: () => lat, lng: () => lng } }));
    });
    expect(onSelect).toHaveBeenLastCalledWith("bed1");

    await act(async () => {
      map.handlers.get("click")!.forEach((f) =>
        f({
          latLng: {
            lat: () => origin.lat - 8 / 111_195,
            lng: () => origin.lng - 8 / (111_195 * Math.cos((origin.lat * Math.PI) / 180)),
          },
        }),
      );
    });
    expect(onSelect).toHaveBeenLastCalledWith("lawn1");
  });

  it("removes its map listeners on unmount", async () => {
    const map = fakeMap();
    await render({}, { map, showNames: false });
    expect(map.handlers.get("click")).toHaveLength(1);
    await act(async () => root.render(createElement("div")));
    expect(map.handlers.get("click")).toHaveLength(0);
    expect(map.handlers.get("bounds_changed")).toHaveLength(0);
  });

  it("shows names only when the setting is on", async () => {
    await render();
    expect(container.querySelectorAll("[data-gj-name]")).toHaveLength(0);
    await render({}, { map: null, showNames: true });
    const names = [...container.querySelectorAll("[data-gj-name]")].map((n) => n.textContent);
    expect(names.sort()).toEqual(["Morkos", "Obelis"]);
  });

  it("never lets the layer scroll: clip, preventScroll focus, scroll reset", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await render();
    const layer = q("[data-testid=plan-object-layer]")!;
    expect(layer.className).toContain("overflow-clip");
    expect(layer.className).not.toContain("overflow-hidden");

    const first = container.querySelector<HTMLElement>("[data-gj-object][tabindex='0']")!;
    await act(async () => {
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(focus).toHaveBeenCalled();
    for (const call of focus.mock.calls) expect(call[0]).toEqual({ preventScroll: true });

    // jsdom cannot scroll; emulate a browser that did and check it is undone.
    let left = 3890;
    let top = 12;
    Object.defineProperty(layer, "scrollLeft", {
      configurable: true,
      get: () => left,
      set: (v: number) => (left = v),
    });
    Object.defineProperty(layer, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (v: number) => (top = v),
    });
    await act(async () => {
      layer.dispatchEvent(new Event("scroll"));
    });
    expect([left, top]).toEqual([0, 0]);
  });

  it("marks the selected object", async () => {
    await render({ selectedId: "bed1" });
    expect(q("g[data-gj-object=bed1]")!.getAttribute("aria-pressed")).toBe("true");
    expect(q("g[data-gj-object=lawn1]")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("is one tab stop with arrow-key navigation and Enter to select", async () => {
    const onSelect = vi.fn();
    await render({ onSelect });
    const items = [...container.querySelectorAll<HTMLElement>("[data-gj-object]")];
    expect(items.filter((n) => n.tabIndex === 0)).toHaveLength(1);

    const first = items.find((n) => n.tabIndex === 0)!;
    await act(async () => first.focus());
    await act(async () => {
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(document.activeElement).not.toBe(first);
    expect(document.activeElement?.hasAttribute("data-gj-object")).toBe(true);

    const shape = q("g[data-gj-object=bed1]")!;
    await act(async () => {
      shape.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSelect).toHaveBeenLastCalledWith("bed1");
  });

  it("copes with 300 objects", async () => {
    const many: PlanObject[] = Array.from({ length: 300 }, (_, i) => ({
      id: `o${i}`,
      kind: i % 3 === 0 ? "tree" : "bed",
      name: null,
      family: null,
      geometry:
        i % 3 === 0
          ? { type: "point", x: (i % 20) * 2, y: Math.floor(i / 20) * 2 }
          : { type: "rect", x: (i % 20) * 2, y: Math.floor(i / 20) * 2, w: 1, h: 1, rot: i },
    }));
    await render({ objects: many });
    expect(container.querySelectorAll("[data-gj-object]")).toHaveLength(300);
  });

  it("localises labels in Lithuanian", async () => {
    await render({}, { map: null, showNames: false }, lt as unknown as typeof en, "lt");
    expect(q("g[data-gj-object=lawn1]")!.getAttribute("aria-label")).toBe(lt.objectKinds.lawn);
  });
});
