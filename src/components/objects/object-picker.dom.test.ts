// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { ObjectPickerData } from "@/actions/object-picker";
import { ObjectPicker, type ObjectPickerProps } from "./object-picker";

const h = vi.hoisted(() => ({
  load: vi.fn(),
}));

vi.mock("@/actions/object-picker", () => ({
  loadObjectPickerData: (...a: unknown[]) => h.load(...a),
}));

// The real viewport and layers need layout; the picker only depends on the
// `objects` it hands over and on `onSelect` coming back.
vi.mock("@/components/plan/image-viewport", () => ({ ImageViewport: () => null }));
vi.mock("@/components/plan/plan-object-layer", async () => {
  const React = await import("react");
  return {
    PlanObjectLayer: (p: {
      objects: { id: string; name: string | null }[];
      onSelect?: (id: string) => void;
    }) =>
      React.createElement(
        "div",
        null,
        p.objects.map((o) =>
          React.createElement(
            "button",
            {
              key: o.id,
              type: "button",
              "data-map-object": o.id,
              onClick: () => p.onSelect?.(o.id),
            },
            o.name,
          ),
        ),
      ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pt = { type: "point", x: 0, y: 0 } as const;
const data: ObjectPickerData = {
  objects: [
    { id: "t1", kind: "tree", name: "Obelis", geometry: pt, family: null },
    { id: "t2", kind: "tree", name: "Ąžuolas", geometry: pt, family: null },
    {
      id: "b1",
      kind: "bed",
      name: "Morkos",
      geometry: { type: "rect", x: 0, y: 0, w: 3, h: 1, rot: 0 },
      family: "other",
    },
    { id: "l1", kind: "lawn", name: null, geometry: pt, family: null },
  ],
  info: { t1: { species: ["Apple"], varieties: ["Antaninis"], terms: [] } },
  map: {
    origin: { lat: 0, lng: 0 },
    center: { lat: 0, lng: 0 },
    zoom: 18,
    heading: 0,
    image: { src: null, widthPx: 2000, heightPx: 2000, mpp: 0.05 },
    blank: true,
  },
};

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();

async function render(props: Partial<ObjectPickerProps> = {}, messages = en, locale = "en") {
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        children: createElement(ObjectPicker, {
          gardenId: "g1",
          value: null,
          onChange,
          id: "pick",
          ...props,
        }),
      }),
    ),
  );
}

const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel);
const trigger = () => q<HTMLButtonElement>("#pick")!;
const search = () => q<HTMLInputElement>('input[role="combobox"]')!;

