// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { PlanList } from "./plan-list";
import { PlanShell } from "./plan-shell";

const h = vi.hoisted(() => ({
  mapMounts: 0,
  mapUnmounts: 0,
  fakeMap: {
    zoom: 18,
    getZoom() {
      return this.zoom;
    },
    setZoom: undefined as unknown as (z: number) => void,
    panTo: undefined as unknown as (c: unknown) => void,
  },
  toastError: undefined as unknown as (m: string) => void,
  theme: undefined as string | undefined,
  apiStatus: "LOADED" as string,
}));

vi.mock("@/i18n/navigation", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
      h("a", { href, ...rest }, children),
  };
});

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: h.theme }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (m: string) => h.toastError(m),
  },
}));

vi.mock("@vis.gl/react-google-maps", async () => {
  const React = await import("react");
  return {
    APIProvider: (props: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, props.children),
    useApiLoadingStatus: () => h.apiStatus,
    useMap: () => h.fakeMap,
    Map: () => {
      React.useEffect(() => {
        h.mapMounts++;
        return () => {
          h.mapUnmounts++;
        };
      }, []);
      return React.createElement("div", { "data-testid": "map" });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config = { apiKey: "test-not-real" };
type Props = Partial<ComponentProps<typeof PlanShell>>;

let container: HTMLDivElement;
let root: Root;

function tree(props: Props, messages: typeof en = en, locale = "en") {
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(PlanShell, {
      gardenId: "g1",
      center: { lat: 54.7, lng: 25.3 },
      zoom: 19,
      mapsConfig: config,
      ...props,
    }),
  });
}

async function flush() {
  for (let i = 0; i < 20; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
}

async function render(props: Props = {}, messages: typeof en = en, locale = "en") {
  await act(async () => root.render(tree(props, messages, locale)));
  await flush();
}

const byLabel = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const byText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text) ?? null;
const click = (el: Element | null) =>
  act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  h.mapMounts = 0;
  h.mapUnmounts = 0;
  h.fakeMap.zoom = 18;
  h.fakeMap.setZoom = vi.fn((z: number) => {
    h.fakeMap.zoom = z;
  });
  h.fakeMap.panTo = vi.fn();
  h.toastError = vi.fn();
  h.theme = undefined;
  h.apiStatus = "LOADED";
  window.localStorage.clear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("full-screen shell", () => {
  it("fills the viewport between header and tab bar and the page cannot scroll", async () => {
    await render();
    const shell = container.querySelector("[data-testid=plan-shell]")!;
    expect(shell.className).toContain("fixed");
    expect(shell.className).toContain("inset-x-0");
    expect(shell.className).toContain("top-0");
    // header is z-30 and tab bar z-40: both stay above the map shell
    expect(shell.className).toContain("z-20");
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("restores page scrolling on unmount", async () => {
    document.documentElement.style.overflow = "auto";
    await render();
    expect(document.documentElement.style.overflow).toBe("hidden");
    await act(async () => root.render(createElement("div")));
    expect(document.documentElement.style.overflow).toBe("auto");
    document.documentElement.style.overflow = "";
  });

  it("ends above the bottom tab bar so Google's attribution strip is never covered", async () => {
    await render();
    const cls = container.querySelector("[data-testid=plan-shell]")!.className;
    expect(cls).toContain("bottom-[calc(5rem+env(safe-area-inset-bottom))]");
    // floating controls are top-anchored: nothing is positioned from the bottom edge,
    // except the first-run hint (R2.9), which is lifted 3.5rem clear of the logo strip.
    const overlay = container
      .querySelector("[data-testid=plan-shell] > div.z-30")!
      .cloneNode(true) as HTMLElement;
    overlay.querySelector('[role="status"]')!.remove();
    expect(overlay.innerHTML).not.toMatch(/bottom-/);
    expect(container.querySelector('[role="status"]')!.className).toContain("bottom-14");
  });

  it("renders a satellite map and the floating controls", async () => {
    await render();
    expect(container.querySelector("[data-testid=map]")).not.toBeNull();
    for (const label of [
      en.planShell.zoomIn,
      en.planShell.zoomOut,
      en.planShell.myLocation,
      en.planShell.backgroundMenu,
    ]) {
      expect(byLabel(label)).not.toBeNull();
    }
  });
});

describe("map / list toggle", () => {
  it("switches views without remounting the map", async () => {
    await render();
    const map = container.querySelector("[data-testid=map]");
    expect(container.querySelector("[data-testid=plan-list]")).toBeNull();

    await click(byText(en.planShell.viewList));
    expect(container.querySelector("[data-testid=plan-list]")).not.toBeNull();
    expect(container.textContent).toContain(en.planShell.listEmpty);
    expect(container.querySelector("[data-testid=map]")).toBe(map);
    expect(map!.closest(".invisible")).not.toBeNull();
    // map controls are meaningless over the list
    expect(byLabel(en.planShell.zoomIn)).toBeNull();

    await click(byText(en.planShell.viewMap));
    expect(container.querySelector("[data-testid=plan-list]")).toBeNull();
    expect(container.querySelector("[data-testid=map]")).toBe(map);
    expect(map!.closest(".invisible")).toBeNull();
    expect(h.mapMounts).toBe(1);
    expect(h.mapUnmounts).toBe(0);
  });

  it("marks the active view with aria-pressed", async () => {
    await render();
    expect(byText(en.planShell.viewMap)!.getAttribute("aria-pressed")).toBe("true");
    await click(byText(en.planShell.viewList));
    expect(byText(en.planShell.viewList)!.getAttribute("aria-pressed")).toBe("true");
    expect(byText(en.planShell.viewMap)!.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("map controls", () => {
  it("zoom buttons drive the map", async () => {
    await render();
    await click(byLabel(en.planShell.zoomIn));
    expect(h.fakeMap.setZoom).toHaveBeenLastCalledWith(19);
    await click(byLabel(en.planShell.zoomOut));
    await click(byLabel(en.planShell.zoomOut));
    expect(h.fakeMap.setZoom).toHaveBeenLastCalledWith(17);
  });

  it("My location pans to the position", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) =>
          ok({ coords: { latitude: 54.1, longitude: 25.9 } } as GeolocationPosition),
      },
    });
    await render();
    await click(byLabel(en.planShell.myLocation));
    await flush();
    expect(h.fakeMap.panTo).toHaveBeenCalledWith({ lat: 54.1, lng: 25.9 });
    expect(h.fakeMap.zoom).toBe(19);
  });

  it("My location tells the user when permission is denied", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
          err({ code: 1 } as GeolocationPositionError),
      },
    });
    await render();
    await click(byLabel(en.planShell.myLocation));
    await flush();
    expect(h.toastError).toHaveBeenCalledWith(en.planShell.locateDenied);
    expect(h.fakeMap.panTo).not.toHaveBeenCalled();
  });

  it("without a map key: notice is shown and map controls are disabled", async () => {
    await render({ mapsConfig: null });
    expect(container.textContent).toContain(en.map.unavailableNotice);
    expect(byLabel(en.planShell.zoomIn)!.disabled).toBe(true);
    expect(byLabel(en.planShell.myLocation)!.disabled).toBe(true);
    // the list view still works as the accessible alternative
    await click(byText(en.planShell.viewList));
    expect(container.querySelector("[data-testid=plan-list]")).not.toBeNull();
  });
});

