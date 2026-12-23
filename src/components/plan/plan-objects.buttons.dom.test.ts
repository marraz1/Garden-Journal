// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
// #131 / #190: only the primary button starts a handle drag or the card swipe.
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { PlanObject } from "@/lib/plan/object-layer";
import { objectTransform } from "@/lib/plan/object-layer";
import type { ObjectFacts } from "@/lib/plan/object-facts";

const updateObject = vi.fn();
const push = vi.fn();
vi.mock("@/actions/objects", () => ({ updateObject: (...a: unknown[]) => updateObject(...a) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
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
    id: "tree1",
    kind: "tree",
    name: "Obelis",
    family: null,
    geometry: { type: "point", x: -3, y: 1, r: 1 },
  },
];
const facts: Record<string, ObjectFacts> = {
  tree1: { catalogName: null, openTasks: 0, entries: 0, harvest: null },
};

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  updateObject.mockReset();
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
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(PlanLayerContext.Provider, {
          value: { map: null, showNames: false, visibleKinds: null } as never,
          children: createElement(PlanObjects, {
            gardenId: "g1",
            objects,
            facts,
            canEdit: true,
            origin,
            initialCamera,
          }),
        }),
      }),
    ),
  );
  await act(async () =>
    container.querySelector<HTMLElement>("button[data-gj-object=tree1]")!.click(),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const q = (sel: string) => container.querySelector<HTMLElement>(sel)!;
const wrapPos = (id: string) => q(`[data-gj-wrap="${id}"]`).style.transform;
const ptr = (el: Element, type: string, x: number, y: number, button: number) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button }));
  });
const scale = () =>
  objectTransform({ width: 400, height: 600, center: origin, zoom: 20, heading: 0 }, origin).s;

describe("handles ignore the non-primary buttons (#131)", () => {
  for (const [name, button] of [
    ["middle", 1],
    ["right", 2],
  ] as const) {
    for (const handle of ["move", "resize"] as const) {
      it(`${name} button on the ${handle} handle starts no drag and saves nothing`, async () => {
        const el = q(`[data-gj-handle=${handle}]`);
        const before = wrapPos("handle-move-tree1");
        await ptr(el, "pointerdown", 100, 100, button);
        await ptr(el, "pointermove", 100 + 2 * scale(), 100, button);
        expect(wrapPos("handle-move-tree1")).toBe(before); // no live preview
        await ptr(el, "pointerup", 100 + 2 * scale(), 100, button);
        expect(updateObject).not.toHaveBeenCalled();
      });
    }
  }

  it("the primary button still drags (guards are not over-broad)", async () => {
    updateObject.mockResolvedValue({ ok: true, data: { id: "tree1" } });
    const el = q("[data-gj-handle=move]");
    await ptr(el, "pointerdown", 100, 100, 0);
    await ptr(el, "pointermove", 100 + 2 * scale(), 100, 0);
    await ptr(el, "pointerup", 100 + 2 * scale(), 100, 0);
    expect(updateObject).toHaveBeenCalledTimes(1);
  });
});

describe("the peek card header swipe ignores the non-primary buttons (#131)", () => {
  for (const [name, button] of [
    ["middle", 1],
    ["right", 2],
  ] as const) {
    it(`${name} button then a long swipe up does not open the object page`, async () => {
      const header = q("[data-testid=plan-object-card-header]");
      await ptr(header, "pointerdown", 100, 300, button);
      await ptr(header, "pointerup", 100, 100, button);
      expect(push).not.toHaveBeenCalled();
    });
  }

  it("the primary button still opens it", async () => {
    const header = q("[data-testid=plan-object-card-header]");
    await ptr(header, "pointerdown", 100, 300, 0);
    await ptr(header, "pointerup", 100, 100, 0);
    expect(push).toHaveBeenCalledWith("/objects/tree1");
  });
});
