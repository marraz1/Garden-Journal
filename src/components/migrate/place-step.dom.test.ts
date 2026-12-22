// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { LngLat } from "@/lib/geo";
import type { Placement } from "@/lib/v1-migration";
import { LinkV1Wizard } from "./link-v1-wizard";
import { PlaceStep } from "./place-step";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  link: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  place: null as null | {
    placement: Placement;
    onPlacementChange: (p: Placement) => void;
    ring: LngLat[];
    origin: { lat: number; lng: number };
  },
  boundary: null as null | { onRingChange: (r: LngLat[]) => void },
}));

vi.mock("@/lib/maps/config", () => ({ readMapsConfigFromEnv: () => ({ apiKey: "k" }) }));
vi.mock("sonner", () => ({ toast: { success: m.toastSuccess, error: vi.fn() } }));
vi.mock("@/actions/migrate", () => ({ linkV1Plan: m.link }));
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ replace: m.replace, refresh: m.refresh, push: vi.fn() }),
    Link: (p: Record<string, unknown>) =>
      React.createElement("a", { href: "/", "aria-label": p["aria-label"] as string }),
  };
});
vi.mock("./place-scene", () => ({
  default: (p: NonNullable<typeof m.place>) => {
    m.place = p;
    return null;
  },
}));
vi.mock("@/components/garden-wizard/boundary-scene", () => ({
  default: (p: NonNullable<typeof m.boundary>) => {
    m.boundary = p;
    return null;
  },
}));
vi.mock("@/components/garden-wizard/locate-scene", () => ({ default: () => null }));

// ~110 m x 110 m plot
const RING: LngLat[] = [
  [25.0, 54.0],
  [25.0017, 54.0],
  [25.0017, 54.001],
  [25.0, 54.001],
];
const GRID = { cols: 12, rows: 12 };
const BEDS = [
  { gridX: 0, gridY: 0, gridW: 2, gridH: 1 },
  { gridX: 3, gridY: 4, gridW: 1, gridH: 2 },
];

let host: HTMLDivElement;
let root: Root;