describe("veil", () => {
  const veilOpacity = () =>
    container.querySelector<HTMLElement>("[data-testid=map-veil]")!.style.opacity;

  it("follows the theme default (CSS variable) with no inline override for a default garden", async () => {
    await render({ gardenVeil: 55 });
    expect(veilOpacity()).toBe("");
  });

  it("a customised garden veil is applied", async () => {
    await render({ gardenVeil: 70 });
    expect(veilOpacity()).toBe("0.7");
  });

  it("slider changes the veil and persists it per garden", async () => {
    await render();
    await click(byLabel(en.planShell.backgroundMenu));
    const slider = document.querySelector<HTMLInputElement>("input[type=range]")!;
    expect(slider.value).toBe("55");
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(slider, "20");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(veilOpacity()).toBe("0.2");
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!)).toEqual({ veil: 20 });
  });

  it("stored preferences apply on load", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ veil: 10, filters: ["tree"] }));
    await render();
    expect(veilOpacity()).toBe("0.1");
  });

  it("turning the background off removes the map and keeps other stored fields", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ filters: ["tree"] }));
    await render();
    await click(byLabel(en.planShell.backgroundMenu));
    await click(document.querySelector("button[role=switch]"));
    expect(container.querySelector("[data-testid=map]")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!)).toEqual({
      filters: ["tree"],
      background: false,
    });
    expect(byLabel(en.planShell.zoomIn)!.disabled).toBe(true);
  });
});

