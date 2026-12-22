// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { MAP_ATTRIBUTION_SAFE_PX } from "@/lib/maps/layout";
import { MapVeil } from "./map-veil";
import { PlanMapLayer } from "./plan-map-layer";

const h = vi.hoisted(() => ({
  moduleLoads: 0,
  apiStatus: "LOADED" as string,
  apiProps: [] as Record<string, unknown>[],
  mapProps: [] as Record<string, unknown>[],
  mapMounts: 0,
  mapUnmounts: 0,
  liveMap: { id: "live" } as unknown,
}));

vi.mock("@vis.gl/react-google-maps", async () => {
  const React = await import("react");
  h.moduleLoads++;
  return {
    APIProvider: (props: { children?: React.ReactNode }) => {
      h.apiProps.push(props as Record<string, unknown>);
      return React.createElement(React.Fragment, null, props.children);
    },
    useApiLoadingStatus: () => h.apiStatus,
    useMap: () => h.liveMap,
    Map: (props: Record<string, unknown>) => {
      h.mapProps.push(props);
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

const view = { center: { lat: 54.7, lng: 25.3 }, zoom: 19 };
const config = { apiKey: "test-not-real", mapId: "test-map-id" };
type Props = Partial<ComponentProps<typeof PlanMapLayer>>;

let container: HTMLDivElement;
let root: Root;

function tree(props: Props) {
  return createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(
      PlanMapLayer,
      { showBackground: true, config, ...view, ...props },
      createElement("span", { "data-testid": "objects" }, "OBJECTS"),
    ),
  });
}

async function flush() {
  for (let i = 0; i < 20; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
}

async function render(props: Props) {
  await act(async () => root.render(tree(props)));
  await flush();
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  h.apiStatus = "LOADED";
  h.apiProps.length = 0;
  h.mapProps.length = 0;
  h.mapMounts = 0;
  h.mapUnmounts = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("lazy Maps code", () => {
  // Order matters: the mocked module's factory runs on first import only.
  it("showBackground=false never imports or mounts Maps code", async () => {
    await render({ showBackground: false });
    expect(container.querySelector("[data-testid=map]")).toBeNull();
    expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
    expect(h.moduleLoads).toBe(0);
  });

  it("no key never imports Maps code", async () => {
    await render({ config: null });
    expect(h.moduleLoads).toBe(0);
    expect(container.textContent).toContain(en.map.unavailableNotice);
  });

  it("showBackground=true imports it and mounts a satellite map", async () => {
    await render({ bearing: 30 });
    expect(h.moduleLoads).toBe(1);
    expect(container.querySelector("[data-testid=map]")).not.toBeNull();
    const props = h.mapProps.at(-1)!;
    expect(props.mapTypeId).toBe("satellite");
    expect(props.mapId).toBe("test-map-id");
    expect(props.defaultZoom).toBe(19);
    expect(props.defaultHeading).toBe(30);
  });
});

describe("map instance lifecycle", () => {
  it("backgroundHidden hides the map but keeps the same element mounted", async () => {
    await render({});
    const before = container.querySelector("[data-testid=map]");
    expect(before).not.toBeNull();
    await render({ backgroundHidden: true });
    const after = container.querySelector("[data-testid=map]");
    expect(after).toBe(before);
    expect(h.mapMounts).toBe(1);
    expect(h.mapUnmounts).toBe(0);
    expect(after!.closest(".invisible")).not.toBeNull();
    await render({ backgroundHidden: false, zoom: 10 });
    expect(container.querySelector("[data-testid=map]")).toBe(before);
    expect(h.mapMounts).toBe(1);
  });
});

describe("stacking", () => {
  it("map < veil < children slot, veil never above children", async () => {
    await render({});
    const veil = container.querySelector("[data-testid=map-veil]") as HTMLElement;
    const slot = container.querySelector("[data-testid=objects]")!.parentElement as HTMLElement;
    const z = (el: HTMLElement) =>
      Number(/\bz-(?:\[(\d+)\]|(\d+))(?!\w)/.exec(el.className)?.slice(1).find(Boolean));
    const mapBox = container.querySelector("[data-testid=map]")!.parentElement as HTMLElement;
    expect(z(mapBox)).toBeLessThan(z(veil));
    expect(z(veil)).toBeLessThan(z(slot));
    expect(veil.className).toContain("pointer-events-none");
    expect(slot.className).toContain("pointer-events-none");
  });
});

describe("gm_authFailure (bad key / referrer denied)", () => {
  it("shows the notice, keeps children, chains and restores the previous handler", async () => {
    const previous = vi.fn();
    window.gm_authFailure = previous;
    await render({});
    expect(container.textContent).not.toContain(en.map.unavailableNotice);
    expect(window.gm_authFailure).not.toBe(previous);

    await act(async () => window.gm_authFailure!());
    expect(previous).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(en.map.unavailableNotice);
    expect(container.querySelector("[data-testid=objects]")).not.toBeNull();

    await act(async () => root.unmount());
    expect(window.gm_authFailure).toBe(previous);
    root = createRoot(container); // so afterEach can unmount
    delete window.gm_authFailure;
  });
});

describe("map rejected after it was created", () => {
  it("hides the dead map, reports no map and keeps the objects and notice", async () => {
    const onMapChange = vi.fn();
    await render({ onMapChange });
    expect(onMapChange).toHaveBeenLastCalledWith(h.liveMap);
    expect(container.querySelector("[data-testid=map]")!.closest(".invisible")).toBeNull();

    await act(async () => window.gm_authFailure!());
    expect(onMapChange).toHaveBeenLastCalledWith(null);
    expect(container.querySelector("[data-testid=map]")!.closest(".invisible")).not.toBeNull();
    expect(container.textContent).toContain(en.map.unavailableNotice);
    expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
  });

  it("a failed script load reports no map either", async () => {
    h.apiStatus = "FAILED";
    const onMapChange = vi.fn();
    await render({ onMapChange });
    expect(onMapChange).not.toHaveBeenCalledWith(h.liveMap);
    expect(container.textContent).toContain(en.map.unavailableNotice);
  });
});

describe("loader stability, no automatic retry", () => {
  it("passes a stable libraries array across renders", async () => {
    await render({});
    await render({ zoom: 20 });
    const libs = new Set(h.apiProps.map((p) => p.libraries));
    expect(libs.size).toBe(1);
  });

  it("does not retry when the browser comes back online after a failure", async () => {
    h.apiStatus = "FAILED";
    await render({});
    const mountsBefore = h.mapMounts;
    const loaderInputs = () =>
      new Set(h.apiProps.map((p) => [p.libraries, p.onLoad, p.onError].map(String).join("|"))).size;
    const librariesSame = () => new Set(h.apiProps.map((p) => p.libraries)).size;
    await act(async () => void window.dispatchEvent(new Event("online")));
    await flush();
    // Loader inputs unchanged => the library effect is not re-run => no second script.
    expect(loaderInputs()).toBe(1);
    expect(librariesSame()).toBe(1);
    expect(h.apiProps.every((p) => p.onLoad === undefined)).toBe(true);
    expect(h.mapMounts).toBe(mountsBefore);
    expect(container.textContent).toContain(en.map.unavailableNotice);
    expect(container.querySelector("[data-testid=objects]")).not.toBeNull();
  });
});

describe("MapVeil", () => {
  it("masks the attribution strip (SSR output)", () => {
    expect(MAP_ATTRIBUTION_SAFE_PX).toBeGreaterThan(0);
    const html = renderToString(createElement(MapVeil, {}));
    expect(html).toContain(`calc(100% - ${MAP_ATTRIBUTION_SAFE_PX}px)`);
    expect(html).toContain("mask-image:linear-gradient");
  });

  it("has no inline opacity by default (CSS variable drives it) and no hydration override", () => {
    const html = renderToString(createElement(MapVeil, {}));
    expect(html).not.toMatch(/style="[^"]*opacity:/);
    expect(html).toContain("opacity-(--map-veil)");
  });

  it("hydrates without mismatch whatever the theme class, and an explicit opacity wins inline", async () => {
    document.documentElement.classList.add("dark");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const el = document.createElement("div");
    el.innerHTML = renderToString(createElement(MapVeil, {}));
    document.body.appendChild(el);
    await act(async () => {
      const { hydrateRoot } = await import("react-dom/client");
      hydrateRoot(el, createElement(MapVeil, {}));
    });
    expect(errors).not.toHaveBeenCalled();
    expect((el.firstElementChild as HTMLElement).style.opacity).toBe("");
    errors.mockRestore();
    el.remove();
    document.documentElement.classList.remove("dark");

    const explicit = renderToString(createElement(MapVeil, { opacity: 70 }));
    expect(explicit).toMatch(/style="[^"]*opacity:0\.7/);
  });
});
