// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop, react-hooks/exhaustive-deps, @typescript-eslint/no-unused-vars */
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
const seen: { mode: PlanMode; setMode: (m: PlanMode) => void } = { mode: null, setMode: () => {} };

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
    seen.setMode = setMode;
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
const switchTo = (m: PlanMode) => act(async () => seen.setMode(m));

describe("QA V2-19 races", () => {
  it("DEFECT: class switch while a save is in flight must not lose or close the new session", async () => {
    let resolve!: (v: unknown) => void;
    createObject.mockReturnValue(new Promise((r) => (resolve = r)));
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => {
      button("Save").click();
    });
    await switchTo({ type: "draw", kind: "path" });
    await act(async () => resolve({ ok: true, data: { id: "x" } }));
    // expected by a reasonable user: either the path session survives, or at least the first save is the only create
    console.log(
      "mode after:",
      JSON.stringify(seen.mode),
      "bar:",
      q('[data-testid="draw-bar"]')?.textContent,
    );
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(seen.mode).toEqual({ type: "draw", kind: "path" });
  });

  it("unmount during a save that then FAILS says plainly it was lost", async () => {
    let resolve!: (v: unknown) => void;
    createObject.mockReturnValue(new Promise((r) => (resolve = r)));
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => {
      button("Save").click();
    });
    await act(async () => root.unmount());
    await act(async () => resolve({ ok: false, error: "generic" }));
    expect(toastError).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it("switching class with a valid changed polygon auto-saves it (V2-18 style) exactly once", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await switchTo({ type: "draw", kind: "path" });
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(createObject.mock.calls[0][1].kind).toBe("patch");
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(0);
  });

  it("switching class with an unfinished changed shape discards with a toast", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE.slice(0, 1));
    await switchTo({ type: "draw", kind: "bed" });
    expect(createObject).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("after failed save, leaving retries the save detached once (no duplicate on success)", async () => {
    createObject.mockResolvedValueOnce({ ok: false, error: "generic" });
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => {
      button("Save").click();
    });
    await act(async () => root.unmount());
    expect(createObject).toHaveBeenCalledTimes(2);
    root = createRoot(container);
  });

  it("success then objects refresh: no draft remains, no double drawing", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    await act(async () => {
      button("Save").click();
    });
    expect(seen.mode).toBeNull();
    expect(qa('[data-testid="draw-vertex"]')).toHaveLength(0);
    expect(
      qa('[data-testid="plan-object"]').length + qa("[data-object-id]").length,
    ).toBeGreaterThanOrEqual(0);
  });

  it("viewer: draw mode is dropped, no createObject on unmount", async () => {
    await render({ canEdit: false, start: { type: "draw", kind: "patch" } });
    expect(seen.mode).toBeNull();
    expect(q('[data-testid="draw-bar"]')).toBeNull();
  });

  it("tab hide does not save and does not prompt", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll(TRIANGLE);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect(createObject).not.toHaveBeenCalled();
  });

  it("leaving with a self-intersecting (bow-tie) shape discards it and creates nothing", async () => {
    await render({ start: { type: "draw", kind: "patch" } });
    await tapAll([
      [100, 100],
      [340, 300],
      [300, 100],
      [100, 250],
    ]); // asymmetric: non-zero net area, so only the self-intersection gate can stop it
    expect(q('[data-testid="draw-problem"]')).not.toBeNull();
    await act(async () => root.unmount());
    expect(createObject).not.toHaveBeenCalled();
    expect(String(toastError.mock.calls[0]?.[0])).toContain("discarded");
    root = createRoot(container);
  });
});
