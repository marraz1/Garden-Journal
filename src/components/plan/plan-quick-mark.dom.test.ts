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

const createObjects = vi.fn();
const deleteObject = vi.fn();
const updateObject = vi.fn();
const toastError = vi.fn();
vi.mock("@/actions/objects", () => ({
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
const initialCamera = { center: origin, zoom: 20, heading: 0 };
const existing: PlanObject[] = [
  {
    id: "tree1",
    kind: "tree",
    name: "Obelis",
    family: null,
    geometry: { type: "point", x: 30, y: 30, r: 1 },
  },
];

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
        start: opts.start === undefined ? { type: "mark", kind: "tree" } : opts.start,
        messages: opts.messages ?? en,
        locale: opts.locale ?? "en",
      }),
    ),
  );

beforeEach(() => {
  createObjects.mockReset();
  // Teardown unmounts with drafts still open, which saves them like a real leave would.
  createObjects.mockImplementation(async (_garden: string, items: unknown[]) => ({
    ok: true,
    data: { ids: items.map((_, i) => `srv-${i}`) },
  }));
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
const count = () => q('[data-testid="quick-mark-count"]')?.textContent ?? null;
const marksOf = (kind: string) => qa(`button[data-gj-object][data-kind=${kind}]`).length;
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.includes(name) || b.getAttribute("aria-label") === name,
  )!;
/** A tap on the empty map: a click on the layer itself, `i` * 10px apart. */
const tapMap = (i: number, y = 300) =>
  act(async () => {
    layer().dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 20 + i * 10, clientY: y }),
    );
  });
const press = (name: string) => act(async () => button(name).click());

describe("entering quick mark", () => {
  it("shows the top bar with type and counter, and the bottom type bar", async () => {
    await render();
    expect(q('[data-testid="quick-mark-bar"]')!.textContent).toContain("Marking trees");
    expect(count()).toBe("Marked 0 · add species and details later");
    const types = qa('[data-testid="quick-mark-types"] button[aria-pressed]');
    expect(types.map((b) => b.textContent)).toEqual(["Tree", "Bush", "Plant", "Other"]);
    expect(types[0].getAttribute("aria-pressed")).toBe("true");
  });

  it("is absent when no mode is armed", async () => {
    await render({ start: null });
    expect(q('[data-testid="quick-mark-bar"]')).toBeNull();
  });

  it("is absent for a viewer even if a mode is armed, and taps place nothing", async () => {
    await render({ canEdit: false });
    expect(q('[data-testid="quick-mark-bar"]')).toBeNull();
    await tapMap(1);
    expect(marksOf("tree")).toBe(1); // only the existing tree
    expect(createObjects).not.toHaveBeenCalled();
  });

  it("is localised", async () => {
    await render({ messages: lt as typeof en, locale: "lt" });
    expect(q('[data-testid="quick-mark-bar"]')!.textContent).toContain("Žymite medžius");
    expect(q('[data-testid="quick-mark-bar"]')!.textContent).toContain("Baigti");
  });
});

describe("tapping", () => {
  it("14 trees take 14 taps: each draws a tree at once, no form, nothing saved yet", async () => {
    await render();
    for (let i = 0; i < 14; i++) await tapMap(i);
    expect(marksOf("tree")).toBe(15); // 14 new + the existing one
    expect(count()).toContain("Marked 14");
    expect(container.querySelectorAll("input, textarea, form, [role=dialog]")).toHaveLength(0);
    expect(createObjects).not.toHaveBeenCalled();
  });

  it("does not open the peek card when an existing object is activated", async () => {
    await render();
    await act(async () => q<HTMLButtonElement>("button[data-gj-object=tree1]")!.click());
    expect(q('[data-testid="plan-object-card"]')).toBeNull();
  });

  it("counts a double tap once", async () => {
    await render();
    await tapMap(1);
    await tapMap(1);
    expect(count()).toContain("Marked 1");
  });

  it("marks at the map centre from the crosshair button, fanning out on repeats", async () => {
    await render();
    await press("Mark at the map centre");
    await press("Mark at the map centre");
    await press("Mark at the map centre");
    expect(count()).toContain("Marked 3");
    const xs = qa("[data-gj-wrap^=qm-]").map((w) => w.style.transform);
    expect(new Set(xs).size).toBe(3);
  });
});

describe("undo", () => {
  it("removes the last mark, repeatedly, and is disabled at zero", async () => {
    await render();
    expect(button("Undo").hasAttribute("disabled")).toBe(true);
    for (let i = 0; i < 3; i++) await tapMap(i);
    await press("Undo");
    expect(count()).toContain("Marked 2");
    await press("Undo");
    await press("Undo");
    expect(count()).toContain("Marked 0");
    expect(marksOf("tree")).toBe(1);
    expect(button("Undo").hasAttribute("disabled")).toBe(true);
    expect(createObjects).not.toHaveBeenCalled();
  });
});

describe("switching type", () => {
  it("keeps quick mark active and marks the new type", async () => {
    await render();
    await tapMap(1);
    await press("Bush");
    expect(q('[data-testid="quick-mark-bar"]')!.textContent).toContain("Marking bushes");
    expect(button("Bush").getAttribute("aria-pressed")).toBe("true");
    await tapMap(2);
    expect(marksOf("bush")).toBe(1);
    expect(count()).toContain("Marked 2");
    expect(seen.mode).toEqual({ type: "mark", kind: "bush" });
  });
});