const button = (label: string) =>
  [...host.querySelectorAll("button")].find(
    (b) => b.textContent?.includes(label) || b.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const cellInput = () => host.querySelector<HTMLInputElement>("#v1-cell-size")!;
const rotation = () => host.querySelector<HTMLInputElement>("#v1-rotation")!;

async function mountNode(node: React.ReactElement) {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, { locale: "en", messages: en, children: node }),
    );
  });
}
const mountStep = (over: Partial<Parameters<typeof PlaceStep>[0]> = {}) =>
  mountNode(
    createElement(PlaceStep, {
      gardenId: "g1",
      ring: RING,
      existingOrigin: null,
      grid: GRID,
      beds: BEDS,
      onBack: vi.fn(),
      ...over,
    }),
  );
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(label: string) {
  await act(async () => {
    button(label).click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.place = null;
  m.boundary = null;
  m.link.mockResolvedValue({ ok: true, data: { linked: 2 } });
  Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("PlaceStep", () => {
  it("opens with a block that fits the plot and shows the design's controls", async () => {
    await mountStep();
    expect(host.textContent).toContain(en.migrate.placeTitle);
    expect(host.textContent).toContain(en.migrate.cellSize);
    expect(host.textContent).toContain(en.migrate.rotation);
    expect(m.place?.placement.rotationDeg).toBe(0);
    expect(m.place?.placement.cellM).toBeGreaterThan(1);
    expect(host.textContent).toMatch(/Plan [\d.,]+ × [\d.,]+ m · 2 beds/);
  });

  it("uses the outline's centre as origin unless the garden already has one", async () => {
    await mountStep();
    expect(m.place?.origin.lat).toBeCloseTo(54.0005, 4);
    await mountStep({ existingOrigin: { lat: 10, lng: 20 } });
    expect(m.place?.origin).toEqual({ lat: 10, lng: 20 });
  });

  it("the +/- buttons and the field change the cell size in metres", async () => {
    await mountStep();
    await type(cellInput(), "2");
    expect(m.place?.placement.cellM).toBe(2);
    await click(en.migrate.cellLarger);
    expect(m.place?.placement.cellM).toBe(2.1);
    await click(en.migrate.cellSmaller);
    await click(en.migrate.cellSmaller);
    expect(m.place?.placement.cellM).toBe(1.9);
    expect(host.textContent).toContain("22.8 × 22.8 m");
  });

  it("the slider rotates the block", async () => {
    await mountStep();
    await type(rotation(), "-8");
    expect(m.place?.placement.rotationDeg).toBe(-8);
    expect(host.textContent).toContain("-8°");
  });

  it("dragging on the map updates the same state the controls show", async () => {
    await mountStep();
    await act(async () => {
      m.place!.onPlacementChange({ cellM: 3, rotationDeg: 45, offset: { x: 4, y: 5 } });
    });
    expect(cellInput().value).toBe("3");
    expect(rotation().value).toBe("45");
    expect(host.textContent).toContain("36 × 36 m");
  });

  it("an out-of-range cell size shows a hint and holds Save back", async () => {
    await mountStep();
    await type(cellInput(), "99");
    expect(host.textContent).toContain("Enter a size between 0.1 and 10 m.");
    expect(button(en.common.save).disabled).toBe(true);
    await type(cellInput(), "");
    expect(button(en.common.save).disabled).toBe(true);
    await type(cellInput(), "1.5");
    expect(button(en.common.save).disabled).toBe(false);
  });

  it("Save sends the placement and the boundary in ONE call, then goes to the plan", async () => {
    await mountStep();
    await type(cellInput(), "1.5");
    await type(rotation(), "-8");
    await click(en.common.save);
    expect(m.link).toHaveBeenCalledTimes(1);
    const [id, payload] = m.link.mock.calls[0];
    expect(id).toBe("g1");
    expect(payload).toMatchObject({ cellM: 1.5, rotationDeg: -8 });
    expect(payload.boundary.type).toBe("Polygon");
    // Closed GeoJSON ring, as the action takes it.
    expect(payload.boundary.coordinates[0]).toHaveLength(RING.length + 1);
    expect(m.replace).toHaveBeenCalledWith("/plan");
    expect(m.toastSuccess).toHaveBeenCalledWith(en.migrate.linked);
  });

  it("a double tap saves once", async () => {
    let release: (v: unknown) => void = () => undefined;
    m.link.mockReturnValue(new Promise((r) => (release = r)));
    await mountStep();
    await act(async () => {
      button(en.common.save).click();
      button(en.common.save).click();
    });
    expect(m.link).toHaveBeenCalledTimes(1);
    expect(button(en.migrate.saving).disabled).toBe(true);
    await act(async () => release({ ok: true, data: { linked: 2 } }));
  });

  it("shows the server error and stays on the step", async () => {
    m.link.mockResolvedValue({ ok: false, error: "alreadyLinked" });
    await mountStep();
    await click(en.common.save);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.errors.alreadyLinked);
    expect(m.replace).not.toHaveBeenCalled();
    expect(button(en.common.save).disabled).toBe(false);
  });

  it("falls back to a generic error when the call throws", async () => {
    m.link.mockRejectedValue(new Error("network"));
    await mountStep();
    await click(en.common.save);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.errors.generic);
  });

  it("Back goes back without saving", async () => {
    const onBack = vi.fn();
    await mountStep({ onBack });
    await click(en.common.back);
    expect(onBack).toHaveBeenCalled();
    expect(m.link).not.toHaveBeenCalled();
  });

  it("without a map key it says so and cannot save", async () => {
    await mountStep({ config: null });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.errors.mapUnavailable);
    expect(button(en.common.save).disabled).toBe(true);
  });

  it("uses 44px touch targets and 16px text for its controls", async () => {
    await mountStep();
    for (const el of host.querySelectorAll("button, input[type=number], input[type=range]")) {
      expect(el.className).toMatch(/\b(h-11|size-11)\b/);
    }
    expect(cellInput().className).toContain("text-base");
  });
});

describe("LinkV1Wizard", () => {
  it("runs wizard step 1 (locate, boundary) and then the placement", async () => {
    await mountNode(
      createElement(LinkV1Wizard, { gardenId: "g1", grid: GRID, beds: BEDS, existingOrigin: null }),
    );
    expect(host.textContent).toContain(
      en.gardenWizard.stepOf.replace("{n}", "1").replace("{total}", "2"),
    );
    await click(en.gardenWizard.next);
    expect(host.textContent).toContain(en.gardenWizard.boundaryHint);
    // Cannot place anything before the plot is outlined.
    expect(button(en.gardenWizard.next).disabled).toBe(true);
    await act(async () => {
      m.boundary!.onRingChange(RING);
    });
    await click(en.gardenWizard.next);
    expect(host.textContent).toContain(en.migrate.placeTitle);
    expect(m.place?.ring).toEqual(RING);
  });

  it("Back from the placement returns to the boundary with the ring intact", async () => {
    await mountNode(
      createElement(LinkV1Wizard, { gardenId: "g1", grid: GRID, beds: BEDS, existingOrigin: null }),
    );
    await click(en.gardenWizard.next);
    await act(async () => {
      m.boundary!.onRingChange(RING);
    });
    await click(en.gardenWizard.next);
    await click(en.common.back);
    expect(host.textContent).toContain(en.gardenWizard.boundaryHint);
    expect(m.link).not.toHaveBeenCalled();
  });
});