describe("type filters (R3.1)", () => {
  const objs = [
    {
      id: "b1",
      kind: "bed" as const,
      name: "Bed one",
      geometry: { type: "point" as const, x: 0, y: 0, r: 1 },
    },
    {
      id: "t1",
      kind: "tree" as const,
      name: "Oak",
      geometry: { type: "point" as const, x: 1, y: 1, r: 1 },
    },
    {
      id: "t2",
      kind: "tree" as const,
      name: "Birch",
      geometry: { type: "point" as const, x: 2, y: 1, r: 1 },
    },
  ];
  const withList = () => ({
    kindCounts: { bed: 1, tree: 2 },
    list: createElement(PlanList, { objects: objs, gardenAreaM2: null }),
  });
  const chip = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("[role=group] button[aria-pressed]")].find(
      (b) => b.textContent?.startsWith(name),
    )!;
  const rows = () => [...container.querySelectorAll("li a")].map((a) => a.getAttribute("href"));

  it("shows one chip per present type with its count, all on", async () => {
    await render(withList());
    const group = container.querySelector(`[role=group][aria-label="${en.planShell.filters}"]`)!;
    const chips = [...group.querySelectorAll("button")];
    expect(chips.map((c) => c.textContent)).toEqual(["Beds1", "Trees2"]);
    expect(chips.every((c) => c.getAttribute("aria-pressed") === "true")).toBe(true);
  });

  it("renders no chip row when the garden has no filterable objects", async () => {
    await render({ kindCounts: {} });
    expect(container.querySelector(`[aria-label="${en.planShell.filters}"]`)).toBeNull();
  });

  it("chips toggle independently and hide the type in the list", async () => {
    await render(withList());
    await click(byText(en.planShell.viewList));
    expect(rows()).toEqual(["/objects/b1", "/objects/t2", "/objects/t1"]);
    await click(chip("Trees"));
    expect(rows()).toEqual(["/objects/b1"]);
    expect(chip("Trees").getAttribute("aria-pressed")).toBe("false");
    await click(chip("Beds"));
    expect(rows()).toEqual([]);
    await click(chip("Trees"));
    expect(rows()).toEqual(["/objects/t2", "/objects/t1"]);
  });

  it("persists hidden types per garden and restores them after a reload", async () => {
    await render(withList());
    await click(chip("Trees"));
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!)).toEqual({
      hiddenKinds: ["tree"],
    });
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(withList());
    expect(chip("Trees").getAttribute("aria-pressed")).toBe("false");
    expect(chip("Beds").getAttribute("aria-pressed")).toBe("true");
  });

  it("starts the list below the chip row so chips never cover the search box", async () => {
    await render(withList());
    await click(byText(en.planShell.viewList));
    const list = container.querySelector("[data-testid=plan-list]")!;
    expect(list.className).toContain("pt-[11rem]");
    await render({ kindCounts: {}, list: withList().list });
    expect(container.querySelector("[data-testid=plan-list]")!.className).toContain("pt-32");
  });

  it("ignores a stored hidden type that has no objects left", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ hiddenKinds: ["water"] }));
    await render(withList());
    await click(byText(en.planShell.viewList));
    expect(container.textContent).not.toContain("Filters are on");
    expect(rows()).toHaveLength(3);
  });

  it("does not leak into another garden", async () => {
    window.localStorage.setItem("gj:plan:other", JSON.stringify({ hiddenKinds: ["tree"] }));
    await render(withList());
    expect(chip("Trees").getAttribute("aria-pressed")).toBe("true");
  });

  it("falls back to everything on for corrupt storage", async () => {
    window.localStorage.setItem("gj:plan:g1", "{not json");
    await render(withList());
    expect(chip("Trees").getAttribute("aria-pressed")).toBe("true");
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ hiddenKinds: "tree" }));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(withList());
    expect(chip("Trees").getAttribute("aria-pressed")).toBe("true");
  });

  it("chips meet the 44px tap-target rule and use Lithuanian copy", async () => {
    await render(withList(), lt as unknown as typeof en, "lt");
    expect(chip("Medžiai").className).toContain("tap-target");
    expect(container.querySelector(`[aria-label="${lt.planShell.filters}"]`)).not.toBeNull();
  });

  it("there is no separate layers sheet: the layers button opens a small popover", async () => {
    await render(withList());
    await click(byLabel(en.planShell.backgroundMenu));
    expect(document.querySelector("[role=dialog]")?.getAttribute("data-slot")).toBe(
      "popover-content",
    );
  });
});

