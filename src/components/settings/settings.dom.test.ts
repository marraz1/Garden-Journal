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
  scene: null as null | { ring: LngLat[] | null; onRingChange: (r: LngLat[]) => void },
  refresh: vi.fn(),
  updateBoundary: vi.fn(),
  updateSettings: vi.fn(),
  rotate: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: m.toastError, success: m.toastSuccess } }));
vi.mock("@/actions/gardens", () => ({ updateGardenBoundary: m.updateBoundary }));
vi.mock("@/actions/garden-settings", () => ({
  updateGardenSettings: m.updateSettings,
  updatePlanRotation: m.rotate,
}));
vi.mock("@/components/garden-wizard/boundary-scene", () => ({
  default: (p: NonNullable<typeof m.scene>) => {
    m.scene = p;
    return null;
  },
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  m.scene = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  m.updateBoundary.mockResolvedValue({ ok: true, data: undefined });
  m.updateSettings.mockResolvedValue({ ok: true, data: undefined });
  m.rotate.mockResolvedValue({ ok: true, data: undefined });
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
const ORIGIN = { lat: 54.6801, lng: 25.2801 };
const g = en.gardenSettings;

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label)) as
    HTMLButtonElement | undefined;

async function render(node: React.ReactElement, messages: object = en, locale = "en") {
  await act(async () => {
    root.render(createElement(NextIntlClientProvider, { locale, messages, children: node }));
  });
}
async function click(label: string) {
  await act(async () => {
    button(label)!.click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const plot = (over: Partial<Parameters<typeof PlotSection>[0]> = {}) =>
  createElement(PlotSection, {
    gardenId: "g1",
    ring: RING,
    areaM2: 450,
    address: "Vilnius",
    origin: ORIGIN,
    bearingDeg: 0,
    canManage: true,
    mapsConfig: { apiKey: "k" } as never,
    ...over,
  });

describe("PlotSection", () => {
  it("shows the summary and a static preview without loading the map", async () => {
    await render(plot());
    expect(host.querySelector("svg[role=img] polygon")).not.toBeNull();
    expect(host.textContent).toContain("Vilnius");
    expect(host.textContent).toContain("450 m²");
    expect(host.textContent).toContain("4"); // corners
    expect(m.scene).toBeNull();
  });

  it("owner sees edit + rotate; others get a read-only note", async () => {
    await render(plot());
    expect(button(g.editBoundary)).toBeDefined();
    expect(button(g.rotateRight)).toBeDefined();
    await render(plot({ canManage: false }));
    expect(button(g.editBoundary)).toBeUndefined();
    expect(button(g.rotateRight)).toBeUndefined();
    expect(host.textContent).toContain(g.readOnlyNote);
  });

  it("rotation saves a normalised heading and reverts on error", async () => {
    await render(plot());
    await click(g.rotateLeft);
    expect(m.rotate).toHaveBeenCalledWith("g1", { bearingDeg: 270 });
    expect(host.textContent).toContain("270°");
    m.rotate.mockResolvedValue({ ok: false, error: "forbidden" });
    await click(g.rotateRight);
    expect(m.toastError).toHaveBeenCalledWith(en.errors.forbidden);
    expect(host.textContent).toContain("270°");
  });

  it("renders in lt with the same keys", async () => {
    await render(plot(), lt, "lt");
    expect(button(lt.gardenSettings.editBoundary)).toBeDefined();
  });

  describe("edit boundary", () => {
    async function open() {
      await render(plot());
      await click(g.editBoundary);
    }
    const save = () => button(en.common.save)!;

    it("opens the editor with the current ring, explains consequences, Save disabled until changed", async () => {
      await open();
      expect(host.querySelector("[role=dialog]")).not.toBeNull();
      expect(host.textContent).toContain(g.consequenceLawn);
      expect(host.textContent).toContain(g.consequenceObjects);
      expect(m.scene?.ring).toEqual(RING);
      expect(save().disabled).toBe(true);
    });

    it("saves a changed ring once, double taps included, then closes and refreshes", async () => {
      await open();
      let release!: () => void;
      m.updateBoundary.mockReturnValue(
        new Promise((r) => {
          release = () => r({ ok: true, data: undefined });
        }),
      );
      await act(async () => {
        m.scene!.onRingChange([...RING.slice(0, 3), [25.28, 54.6803]]);
      });
      expect(save().disabled).toBe(false);
      await act(async () => {
        save().click();
        save().click();
      });
      expect(m.updateBoundary).toHaveBeenCalledTimes(1);
      const [id, payload] = m.updateBoundary.mock.calls[0];
      expect(id).toBe("g1");
      expect(payload.coordinates[0]).toHaveLength(5);
      await act(async () => {
        release();
      });
      expect(host.querySelector("[role=dialog]")).toBeNull();
      expect(m.refresh).toHaveBeenCalled();
      expect(m.toastSuccess).toHaveBeenCalledWith(g.boundarySaved);
    });

    it("keeps the edit and shows the mapped error when the server refuses", async () => {
      await open();
      m.updateBoundary.mockResolvedValue({ ok: false, error: "boundaryTooFar" });
      const edited = [...RING.slice(0, 3), [25.28, 54.6803]] as LngLat[];
      await act(async () => {
        m.scene!.onRingChange(edited);
      });
      await click(en.common.save);
      expect(host.querySelector("[role=alert]")?.textContent).toContain(en.errors.boundaryTooFar);
      expect(host.querySelector("[role=dialog]")).not.toBeNull();
      expect(m.scene?.ring).toEqual(edited);
      expect(save().disabled).toBe(false);
    });

    it("blocks Save for a crossing shape and a plot far from the origin", async () => {
      await open();
      await act(async () => {
        m.scene!.onRingChange([RING[0], RING[2], RING[1], RING[3]]);
      });
      expect(save().disabled).toBe(true);
      expect(host.querySelector("[role=alert]")?.textContent).toContain(en.errors.boundaryInvalid);
      await act(async () => {
        m.scene!.onRingChange(RING.map(([x, y]) => [x, y + 0.1] as LngLat));
      });
      expect(save().disabled).toBe(true);
      expect(host.querySelector("[role=alert]")?.textContent).toContain(en.errors.boundaryTooFar);
      expect(m.updateBoundary).not.toHaveBeenCalled();
    });

    it("Cancel closes at once when unchanged, asks first when changed", async () => {
      await open();
      await click(en.common.cancel);
      expect(host.querySelector("[role=dialog]")).toBeNull();

      await click(g.editBoundary);
      await act(async () => {
        m.scene!.onRingChange([...RING.slice(0, 3), [25.28, 54.6803]]);
      });
      await click(en.common.cancel);
      expect(host.textContent).toContain(g.discardBody);
      await click(g.keepEditing);
      expect(host.querySelector("[role=dialog]")).not.toBeNull();
      await click(en.common.cancel);
      await click(g.discard);
      expect(host.querySelector("[role=dialog]")).toBeNull();
      expect(m.updateBoundary).not.toHaveBeenCalled();
    });

    it("says so, and cannot save, when the map is unavailable", async () => {
      await render(plot({ mapsConfig: null }));
      await click(g.editBoundary);
      expect(host.querySelector("[role=alert]")?.textContent).toContain(en.errors.mapUnavailable);
      expect(save().disabled).toBe(true);
    });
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