async function open() {
  await act(async () => trigger().click());
}
async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      search(),
      value,
    );
    search().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function key(k: string) {
  await act(async () => {
    search().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
}
const optionTexts = () =>
  [...document.body.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const buttonByText = (text: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;

beforeEach(() => {
  onChange.mockReset();
  h.load.mockReset().mockResolvedValue({ ok: true, data });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("ObjectPicker", () => {
  it("does not load anything until it is used", async () => {
    await render();
    expect(h.load).not.toHaveBeenCalled();
    expect(trigger().textContent).toContain("Choose an object");
    expect(trigger().getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("loads the current garden only and passes the locale", async () => {
    await render();
    await open();
    expect(h.load).toHaveBeenCalledWith("g1", "en");
  });

  it("groups results by type in catalog order, omitting the lawn", async () => {
    await render();
    await open();
    const groups = [...document.body.querySelectorAll('[role="group"]')];
    const names = groups.map(
      (g) => document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent,
    );
    expect(names).toEqual(["Beds · 1", "Trees · 2"]);
    expect(optionTexts()).toHaveLength(3);
    expect(q('[role="listbox"]')).not.toBeNull();
    expect(optionTexts().join("|")).toContain("Antaninis");
  });

  it("searches diacritic-insensitively, by species, and announces the count", async () => {
    await render();
    await open();
    await type("azuol");
    expect(optionTexts()).toEqual(["Ąžuolas"].map((n) => expect.stringContaining(n)));
    expect(q('[role="status"]')?.textContent).toBe("1 object found");
    await type("apple");
    expect(optionTexts()[0]).toContain("Obelis");
  });

  it("shows a no-results state", async () => {
    await render();
    await open();
    await type("zzz");
    expect(document.body.textContent).toContain('Nothing matches "zzz"');
    expect(q('[role="listbox"]')).toBeNull();
  });

  it("shows a clear empty state for a garden without objects", async () => {
    h.load.mockResolvedValue({ ok: true, data: { ...data, objects: [] } });
    await render();
    await open();
    expect(document.body.textContent).toContain("No objects yet");
    expect(buttonByText("Pick on map")).toBeUndefined();
  });

  it("works from the keyboard: arrows move, Enter picks, aria-activedescendant follows", async () => {
    await render();
    await open();
    expect(search().getAttribute("aria-expanded")).toBe("true");
    await key("ArrowDown");
    const first = document.getElementById(search().getAttribute("aria-activedescendant")!)!;
    expect(first.getAttribute("role")).toBe("option");
    expect(first.textContent).toContain("Morkos");
    await key("ArrowDown");
    await key("ArrowDown");
    await key("ArrowDown"); // clamps at the last option
    const last = document.getElementById(search().getAttribute("aria-activedescendant")!)!;
    expect(last.textContent).toContain("Obelis");
    await key("ArrowUp");
    await key("Enter");
    expect(onChange).toHaveBeenCalledWith("t2");
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("picks with a click and marks the chosen option", async () => {
    await render({ value: "t1" });
    await open();
    const chosen = document.body.querySelector('[role="option"][aria-selected="true"]')!;
    expect(chosen.textContent).toContain("Obelis");
    const morkos = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      o.textContent?.includes("Morkos"),
    )!;
    await act(async () => morkos.click());
    expect(onChange).toHaveBeenCalledWith("b1");
  });

  it("loads once and reopens from the cached data", async () => {
    await render();
    await open();
    expect(h.load).toHaveBeenCalledTimes(1);
    await key("Escape");
    expect(q('[role="dialog"]')).toBeNull();
    await open();
    expect(q('[role="option"]')).not.toBeNull();
    expect(h.load).toHaveBeenCalledTimes(1);
  });

  it("shows the selected object's name on the trigger and can clear it", async () => {
    await render({ value: "t2" });
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(trigger().textContent).toContain("Ąžuolas");
    await act(async () =>
      document.body
        .querySelector<HTMLButtonElement>('button[aria-label="Remove the linked object"]')!
        .click(),
    );
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("pick on map opens the map and returns the chosen object", async () => {
    await render();
    await open();
    await act(async () => buttonByText("Pick on map").click());
    expect(q('[data-testid="object-picker-map"]')).not.toBeNull();
    expect(
      [...document.body.querySelectorAll("[data-map-object]")].map((b) =>
        b.getAttribute("data-map-object"),
      ),
    ).toEqual(["t1", "t2", "b1"]); // the lawn (l1) is not offered
    await act(async () => q<HTMLButtonElement>('[data-map-object="t2"]')!.click());
    expect(onChange).toHaveBeenCalledWith("t2");
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("can go back from the map to the list", async () => {
    await render();
    await open();
    await act(async () => buttonByText("Pick on map").click());
    await act(async () => buttonByText("Back to the list").click());
    expect(search()).not.toBeNull();
  });

  it("hides pick-on-map for a garden without a map", async () => {
    h.load.mockResolvedValue({ ok: true, data: { ...data, map: null } });
    await render();
    await open();
    expect(buttonByText("Pick on map")).toBeUndefined();
  });

  it("offers a retry when loading fails", async () => {
    h.load.mockResolvedValueOnce({ ok: false, error: "generic" });
    await render();
    await open();
    expect(q('[role="alert"]')?.textContent).toContain("Could not load");
    await act(async () => buttonByText("Try again").click());
    expect(optionTexts()).toHaveLength(3);
  });

  it("labels the search and the dialog, with 44px targets on the trigger", async () => {
    await render();
    await open();
    expect(search().getAttribute("aria-label")).toBe("Search objects");
    expect(q('[role="dialog"]')?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(trigger().className).toContain("h-11");
  });

  it("renders Lithuanian copy", async () => {
    await render({}, lt as typeof en, "lt");
    expect(trigger().textContent).toContain("Pasirinkite objektą");
    await open();
    expect(document.body.textContent).toContain("Lysvės · 1");
    expect(buttonByText("Pasirinkti žemėlapyje")).toBeDefined();
  });
});