describe("copy", () => {
  it("planShell keys are identical in en and lt", () => {
    expect(Object.keys(lt.planShell).sort()).toEqual(Object.keys(en.planShell).sort());
  });

  it("renders Lithuanian copy", async () => {
    await render({}, lt as unknown as typeof en, "lt");
    expect(byLabel(lt.planShell.zoomIn)).not.toBeNull();
    expect(byText(lt.planShell.viewList)).not.toBeNull();
  });
});

describe("dark theme (v2-plan-Dark)", () => {
  const veilOpacity = () =>
    container.querySelector<HTMLElement>("[data-testid=map-veil]")!.style.opacity;

  it("uses the 35 % default veil: slider reads 35 and the CSS variable (not an inline value) drives the layer", async () => {
    h.theme = "dark";
    await render({ gardenVeil: 55 });
    expect(veilOpacity()).toBe("");
    await click(byLabel(en.planShell.backgroundMenu));
    expect(document.querySelector<HTMLInputElement>("input[type=range]")!.value).toBe("35");
  });

  it("light theme still reads 55", async () => {
    h.theme = "light";
    await render({ gardenVeil: null });
    await click(byLabel(en.planShell.backgroundMenu));
    expect(document.querySelector<HTMLInputElement>("input[type=range]")!.value).toBe("55");
  });

  it("an explicit user veil beats the dark default", async () => {
    h.theme = "dark";
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ veil: 80 }));
    await render();
    expect(veilOpacity()).toBe("0.8");
  });
});

describe("no-map state (v2-plan-NoMap)", () => {
  const child = createElement("span", { "data-testid": "objects" }, "OBJECTS");

  it.each([
    ["no key", { mapsConfig: null }],
    ["Maps API failed to load", {}],
  ])(
    "%s: objects, chips and notice stay; notice does not cover the map controls",
    async (name, extra) => {
      h.apiStatus = name === "no key" ? "LOADED" : "FAILED";
      await render({ ...extra, kindCounts: { bed: 1 }, children: child });
      expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
      expect(container.textContent).toContain(en.map.unavailableNotice);
      expect(
        container.querySelector(`[role=group][aria-label="${en.planShell.filters}"]`),
      ).not.toBeNull();
      const notice = container.querySelector("[role=status]")!.parentElement!;
      // stays left of the zoom column on mobile, and is not stretched across the panel on desktop
      expect(notice.className).toContain("right-16");
      expect(notice.className).toContain("md:max-w-md");
      expect(byLabel(en.planShell.zoomIn)!.disabled).toBe(true);
    },
  );

  it("offline at load shows the plan without a map and without throwing", async () => {
    h.apiStatus = "NOT_LOADED";
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      await render({ kindCounts: { bed: 1 }, children: child });
      expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
      expect(container.textContent).toContain(en.map.unavailableNotice);
    } finally {
      spy.mockRestore();
    }
  });

  it("background switched off: objects stay and no error notice is shown", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ background: false }));
    await render({ children: child });
    expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
    expect(container.textContent).not.toContain(en.map.unavailableNotice);
  });
});

describe("desktop layout (v2-plan-Desktop, R6.8)", () => {
  it("switch, chips and layers menu share ONE row from md up; chips wrap below on mobile", async () => {
    await render({ kindCounts: { bed: 1, tree: 2 } });
    const toggle = container.querySelector(
      `[role=group][aria-label="${en.planShell.viewSwitch}"]`,
    )!;
    const chips = container.querySelector(`[role=group][aria-label="${en.planShell.filters}"]`)!;
    const menu = byLabel(en.planShell.backgroundMenu)!;
    const row = toggle.parentElement!;
    expect(chips.parentElement).toBe(row);
    expect(row.contains(menu)).toBe(true);
    expect(row.className).toContain("md:flex-nowrap");
    expect(row.className).toContain("flex-wrap");
    // chips: own row on mobile, between switch and menu (order) and flexible on md+
    expect(chips.className).toContain("order-last");
    expect(chips.className).toContain("md:order-none");
    expect(chips.className).toContain("md:flex-1");
    // D3: DOM order = visual order at md+ (switch, chips, menu); mobile reorders via order-last only
    expect(toggle.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chips.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.innerHTML).not.toContain("md:order-2");
  });

  it("D1: without chips the layers menu stays pinned right (ml-auto), at every size", async () => {
    await render({ kindCounts: {} });
    const menu = byLabel(en.planShell.backgroundMenu)!;
    expect(menu.parentElement!.className).toContain("ml-auto");
    expect(menu.parentElement!.className).not.toContain("md:ml-0");
    expect(
      container.querySelector(`[role=group][aria-label="${en.planShell.filters}"]`),
    ).toBeNull();
  });

  it("D2: the chip row hides its scrollbar so it cannot overlap the notice or controls", async () => {
    await render({ kindCounts: { bed: 1 } });
    const chips = container.querySelector(`[role=group][aria-label="${en.planShell.filters}"]`)!;
    expect(chips.className).toContain("[scrollbar-width:none]");
    expect(chips.className).toContain("[&::-webkit-scrollbar]:hidden");
  });

  it("map controls and list clear the single desktop row", async () => {
    await render({ kindCounts: { bed: 1 } });
    expect(byLabel(en.planShell.zoomIn)!.parentElement!.className).toContain("md:top-[8rem]");
    await click(byText(en.planShell.viewList));
    expect(container.querySelector("[data-testid=plan-list]")!.className).toContain("md:pt-32");
  });

  it("starts right of the side nav and the map box ends above nothing that covers the attribution strip", async () => {
    await render();
    const shell = container.querySelector("[data-testid=plan-shell]")!;
    expect(shell.className).toContain("md:left-60");
    expect(shell.className).toContain("md:bottom-0");
  });
});

