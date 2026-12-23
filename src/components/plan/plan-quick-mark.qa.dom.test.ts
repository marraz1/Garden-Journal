// @vitest-environment jsdom
// QA probes for V2-18 (data loss / consistency). Reuses the harness shape of plan-quick-mark.dom.test.ts.
/* eslint-disable react/no-children-prop */
import { act, createElement, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { PlanObject } from "@/lib/plan/object-layer";

const createObjects = vi.fn();
const deleteObject = vi.fn();
const toastError = vi.fn();
vi.mock("@/actions/objects", () => ({
  createObjects: (...a: unknown[]) => createObjects(...a),
  deleteObject: (...a: unknown[]) => deleteObject(...a),
  updateObject: vi.fn(),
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

class FakeRO {
  observe() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;
let setObjects: (o: PlanObject[]) => void = () => {};

function Harness() {
  const [mode, setMode] = useState<PlanMode>({ type: "mark", kind: "tree" });
  const [objects, set] = useState<PlanObject[]>([]);
  useEffect(() => {
    setObjects = set;
  }, [set]);
  return createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(PlanLayerContext.Provider, {
      value: { map: null, showNames: false, visibleKinds: null },
      children: createElement(PlanModeContext.Provider, {
        value: { mode, setMode },
        children: createElement(PlanObjects, {
          gardenId: "g1",
          objects,
          facts: {},
          canEdit: true,
          origin,
          initialCamera,
        }),
      }),
    }),
  });
}

const ok = (n: number, p = "s") => ({
  ok: true,
  data: { ids: Array.from({ length: n }, (_, i) => `${p}${i}`) },
});

beforeEach(() => {
  createObjects.mockReset();
  deleteObject.mockReset();
  toastError.mockReset();
  vi.stubGlobal("ResizeObserver", FakeRO);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb();
    return 1;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 4000,
    height: 600,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 4000,
    bottom: 600,
    toJSON() {},
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  createObjects.mockResolvedValue({ ok: true, data: { ids: [] } });
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const q = (sel: string) => container.querySelector<HTMLElement>(sel);
const layer = () => q('[data-testid="plan-object-layer"]')!;
const count = () => q('[data-testid="quick-mark-count"]')?.textContent ?? "";
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.includes(name) || b.getAttribute("aria-label") === name,
  )!;
const tap = (i: number) =>
  act(async () => {
    layer().dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 20 + i * 10, clientY: 300 }),
    );
  });
const press = (name: string) => act(async () => button(name).click());
const hide = () =>
  act(async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });

describe("QA V2-18", () => {
  it("chunks 250 marks into 100/100/50, in order, and Done leaves", async () => {
    createObjects.mockImplementation(async (_g: string, items: unknown[]) => ok(items.length));
    await act(async () => root.render(createElement(Harness)));
    for (let i = 0; i < 250; i++) await tap(i);
    expect(count()).toContain("Marked 250");
    await press("Done");
    expect(createObjects.mock.calls.map((c) => (c[1] as unknown[]).length)).toEqual([100, 100, 50]);
    expect(q('[data-testid="quick-mark-bar"]')).toBeNull();
  }, 120000);

  it("failure on the 2nd chunk keeps the rest as drafts; retry sends only those", async () => {
    createObjects
      .mockResolvedValueOnce(ok(100))
      .mockResolvedValueOnce({ ok: false, error: "generic" })
      .mockImplementation(async (_g: string, items: unknown[]) => ok(items.length));
    await act(async () => root.render(createElement(Harness)));
    for (let i = 0; i < 150; i++) await tap(i);
    await press("Done");
    expect(q('[data-testid="quick-mark-error"]')).not.toBeNull();
    expect(count()).toContain("Marked 150");
    await press("Done");
    expect(createObjects.mock.calls.map((c) => (c[1] as unknown[]).length)).toEqual([100, 50, 50]);
    expect(q('[data-testid="quick-mark-bar"]')).toBeNull();
  }, 120000);

  it("a saved mark that arrives in server objects is not drawn twice", async () => {
    createObjects.mockResolvedValue(ok(1, "srv"));
    await act(async () => root.render(createElement(Harness)));
    await tap(1);
    await hide();
    expect(container.querySelectorAll("button[data-gj-object]")).toHaveLength(1);
    await act(async () =>
      setObjects([
        {
          id: "srv0",
          kind: "tree",
          name: null,
          family: null,
          geometry: { type: "point", x: 0, y: 0, r: 1 },
        },
      ]),
    );
    expect(container.querySelectorAll("button[data-gj-object]")).toHaveLength(1);
    expect(count()).toContain("Marked 1");
  });

  it("DATA LOSS probe: a draft tapped while a hide-triggered save is in flight is still saved on leave", async () => {
    let release: (v: unknown) => void = () => {};
    createObjects
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
      .mockImplementation(async (_g: string, items: unknown[]) => ok(items.length, "late"));
    await act(async () => root.render(createElement(Harness)));
    await tap(1);
    await hide(); // save #1 in flight (1 mark)
    await tap(2); // new draft while in flight
    await act(async () => root.unmount()); // leave the plan
    await act(async () => release(ok(1)));
    const sent = createObjects.mock.calls.flatMap((c) => (c[1] as unknown[]).length);
    expect(sent.reduce((a, b) => a + b, 0)).toBe(2);
    root = createRoot(container);
  });

  it("leaving while the save fails: marks are gone (toast only)", async () => {
    createObjects.mockResolvedValue({ ok: false, error: "generic" });
    await act(async () => root.render(createElement(Harness)));
    await tap(1);
    await act(async () => root.unmount());
    expect(toastError).toHaveBeenCalled();
    expect(toastError.mock.calls[0][0]).toBe("1 mark was NOT saved.");
    root = createRoot(container);
  });

  it("keeps the type bar and the error text clear of Google's attribution and the map controls", async () => {
    createObjects.mockResolvedValue({ ok: false, error: "generic" });
    await act(async () => root.render(createElement(Harness)));
    await tap(1);
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("Done"))!
        .click();
    });
    const types = container.querySelector('[data-testid="quick-mark-types"]')!;
    expect(types.className).toContain("bottom-10");
    expect(types.className).not.toContain("bottom-0");
    const err = container.querySelector('[data-testid="quick-mark-error"]')!;
    expect(err.className).toContain("mr-[3.25rem]");
    // z-30 keeps it above the map controls; the cap keeps a long message from covering the map.
    expect(err.className).toMatch(/\bz-30\b/);
    expect(err.className).toContain("max-h-[30vh]");
    expect(err.className).toContain("overflow-y-auto");
  });
});
