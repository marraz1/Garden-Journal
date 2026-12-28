// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { PlanObject } from "@/lib/plan/object-layer";
import { localToScreen, objectTransform } from "@/lib/plan/object-layer";
import type { ObjectFacts } from "@/lib/plan/object-facts";

const updateObject = vi.fn();
const toastError = vi.fn();
const push = vi.fn();
vi.mock("@/actions/objects", () => ({ updateObject: (...a: unknown[]) => updateObject(...a) }));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));
vi.mock("@/i18n/navigation", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
      h("a", { href, ...rest }, children),
    useRouter: () => ({ push }),
  };
});

import { PlanLayerContext } from "./plan-layer-context";
import { PlanObjects } from "./plan-objects";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const origin = { lat: 54.7, lng: 25.3 };
const initialCamera = { center: origin, zoom: 20, heading: 0 };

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
            [-20, -20],
            [20, -20],
            [20, 20],
            [-20, 20],
            [-20, -20],
          ],
          holes: [],
        },
      ],
    },
  },
];
const facts: Record<string, ObjectFacts> = {
  tree1: {
    catalogName: "Obelis (Malus)",
    openTasks: 2,
    entries: 5,
    harvest: { year: 2026, kg: 12.5 },
  },
};

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;

let visibleKinds: ReadonlySet<string> | null = null;

function tree(canEdit: boolean, messages: typeof en = en, locale = "en") {
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(PlanLayerContext.Provider, {
      value: { map: null, showNames: false, visibleKinds } as never,
      children: createElement(PlanObjects, {
        gardenId: "g1",
        objects,
        facts,
        canEdit,
        origin,
        initialCamera,
      }),
    }),
  });
}

const render = (canEdit: boolean, messages: typeof en = en, locale = "en") =>
  act(async () => root.render(tree(canEdit, messages, locale)));

beforeEach(() => {
  visibleKinds = null;
  updateObject.mockReset();
  toastError.mockReset();
  push.mockReset();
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel);
const qa = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const card = () => q('[data-testid="plan-object-card"]');
const tap = (id: string) => act(async () => q(`button[data-gj-object=${id}]`)!.click());
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
const pointer = (el: Element, type: string, x: number, y: number) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
  });
const wrapPos = (id: string) => q(`[data-gj-wrap="${id}"]`)!.style.transform;
const tr = () =>
  objectTransform({ width: 400, height: 600, center: origin, zoom: 20, heading: 0 }, origin);

describe("type filters", () => {
  it("draws only the visible types and always keeps the lawn", async () => {
    visibleKinds = new Set(["bed", "lawn"]);
    await render(true);
    expect(q("button[data-gj-object=tree1]")).toBeNull();
    expect(q("[data-gj-object=bed1]")).not.toBeNull();
    expect(q("[data-gj-object=lawn1]")).not.toBeNull();
  });

  it("closes the card of an object whose type is switched off", async () => {
    await render(true);
    await tap("tree1");
    expect(card()).not.toBeNull();
    visibleKinds = new Set(["bed", "lawn"]);
    await render(true);
    expect(card()).toBeNull();
    expect(q("[data-testid^=handle-]")).toBeNull();
  });

  it("does not reopen the card when the type is switched back on (QA)", async () => {
    await render(true);
    await tap("tree1");
    expect(card()).not.toBeNull();
    visibleKinds = new Set(["bed", "lawn"]);
    await render(true);
    visibleKinds = null;
    await render(true);
    expect(q("button[data-gj-object=tree1]")).not.toBeNull();
    expect(card()).toBeNull();
    expect(q("[data-testid^=handle-]")).toBeNull();
  });
});