describe("first-run hint (R2.9)", () => {
  const hint = () => container.querySelector("[data-testid=plan-first-run-hint]");

  it("shows on an empty plan, and a dismissal is stored and sticks after remount", async () => {
    await render({ firstRun: true });
    expect(hint()).not.toBeNull();
    await click(byLabel("Dismiss the hint"));
    expect(hint()).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("gj:plan:g1")!).hintDismissed).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ firstRun: true });
    expect(hint()).toBeNull();
  });

  it("is absent when the plan has objects or the user cannot edit", async () => {
    await render({ firstRun: false });
    expect(hint()).toBeNull();
  });

  it("stays away for a garden whose hint was dismissed, but not for another garden", async () => {
    window.localStorage.setItem("gj:plan:g1", JSON.stringify({ hintDismissed: true }));
    await render({ firstRun: true });
    expect(hint()).toBeNull();
    await render({ firstRun: true, gardenId: "g2" });
    expect(hint()).not.toBeNull();
  });
});

describe("first-run hint visibility (QA)", () => {
  const hint = () => container.querySelector("[data-testid=plan-first-run-hint]");

  it("hides in list view and returns on the map", async () => {
    await render({ firstRun: true });
    expect(hint()).not.toBeNull();
    await click(byText(en.planShell.viewList));
    expect(hint()).toBeNull();
    await click(byText(en.planShell.viewMap));
    expect(hint()).not.toBeNull();
  });

  it("hides while a mark or draw mode is active", async () => {
    const { usePlanMode } = await import("./plan-mode-context");
    for (const type of ["mark", "draw"] as const) {
      let set!: (m: ReturnType<typeof usePlanMode>["mode"]) => void;
      function Probe() {
        set = usePlanMode().setMode;
        return null;
      }
      await render({ firstRun: true, children: createElement(Probe) });
      expect(hint()).not.toBeNull();
      await act(async () => set({ type, kind: "bed" }));
      expect(hint()).toBeNull();
      await act(async () => set(null));
      expect(hint()).not.toBeNull();
    }
  });
});

describe("no-map notice while a mark mode is active (#175)", () => {
  it("sits below the quick-mark instruction line instead of over it, at every width", async () => {
    const { usePlanMode } = await import("./plan-mode-context");
    let set!: (m: ReturnType<typeof usePlanMode>["mode"]) => void;
    function Probe() {
      set = usePlanMode().setMode;
      return null;
    }
    h.apiStatus = "FAILED";
    await render({ kindCounts: { bed: 1 }, children: createElement(Probe) });
    const notice = () => container.querySelector("[role=status]")!.parentElement!;
    expect(notice().className).toContain("md:top-[8rem]");

    await act(async () => set({ type: "mark", kind: "bed" }));
    // The instruction line starts at top-[8.5rem] and may wrap to two lines.
    expect(notice().className).toContain("top-[13.5rem]");
    expect(notice().className).toContain("md:top-[12rem]");
    expect(notice().className).not.toContain("md:top-[8rem]");

    await act(async () => set(null));
    expect(notice().className).toContain("md:top-[8rem]");
  });
});
