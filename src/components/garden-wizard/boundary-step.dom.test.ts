// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { LngLat } from "@/lib/geo";
import { cameraForRing } from "@/lib/maps/camera";
import { NewGardenWizard } from "./new-garden-wizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scene = vi.hoisted(() => ({
  boundary: null as null | {
    initialView: { center: { lat: number; lng: number }; zoom: number };
    ring: LngLat[] | null;
    onRingChange: (r: LngLat[]) => void;
    tone?: string;
    maxCorners?: number;
  },
}));

vi.mock("@/lib/maps/config", () => ({
  readMapsConfigFromEnv: () => ({ apiKey: "k" }),
}));
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    Link: (p: Record<string, unknown>) =>
      React.createElement("a", { href: "/", "aria-label": p["aria-label"] as string }),
  };
});
vi.mock("@/actions/gardens", () => ({ createGardenFromMap: vi.fn() }));
vi.mock("./locate-scene", () => ({ default: () => null }));
vi.mock("./boundary-scene", () => ({
  default: (props: NonNullable<typeof scene.boundary>) => {
    scene.boundary = props;
    return null;
  },
}));

let host: HTMLDivElement;
let root: Root;

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;

async function click(label: string) {
  await act(async () => {
    button(label).click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  scene.boundary = null;
  Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const RING: LngLat[] = [
  [25.0, 54.0],
  [25.001, 54.0],
  [25.001, 54.001],
  [25.0, 54.001],
];

async function mount() {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(NewGardenWizard),
      }),
    );
  });
}

describe("wizard step 1b", () => {
  it("Next from locate opens the boundary editor with no ring yet", async () => {
    await mount();
    await click(en.gardenWizard.next);
    expect(host.textContent).toContain(en.gardenWizard.boundaryHint);
    expect(scene.boundary?.ring).toBeNull();
    // Cannot continue until the editor has produced a boundary.
    expect(button(en.gardenWizard.next).disabled).toBe(true);
  });

  it("keeps the drawn boundary when going Back to locate and forward again", async () => {
    await mount();
    await click(en.gardenWizard.next);
    await act(async () => {
      scene.boundary!.onRingChange(RING);
    });
    expect(button(en.gardenWizard.next).disabled).toBe(false);

    await click(en.gardenWizard.back);
    expect(host.textContent).toContain(en.gardenWizard.locationUnavailableTitle);

    await click(en.gardenWizard.next);
    expect(scene.boundary?.ring).toEqual(RING);
    // Re-framed on the drawn boundary, not on the locate camera.
    expect(scene.boundary?.initialView.center.lat).toBeCloseTo(54.0005, 3);
    expect(scene.boundary?.initialView.zoom).toBeGreaterThan(15);
  });

  it("Next goes to step 2 and Back returns to the boundary with the ring intact", async () => {
    await mount();
    await click(en.gardenWizard.next);
    await act(async () => {
      scene.boundary!.onRingChange(RING);
    });
    await click(en.gardenWizard.next);
    expect(host.textContent).toContain(en.gardenReview.title);
    await click(en.gardenWizard.back);
    expect(host.textContent).toContain(en.gardenWizard.boundaryHint);
    expect(scene.boundary?.ring).toEqual(RING);
  });

  it("D5: re-frames the boundary to the measured map box, not an assumed phone size", async () => {
    // Pick a plot whose fitted zoom really differs between the two box sizes.
    const ringOf = (span: number): LngLat[] => [
      [25.0, 54.0],
      [25.0 + span, 54.0],
      [25.0 + span, 54.0 + span / 2],
      [25.0, 54.0 + span / 2],
    ];
    const span = [0.0005, 0.0007, 0.001, 0.0014, 0.002, 0.003, 0.004, 0.006].find(
      (sp) =>
        cameraForRing(ringOf(sp), { width: 320, height: 448 })!.zoom <
        cameraForRing(ringOf(sp))!.zoom,
    )!;
    expect(span).toBeDefined();
    const big = ringOf(span);
    const rect = (w: number, h: number) =>
      ({
        left: 0,
        top: 0,
        right: w,
        bottom: h,
        width: w,
        height: h,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const spy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue(rect(320, 480));
    await mount();
    await click(en.gardenWizard.next);
    await act(async () => {
      scene.boundary!.onRingChange(big);
    });
    await click(en.gardenWizard.back);
    await click(en.gardenWizard.next);
    const small = cameraForRing(big, { width: 320, height: 480 - 32 })!;
    const assumed = cameraForRing(big)!;
    expect(small.zoom).toBeLessThan(assumed.zoom);
    expect(scene.boundary?.initialView.zoom).toBe(small.zoom);
    spy.mockRestore();
  });

  describe("metrics and validation (V2-12)", () => {
    const BOWTIE: LngLat[] = [
      [25.0, 54.0],
      [25.001, 54.001],
      [25.001, 54.0],
      [25.0, 54.001],
    ];

    async function toBoundary() {
      await mount();
      await click(en.gardenWizard.next);
    }
    const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? "";

    it("shows area (m2 and ares), perimeter and corner count live", async () => {
      await toBoundary();
      await act(async () => {
        scene.boundary!.onRingChange(RING);
      });
      expect(host.textContent).toMatch(/Area ≈ [\d,]+ m² · [\d.]+ a/);
      expect(host.textContent).toMatch(/Perimeter \d+ m · 4 corners/);
      expect(scene.boundary?.tone).toBe("default");
      expect(scene.boundary?.maxCorners).toBe(200);
    });

    it("a crossing outline turns red, disables Next and explains why; fixing re-enables it", async () => {
      await toBoundary();
      await act(async () => {
        scene.boundary!.onRingChange(BOWTIE);
      });
      expect(scene.boundary?.tone).toBe("invalid");
      expect(button(en.gardenWizard.next).disabled).toBe(true);
      expect(alertText()).toContain(en.errors.boundaryInvalid);
      await click(en.gardenWizard.next);
      expect(host.textContent).not.toContain(en.gardenReview.title);

      await act(async () => {
        scene.boundary!.onRingChange(RING);
      });
      expect(scene.boundary?.tone).toBe("default");
      expect(host.querySelector('[role="alert"]')).toBeNull();
      expect(button(en.gardenWizard.next).disabled).toBe(false);
    });

    it("offers Undo back to the last valid shape", async () => {
      await toBoundary();
      await act(async () => {
        scene.boundary!.onRingChange(RING);
      });
      await act(async () => {
        scene.boundary!.onRingChange(BOWTIE);
      });
      await click(en.boundaryMetrics.undo);
      expect(scene.boundary?.ring).toEqual(RING);
      expect(button(en.gardenWizard.next).disabled).toBe(false);
    });

    it("a too-small plot disables Next with the too-small message", async () => {
      await toBoundary();
      await act(async () => {
        scene.boundary!.onRingChange([
          [25.0, 54.0],
          [25.0000001, 54.0],
          [25.0000001, 54.0000001],
        ]);
      });
      expect(button(en.gardenWizard.next).disabled).toBe(true);
      expect(alertText()).toContain(en.errors.boundaryTooSmall);
    });
  });
});
