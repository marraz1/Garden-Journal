// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { LngLat } from "@/lib/geo";
import { GeneralSettingsForm } from "./general-settings-form";
import { PlotSection } from "./plot-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  refresh: vi.fn(),
  updateSettings: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: m.toastError, success: m.toastSuccess } }));
vi.mock("@/actions/garden-settings", () => ({ updateGardenSettings: m.updateSettings }));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  m.updateSettings.mockResolvedValue({ ok: true, data: undefined });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const RING: LngLat[] = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
  [25.28, 54.6802],
];
const g = en.gardenSettings;

async function render(node: React.ReactElement, messages: object = en, locale = "en") {
  await act(async () => {
    root.render(createElement(NextIntlClientProvider, { locale, messages, children: node }));
  });
}
const plot = (over: Partial<Parameters<typeof PlotSection>[0]> = {}) =>
  createElement(PlotSection, {
    ring: RING,
    areaM2: 450,
    address: "Vilnius",
    canManage: true,
    ...over,
  });

describe("PlotSection (a garden that began on the old map and has no picture)", () => {
  it("shows the summary and a static preview", async () => {
    await render(plot());
    expect(host.querySelector("svg[role=img] polygon")).not.toBeNull();
    expect(host.textContent).toContain("Vilnius");
    expect(host.textContent).toContain("450 m²");
    expect(host.textContent).toContain("4"); // corners
  });

  it("owner is told the data is kept and that adding a picture is not available yet", async () => {
    await render(plot());
    const note = host.querySelector("[aria-labelledby=no-picture-title]")!;
    expect(note.textContent).toContain(g.noPictureTitle);
    expect(note.textContent).toContain(g.noPictureBody);
    expect(host.textContent).not.toContain(g.readOnlyNote);
  });

  it("offers no boundary editor and no rotation: nothing to edit it on, the plan never rotates", async () => {
    await render(plot());
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.querySelector("[role=dialog]")).toBeNull();
  });

  it("others get a read-only note and no card", async () => {
    await render(plot({ canManage: false }));
    expect(host.textContent).toContain(g.readOnlyNote);
    expect(host.querySelector("[aria-labelledby=no-picture-title]")).toBeNull();
  });

  it("renders in lt with the same keys", async () => {
    await render(plot(), lt, "lt");
    expect(host.textContent).toContain(lt.gardenSettings.noPictureTitle);
    expect(host.textContent).toContain(lt.gardenSettings.noPictureBody);
  });
});

describe("GeneralSettingsForm", () => {
  const form = () =>
    createElement(GeneralSettingsForm, {
      gardenId: "g1",
      defaults: { name: "Sodas", address: null, mapVeil: 55 },
    });

  it("has no grid or area fields", async () => {
    await render(form());
    expect(host.querySelector("[name=gridCols], [name=sizeM2]")).toBeNull();
    expect(host.querySelectorAll("input")).toHaveLength(3);
  });

  it("submits name, address and veil and says Saved, not Garden created", async () => {
    await render(form());
    await act(async () => {
      host.querySelector("form")!.requestSubmit();
    });
    expect(m.updateSettings).toHaveBeenCalledWith("g1", {
      name: "Sodas",
      address: "",
      mapVeil: 55,
    });
    expect(m.toastSuccess).toHaveBeenCalledWith(g.saved);
    expect(g.saved).not.toBe(en.garden.created);
  });

  it("keeps typed values and shows the field error when the server refuses", async () => {
    m.updateSettings.mockResolvedValue({
      ok: false,
      error: "required",
      fieldErrors: { name: ["required"] },
    });
    await render(form());
    const name = host.querySelector<HTMLInputElement>("#gs-name")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(name, "Naujas");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector("form")!.requestSubmit();
    });
    expect(host.querySelector("#gs-name-err")?.textContent).toBe(en.errors.required);
    expect(host.querySelector<HTMLInputElement>("#gs-name")!.value).toBe("Naujas");
  });
});