describe("saving", () => {
  it("sends every mark in one createObjects call on Done, then leaves the mode", async () => {
    createObjects.mockResolvedValue({ ok: true, data: { ids: ["a", "b", "c"] } });
    await render();
    await tapMap(1);
    await press("Bush");
    await tapMap(2);
    await press("Plant");
    await tapMap(3);
    await press("Done");
    expect(createObjects).toHaveBeenCalledTimes(1);
    expect(createObjects).toHaveBeenCalledWith("g1", [
      {
        kind: "tree",
        geometry: { type: "point", x: expect.any(Number), y: expect.any(Number), r: 2 },
      },
      {
        kind: "bush",
        geometry: { type: "point", x: expect.any(Number), y: expect.any(Number), r: 0.75 },
      },
      {
        kind: "plant",
        geometry: { type: "point", x: expect.any(Number), y: expect.any(Number), r: 0.25 },
      },
    ]);
    expect(seen.mode).toBeNull();
    expect(q('[data-testid="quick-mark-bar"]')).toBeNull();
  });

  it("ignores a map tap while Done is saving, so the count matches what was saved", async () => {
    let release!: (v: unknown) => void;
    createObjects.mockImplementation(
      (_g: string, items: unknown[]) =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, data: { ids: items.map((_, i) => `s${i}`) } });
        }),
    );
    await render();
    await tapMap(1);
    await tapMap(2);
    await press("Done");
    await tapMap(5); // during the save
    await press("Mark at the map centre"); // the crosshair button too
    expect(count()).toContain("Marked 2");
    await act(async () => release(undefined));
    expect(createObjects).toHaveBeenCalledTimes(1);
    expect((createObjects.mock.calls[0][1] as unknown[]).length).toBe(2);
  });

  it("takes taps again after a failed save", async () => {
    createObjects.mockResolvedValueOnce({ ok: false, error: "generic" });
    await render();
    await tapMap(1);
    await press("Done");
    await tapMap(2);
    expect(count()).toContain("Marked 2");
  });

  it("keeps the bar readable at 375 px: nothing is cut off or scrolls sideways", async () => {
    await render();
    const bar = q('[data-testid="quick-mark-bar"]')!;
    expect(bar.querySelectorAll(".truncate")).toHaveLength(0);
    const types = q('[data-testid="quick-mark-types"]')!;
    expect(types.querySelector(".overflow-x-auto")).toBeNull();
    expect(types.querySelector(".flex-wrap")).not.toBeNull();
    // The hint sits in the same flow column as the bar: a wrapping count pushes it down, nothing covers it.
    const hint = q('[data-testid="quick-mark-top"]')!.children[1] as HTMLElement;
    expect(hint.contains(bar)).toBe(false);
    // flex-col is what stacks them; as a block the gap-2 spacing is lost and a wrapping bar overlaps.
    expect(bar.parentElement!.className).toMatch(/\bflex\b/);
    expect(bar.parentElement!.className).toMatch(/\bflex-col\b/);
    expect(hint.parentElement).toBe(bar.parentElement);
    expect(bar.className).not.toMatch(/\babsolute\b/);
    expect(hint.className).not.toMatch(/\babsolute\b/);
    expect(button("Mark at the map centre").className).toContain("shrink-0");
  });

  it("Done with nothing marked just leaves", async () => {
    await render();
    await press("Done");
    expect(createObjects).not.toHaveBeenCalled();
    expect(seen.mode).toBeNull();
  });

  it("on failure shows the error, keeps the marks and the mode, and Done retries", async () => {
    createObjects.mockResolvedValueOnce({ ok: false, error: "generic" });
    await render();
    await tapMap(1);
    await tapMap(2);
    await press("Done");
    expect(q('[role="alert"]')!.textContent).toContain("Not saved");
    expect(toastError).toHaveBeenCalled();
    expect(count()).toContain("Marked 2");
    expect(marksOf("tree")).toBe(3);
    expect(seen.mode).toEqual({ type: "mark", kind: "tree" });

    createObjects.mockResolvedValueOnce({ ok: true, data: { ids: ["a", "b"] } });
    await press("Done");
    expect(createObjects).toHaveBeenCalledTimes(2);
    expect(createObjects.mock.calls[1][1]).toHaveLength(2);
    expect(seen.mode).toBeNull();
  });

  it("treats a thrown action like a failure and keeps the marks", async () => {
    createObjects.mockRejectedValueOnce(new Error("network"));
    await render();
    await tapMap(1);
    await press("Done");
    expect(q('[role="alert"]')).not.toBeNull();
    expect(count()).toContain("Marked 1");
  });

  it("saves drafts when the plan is left mid-way", async () => {
    createObjects.mockResolvedValue({ ok: true, data: { ids: ["a", "b"] } });
    await render();
    await tapMap(1);
    await tapMap(2);
    await act(async () => root.unmount());
    expect(createObjects).toHaveBeenCalledTimes(1);
    expect(createObjects.mock.calls[0][1]).toHaveLength(2);
    root = createRoot(container);
  });

  it("saves drafts when the tab is hidden, and undo then deletes the stored mark", async () => {
    createObjects.mockResolvedValue({ ok: true, data: { ids: ["srv-1"] } });
    deleteObject.mockResolvedValue({ ok: true, data: undefined });
    await render();
    await tapMap(1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(createObjects).toHaveBeenCalledTimes(1);
    await press("Undo");
    expect(deleteObject).toHaveBeenCalledWith("g1", "srv-1");
    expect(count()).toContain("Marked 0");
  });

  it("asks the browser to confirm a full unload while drafts exist", async () => {
    await render();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await tapMap(1);
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("keeps the mark when deleting a stored one fails", async () => {
    createObjects.mockResolvedValue({ ok: true, data: { ids: ["srv-1"] } });
    deleteObject.mockResolvedValue({ ok: false, error: "forbidden" });
    await render();
    await tapMap(1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await press("Undo");
    expect(toastError).toHaveBeenCalled();
    expect(count()).toContain("Marked 1");
  });
});