describe("peek card", () => {
  it("opens on tap with icon, name, kind, dimensions, counts, harvest and the actions", async () => {
    await render(true);
    expect(card()).toBeNull();
    await tap("tree1");
    const c = card()!;
    expect(c.getAttribute("role")).toBe("dialog");
    expect(c.getAttribute("aria-modal")).toBe("false");
    expect(c.textContent).toContain("Obelis");
    expect(c.textContent).toContain("Tree");
    expect(c.textContent).toContain("Obelis (Malus)");
    expect(c.textContent).toContain("Ø 2 m");
    expect(c.textContent).toContain("12.5 kg (2026)");
    const labelled = document.getElementById(c.getAttribute("aria-labelledby")!);
    expect(labelled?.textContent).toBe("Obelis");
    expect(c.querySelector("svg")).not.toBeNull();
    expect(c.querySelector<HTMLAnchorElement>("a[href='/objects/tree1']")?.textContent).toBe(
      "Open",
    );
    expect(c.querySelector("a[href='/objects/tree1/edit']")?.textContent).toBe("Edit");
    expect([...c.querySelectorAll("button")].some((b) => b.textContent === "Move")).toBe(true);
    // focus moves into the card
    expect(document.activeElement).toBe(c);
  });

  it("shows zero counts and 'none logged' for an object without facts", async () => {
    await render(true);
    await act(async () => {
      container.querySelector<HTMLElement>("[data-testid=plan-object-layer]")!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: localToScreen(tr(), 2, 2).x,
          clientY: localToScreen(tr(), 2, 2).y,
        }),
      );
    });
    expect(card()!.textContent).toContain("Morkos");
    expect(card()!.textContent).toContain("3 × 1 m");
    expect(card()!.textContent).toContain("None logged");
  });

  it("sits above Google's bottom strip on phones and is a side panel on md+", async () => {
    await render(true);
    await tap("tree1");
    const cls = card()!.className;
    expect(cls).toContain("bottom-10");
    expect(cls).toContain("md:right-16");
    expect(cls).toContain("md:w-80");
    expect(cls).not.toContain("bottom-0 ");
  });

  it("pins the actions below a scrolling body and docks as a side column in short landscape", async () => {
    await render(true);
    await tap("tree1");
    const c = card()!;
    const body = q('[data-testid="plan-object-card-body"]')!;
    const actions = q('[data-testid="plan-object-card-actions"]')!;
    // Only the details scroll; the card itself does not, so the actions are never clipped.
    expect(body.className).toContain("overflow-y-auto");
    expect(body.contains(c.querySelector("dl"))).toBe(true);
    expect(body.contains(actions)).toBe(false);
    expect(actions.className).toContain("shrink-0");
    expect(c.className).toContain("overflow-hidden");
    expect(c.className).toContain("md:overflow-y-auto");
    // Open, Edit and Move share one non-wrapping row on phones, 44px high each.
    expect(actions.className.split(" ")).not.toContain("flex-wrap");
    expect(actions.className).toContain("md:flex-wrap");
    const targets = [...actions.querySelectorAll<HTMLElement>("a, button")];
    expect(targets.map((e) => e.textContent)).toEqual(["Open", "Edit", "Move"]);
    for (const el of targets) {
      expect(el.className).toContain("h-11");
      expect(el.className).toContain("whitespace-nowrap");
      expect(el.className).toContain("text-base");
    }
    // Short landscape (phones on their side, below md): a right-hand column that leaves the
    // map's left side and its handles free, like the draw chrome.
    for (const k of [
      "max-md:landscape-short:right-2",
      "max-md:landscape-short:top-[7.5rem]",
      "max-md:landscape-short:overflow-y-auto",
      "max-md:landscape-short:bottom-10",
      "max-md:landscape-short:max-h-none",
      "max-md:landscape-short:w-[min(22rem,50%)]",
    ])
      expect(c.className).toContain(k);
    // Docked below the one-row toolbar (4.5rem + 44px + gap), never inside it.
    expect(c.className).not.toContain("landscape-short:top-[4.5rem]");
    // Details scroll with the column there and the actions stick to its bottom edge.
    expect(body.className).toContain("max-md:landscape-short:overflow-visible");
    // Only on screens 360px tall or more: below that the column is ~80px, a pinned row would
    // hide the title and Close, so the actions scroll with the content instead.
    expect(actions.className).toContain(
      "max-md:landscape-short:[@media(min-height:22.5rem)]:sticky",
    );
    expect(actions.className.split(" ")).not.toContain("max-md:landscape-short:sticky");
    expect(actions.className).toContain("max-md:landscape-short:bottom-0");
    // No icons on phones; they come back at md+ (old size-4).
    for (const svg of actions.querySelectorAll("svg")) {
      const cls = svg.getAttribute("class") ?? "";
      expect(cls).toContain("max-md:hidden");
      expect(cls).toContain("size-4");
    }
    expect(actions.querySelectorAll("svg").length).toBe(2);
    // Phone-only compaction is scoped below md; md+ keeps wrap-friendly flex-1 buttons.
    for (const el of targets) {
      const t = el.className.split(" ");
      expect(t).toContain("flex-1");
      for (const k of ["max-md:min-w-0", "max-md:flex-auto", "max-md:gap-0", "max-md:px-1"])
        expect(t).toContain(k);
      for (const bare of ["min-w-0", "flex-auto", "gap-0", "px-1", "px-1.5"])
        expect(t).not.toContain(bare);
    }
    expect(actions.className.split(" ")).toEqual(
      expect.arrayContaining(["gap-1", "md:flex-wrap", "md:gap-2"]),
    );
    // The md+ side panel is unchanged.
    for (const k of ["md:top-[7.5rem]", "md:right-16", "md:bottom-10", "md:max-h-none", "md:w-80"])
      expect(c.className).toContain(k);
  });

  it("closes with Escape (focus back on the object), the close button, and a tap on empty map", async () => {
    await render(true);
    await tap("tree1");
    await key(document.body, "Escape");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(q("button[data-gj-object=tree1]"));

    await tap("tree1");
    await act(async () =>
      qa("button")
        .find((b) => b.getAttribute("aria-label") === "Close")!
        .click(),
    );
    expect(card()).toBeNull();

    await tap("tree1");
    await act(async () => {
      q("[data-testid=plan-object-layer]")!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, clientX: 390, clientY: 590 }),
      );
    });
    expect(card()).toBeNull();
  });

  it("opens the full object page on a swipe up, not on a short drag", async () => {
    await render(true);
    await tap("tree1");
    const header = q("[data-testid=plan-object-card-header]")!;
    await pointer(header, "pointerdown", 100, 300);
    await pointer(header, "pointerup", 100, 280);
    expect(push).not.toHaveBeenCalled();
    await pointer(header, "pointerdown", 100, 300);
    await pointer(header, "pointerup", 100, 200);
    expect(push).toHaveBeenCalledWith("/objects/tree1");
  });

  it("works in Lithuanian", async () => {
    await render(false, lt as unknown as typeof en, "lt");
    await tap("tree1");
    expect(card()!.textContent).toContain("Žiūrovas · tik peržiūra");
    expect(card()!.textContent).toContain("Atidaryti");
  });
});

