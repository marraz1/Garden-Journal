// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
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
    useApiLoadingStatus: () => "LOADED",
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
    // floating controls are top-anchored: nothing is positioned from the bottom edge
    const overlay = container.querySelector("[data-testid=plan-shell] > div.z-30")!;
    expect(overlay.innerHTML).not.toMatch(/bottom-/);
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
