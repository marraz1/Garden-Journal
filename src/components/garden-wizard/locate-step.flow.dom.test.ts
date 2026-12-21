// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { LITHUANIA_CENTER, LITHUANIA_ZOOM, type WizardView } from "@/lib/garden-wizard/locate";
import { LocateStep } from "./locate-step";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scene = vi.hoisted(() => ({
  props: null as null | {
    target: { view: WizardView; seq: number } | null;
    onUserMove: () => void;
    controlsHidden: boolean;
  },
}));

vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    Link: (p: Record<string, unknown>) =>
      React.createElement("a", { href: "/", "aria-label": p["aria-label"] as string }),
  };
});
vi.mock("./locate-scene", () => ({
  default: (props: NonNullable<typeof scene.props>) => {
    scene.props = props;
    return null;
  },
}));

const DEFAULT: WizardView = { center: LITHUANIA_CENTER, zoom: LITHUANIA_ZOOM };
const CONFIG = { apiKey: "k" };

let host: HTMLDivElement;
let root: Root;
type Geo = {
  getCurrentPosition: (ok: (p: unknown) => void, err: (e: { code: number }) => void) => void;
};

function setGeo(g: Geo | undefined) {
  Object.defineProperty(navigator, "geolocation", { value: g, configurable: true });
}

async function mount(opts: { view?: WizardView; config?: { apiKey: string } | null } = {}) {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(LocateStep, {
          view: opts.view ?? DEFAULT,
          onViewChange: () => {},
          onAddress: () => {},
          onNext: () => {},
          config: opts.config === undefined ? CONFIG : opts.config,
        }),
      }),
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const nextButton = () =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === en.gardenWizard.next)!;

beforeEach(() => {
  scene.props = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("LocateStep", () => {
  it("denied location does not block: Next stays enabled and a hint shows", async () => {
    setGeo({ getCurrentPosition: (_ok, err) => err({ code: 1 }) });
    await mount();
    expect(nextButton().disabled).toBe(false);
    expect(host.textContent).toContain(en.gardenWizard.locationOffTitle);
    expect(scene.props?.target).toBeNull();
  });

  it("moves to the device fix when the user has not interacted", async () => {
    setGeo({
      getCurrentPosition: (ok) => ok({ coords: { latitude: 54.6, longitude: 25.2 } }),
    });
    await mount();
    expect(scene.props?.target?.view.center).toEqual({ lat: 54.6, lng: 25.2 });
  });

  it("does not override the view when the user panned before the fix arrived", async () => {
    let resolve!: (p: unknown) => void;
    setGeo({ getCurrentPosition: (ok) => (resolve = ok) });
    await mount();
    act(() => scene.props!.onUserMove());
    await act(async () => {
      resolve({ coords: { latitude: 54.6, longitude: 25.2 } });
    });
    expect(scene.props?.target).toBeNull();
  });

  it("does not request or apply the device fix when a view is already retained", async () => {
    const getCurrentPosition = vi.fn();
    setGeo({ getCurrentPosition });
    await mount({ view: { center: { lat: 55, lng: 24 }, zoom: 18 } });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(scene.props?.target).toBeNull();
  });

  it("without a key: Next disabled and exactly one unavailable alert, even after typing", async () => {
    setGeo(undefined);
    await mount({ config: null });
    expect(nextButton().disabled).toBe(true);
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "Sodu gatve",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 450));
    });
    const alerts = host.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toBe(en.errors.mapUnavailable);
  });
});