describe("role gating", () => {
  it("viewers get the view-only tag, no edit, no move, no handles", async () => {
    await render(false);
    await tap("tree1");
    const c = card()!;
    expect(c.textContent).toContain("Viewer · view only");
    expect(c.querySelector("a[href$='/edit']")).toBeNull();
    expect([...c.querySelectorAll("button")].some((b) => b.textContent === "Move")).toBe(false);
    expect(qa("[data-gj-handle]")).toHaveLength(0);
    expect(c.querySelector("a[href='/objects/tree1']")).not.toBeNull();
  });

  it("editors do not see the viewer tag", async () => {
    await render(true);
    await tap("tree1");
    expect(card()!.textContent).not.toContain("view only");
  });

  it("the derived lawn can be opened but not edited or moved", async () => {
    await render(true);
    await act(async () => {
      q("[data-testid=plan-object-layer]")!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: localToScreen(tr(), 15, -15).x,
          clientY: localToScreen(tr(), 15, -15).y,
        }),
      );
    });
    expect(card()).not.toBeNull();
    expect(qa("[data-gj-handle]")).toHaveLength(0);
    expect(card()!.querySelector("a[href$='/edit']")).toBeNull();
  });
});

describe("handles", () => {
  it("appear only for the selected object, with 44px targets and labels", async () => {
    await render(true);
    expect(qa("[data-gj-handle]")).toHaveLength(0);
    await tap("tree1");
    const hs = qa("[data-gj-handle]");
    expect(hs.map((h) => h.getAttribute("data-gj-handle"))).toEqual(["move", "resize"]);
    for (const h of hs) {
      expect(h.style.width).toBe("44px");
      expect(h.style.touchAction || h.className).toContain("touch-none");
      expect(h.getAttribute("aria-label")).toMatch(/Obelis/);
    }
  });

  it("a rect gets a move handle and four corner handles", async () => {
    await render(true);
    await act(async () => {
      q("[data-testid=plan-object-layer]")!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: localToScreen(tr(), 2, 2).x,
          clientY: localToScreen(tr(), 2, 2).y,
        }),
      );
    });
    expect(qa("[data-gj-handle=move]")).toHaveLength(1);
    expect(qa("[data-gj-handle=resize]")).toHaveLength(4);
  });

  it("a pointer drag moves the object live and saves ONE geometry patch", async () => {
    updateObject.mockResolvedValue({ ok: true, data: { id: "tree1" } });
    await render(true);
    await tap("tree1");
    const before = wrapPos("handle-move-tree1");
    const handle = q("[data-gj-handle=move]")!;
    const s = tr().s;
    await pointer(handle, "pointerdown", 100, 100);
    await pointer(handle, "pointermove", 100 + 2 * s, 100);
    expect(wrapPos("handle-move-tree1")).not.toBe(before);
    expect(updateObject).not.toHaveBeenCalled();
    await pointer(handle, "pointerup", 100 + 2 * s, 100);
    expect(updateObject).toHaveBeenCalledTimes(1);
    const [gid, id, patch] = updateObject.mock.calls[0];
    expect([gid, id]).toEqual(["g1", "tree1"]);
    expect(patch.geometry).toMatchObject({ type: "point", x: -1, y: 1, r: 1 });
  });

  it("resizing a point sends only diameterM", async () => {
    updateObject.mockResolvedValue({ ok: true, data: { id: "tree1" } });
    await render(true);
    await tap("tree1");
    const handle = q("[data-gj-handle=resize]")!;
    const s = tr().s;
    await pointer(handle, "pointerdown", 100, 100);
    await pointer(handle, "pointermove", 100 + 1 * s, 100);
    await pointer(handle, "pointerup", 100 + 1 * s, 100);
    expect(updateObject).toHaveBeenCalledTimes(1);
    expect(updateObject.mock.calls[0][2]).toEqual({ diameterM: 4 });
  });

  it("a drag that goes nowhere saves nothing", async () => {
    await render(true);
    await tap("tree1");
    const handle = q("[data-gj-handle=move]")!;
    await pointer(handle, "pointerdown", 100, 100);
    await pointer(handle, "pointerup", 100, 100);
    expect(updateObject).not.toHaveBeenCalled();
  });

  it("arrow keys nudge by 10 cm (1 m with Shift) and save once after a pause", async () => {
    vi.useFakeTimers();
    updateObject.mockResolvedValue({ ok: true, data: { id: "tree1" } });
    await render(true);
    await tap("tree1");
    const handle = q("[data-gj-handle=move]")!;
    await key(handle, "ArrowRight");
    await key(handle, "ArrowRight");
    await key(handle, "ArrowRight", { shiftKey: true });
    expect(updateObject).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(updateObject).toHaveBeenCalledTimes(1);
    const g = updateObject.mock.calls[0][2].geometry;
    expect(g.x).toBeCloseTo(-3 + 0.1 + 0.1 + 1, 2);
    expect(g.y).toBeCloseTo(1, 2);
  });

  it("arrow keys on a resize handle change the size", async () => {
    vi.useFakeTimers();
    updateObject.mockResolvedValue({ ok: true, data: { id: "tree1" } });
    await render(true);
    await tap("tree1");
    await key(q("[data-gj-handle=resize]")!, "ArrowRight", { shiftKey: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(updateObject.mock.calls[0][2]).toEqual({ diameterM: 3 });
  });

  it("a failed save reverts the object and shows an error toast", async () => {
    updateObject.mockResolvedValue({ ok: false, error: "forbidden" });
    await render(true);
    await tap("tree1");
    const original = wrapPos("handle-move-tree1");
    const handle = q("[data-gj-handle=move]")!;
    const s = tr().s;
    await pointer(handle, "pointerdown", 100, 100);
    await pointer(handle, "pointermove", 100 + 2 * s, 100);
    expect(wrapPos("handle-move-tree1")).not.toBe(original);
    await pointer(handle, "pointerup", 100 + 2 * s, 100);
    await act(async () => {});
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError.mock.calls[0][0]).toBe("The change was not saved and has been undone.");
    expect(toastError.mock.calls[0][1].description).toBe("You do not have permission for this");
    expect(wrapPos("handle-move-tree1")).toBe(original);
  });

  it("a thrown request is a generic error and also reverts", async () => {
    updateObject.mockRejectedValue(new Error("offline"));
    await render(true);
    await tap("tree1");
    const original = wrapPos("handle-move-tree1");
    const handle = q("[data-gj-handle=move]")!;
    await pointer(handle, "pointerdown", 100, 100);
    await pointer(handle, "pointermove", 160, 100);
    await pointer(handle, "pointerup", 160, 100);
    await act(async () => {});
    expect(toastError.mock.calls[0][1].description).toBe("Something went wrong. Please try again.");
    expect(wrapPos("handle-move-tree1")).toBe(original);
  });

  it("a drag on a handle never reaches the map (pointer events stop there)", async () => {
    await render(true);
    await tap("tree1");
    const seen = vi.fn();
    document.body.addEventListener("pointerdown", seen);
    await pointer(q("[data-gj-handle=move]")!, "pointerdown", 100, 100);
    expect(seen).not.toHaveBeenCalled();
    document.body.removeEventListener("pointerdown", seen);
  });

  it("Move in the card hands focus to the move handle", async () => {
    await render(true);
    await tap("tree1");
    await act(async () =>
      [...card()!.querySelectorAll("button")].find((b) => b.textContent === "Move")!.click(),
    );
    expect(document.activeElement).toBe(q("[data-gj-handle=move]"));
    expect(q("[role=status]")!.textContent).toContain("Obelis");
  });
});
