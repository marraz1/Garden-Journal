// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { ObjectEditData } from "@/lib/queries/object-edit";
import { ObjectEditForm } from "./object-edit-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  update: vi.fn(),
  search: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
}));
vi.mock("@/actions/objects", () => ({ updateObject: h.update }));
vi.mock("@/actions/plants", () => ({ searchCatalog: h.search }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: h.success, error: vi.fn() } }));

const TREE: ObjectEditData = {
  id: "o1",
  gardenId: "g1",
  kind: "tree",
  name: "Old",
  catalogId: "c1",
  catalogName: "Apple",
  catalogLatinName: "Malus domestica",
  variety: "Antaninis",
  plantedYear: 2012,
  geometryType: "point",
  diameterM: "5",
};

let host: HTMLDivElement;
let root: Root;

async function mount(data: ObjectEditData = TREE, locale: "en" | "lt" = "en") {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(ObjectEditForm, { gardenId: "g1", data, maxYear: 2026 }),
      }),
    );
  });
}

const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const byLabel = (text: string) =>
  [...host.querySelectorAll("label")].find((l) => l.textContent?.includes(text));
const input = (label: string) =>
  host.querySelector<HTMLInputElement>(`#${CSS.escape(byLabel(label)!.htmlFor)}`)!;

async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    q<HTMLFormElement>("form")!.requestSubmit();
  });
}
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  h.update.mockReset().mockResolvedValue({ ok: true, data: { id: "o1" } });
  h.search.mockReset().mockResolvedValue([]);
  h.push.mockReset();
  h.refresh.mockReset();
  h.success.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

describe("ObjectEditForm", () => {
  it("shows the fields for a tree, prefilled", async () => {
    await mount();
    expect(input("Name").value).toBe("Old");
    expect(input("Variety").value).toBe("Antaninis");
    expect(input("Planting year").value).toBe("2012");
    expect(input("Diameter").value).toBe("5");
    expect(host.textContent).toContain("Apple");
  });

  it("hides species, variety and year for a non-planted kind, keeps size for points", async () => {
    await mount({ ...TREE, kind: "other", catalogId: null, catalogName: null });
    expect(byLabel("Species")).toBeUndefined();
    expect(byLabel("Variety")).toBeUndefined();
    expect(byLabel("Diameter")).toBeDefined();
    await mount({ ...TREE, kind: "building", geometryType: "polygon", diameterM: "" });
    expect(byLabel("Diameter")).toBeUndefined();
  });

  it("saves only the changed fields, toasts Saved, returns to the object page", async () => {
    await mount();
    await type(input("Planting year"), "2015");
    await submit();
    expect(h.update).toHaveBeenCalledWith("g1", "o1", {
      attributes: { plantedYear: 2015 },
    });
    expect(h.success).toHaveBeenCalledWith("Saved");
    expect(h.push).toHaveBeenCalledWith("/objects/o1");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("rejects an out-of-range year inline without calling the server, keeping input", async () => {
    await mount();
    await type(input("Planting year"), "1850");
    await type(input("Name"), "Keep me");
    await submit();
    expect(h.update).not.toHaveBeenCalled();
    const year = input("Planting year");
    expect(year.getAttribute("aria-invalid")).toBe("true");
    expect(host.textContent).toContain("Year must be between 1900 and 2026");
    expect(document.activeElement).toBe(year);
    expect(input("Name").value).toBe("Keep me");
  });

  it("rejects a bad diameter inline", async () => {
    await mount();
    await type(input("Diameter"), "80");
    await submit();
    expect(h.update).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Diameter must be between 0.1 and 50 m");
  });

  it("rejects a blank diameter instead of silently keeping the old one", async () => {
    await mount();
    await type(input("Diameter"), "");
    await submit();
    expect(h.update).not.toHaveBeenCalled();
    expect(input("Diameter").getAttribute("aria-invalid")).toBe("true");
    expect(host.textContent).toContain("Enter a number, e.g. 2.5");
  });

  it("keeps the form state and shows the server error on failure", async () => {
    h.update.mockResolvedValue({ ok: false, error: "objectInvalid" });
    await mount();
    await type(input("Name"), "Typed");
    await submit();
    expect(host.textContent).toContain("Invalid object data");
    expect(input("Name").value).toBe("Typed");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("maps a server year field error inline", async () => {
    h.update.mockResolvedValue({
      ok: false,
      error: "objectInvalid",
      fieldErrors: { plantedYear: ["outOfRange"] },
    });
    await mount();
    await type(input("Planting year"), "2020");
    await submit();
    expect(input("Planting year").getAttribute("aria-invalid")).toBe("true");
  });

  it("formats the out-of-range diameter message per locale", async () => {
    await mount(TREE, "lt");
    await type(input("Skersmuo"), "99");
    await submit();
    expect(host.textContent).toContain("nuo 0,1 iki 50 m");
  });

  it("keeps state when the call throws", async () => {
    h.update.mockRejectedValue(new Error("net"));
    await mount();
    await type(input("Name"), "Typed");
    await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(input("Name").value).toBe("Typed");
  });

  it("changing the type asks for confirmation before saving", async () => {
    await mount();
    const bush = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (r) => r.value === "bush",
    )!;
    await act(async () => bush.click());
    await submit();
    expect(h.update).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Change type?");
    await act(async () => button("Change type").click());
    expect(h.update).toHaveBeenCalledWith("g1", "o1", { kind: "bush" });
  });

  it("cancelling the confirmation writes nothing", async () => {
    await mount();
    const bush = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (r) => r.value === "bush",
    )!;
    await act(async () => bush.click());
    await submit();
    await act(async () => button("Cancel").click());
    expect(h.update).not.toHaveBeenCalled();
  });

  it("disables incompatible kinds with the reason (tree to building needs an area)", async () => {
    await mount();
    const building = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (r) => r.value === "building",
    )!;
    expect(building.disabled).toBe(true);
    expect(host.textContent).toContain("Needs an area on the map");
    const bed = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (r) => r.value === "bed",
    )!;
    expect(bed.disabled).toBe(true);
  });

  it("a bed's type is read-only", async () => {
    await mount({
      ...TREE,
      kind: "bed",
      catalogId: null,
      catalogName: null,
      geometryType: "rect",
      diameterM: "",
    });
    expect(host.querySelectorAll('input[type="radio"]').length).toBe(0);
    expect(host.textContent).toContain("The type of a bed cannot be changed");
  });

  it("renders in Lithuanian", async () => {
    await mount(TREE, "lt");
    expect(host.textContent).toContain("Sodinimo metai");
    expect(host.textContent).toContain("Išsaugoti");
  });

  it("formats the diameter hint with the locale's decimal separator", async () => {
    await mount(TREE, "lt");
    expect(host.textContent).toContain("Nuo 0,1 iki 50 m");
    await mount(TREE, "en");
    expect(host.textContent).toContain("Between 0.1 and 50 m");
  });
});

describe("species combobox", () => {
  it("searches the catalog, is operable by keyboard and selects", async () => {
    vi.useFakeTimers();
    try {
      h.search.mockResolvedValue([
        { id: "c9", name: "Pear", latinName: "Pyrus communis" },
        { id: "c8", name: "Plum", latinName: "Prunus domestica" },
      ]);
      await mount();
      const box = host.querySelector<HTMLInputElement>('[role="combobox"]')!;
      expect(box.getAttribute("aria-expanded")).toBe("false");
      await act(async () => box.focus());
      await type(box, "p");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(h.search).toHaveBeenLastCalledWith("p", "en");
      expect(box.getAttribute("aria-expanded")).toBe("true");
      const opts = host.querySelectorAll('[role="option"]');
      expect(opts.length).toBe(2);
      expect(box.getAttribute("aria-activedescendant")).toBe(opts[0].id);
      await act(async () => {
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      });
      expect(box.getAttribute("aria-activedescendant")).toBe(opts[1].id);
      await act(async () => {
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      expect(h.update).not.toHaveBeenCalled(); // Enter picks, does not submit
      expect(host.textContent).toContain("Plum");
      await submit();
      expect(h.update).toHaveBeenCalledWith("g1", "o1", { catalogId: "c8" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls the active option into view as the arrow keys move it", async () => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      h.search.mockResolvedValue([
        { id: "c9", name: "Pear", latinName: null },
        { id: "c8", name: "Plum", latinName: null },
      ]);
      await mount();
      const box = host.querySelector<HTMLInputElement>('[role="combobox"]')!;
      await act(async () => box.focus());
      await type(box, "p");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      scroll.mockClear();
      await act(async () => {
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      });
      expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
      expect(scroll.mock.contexts.at(-1)).toBe(host.querySelectorAll('[role="option"]')[1]);
    } finally {
      vi.useRealTimers();
      // @ts-expect-error jsdom does not implement it; restore the absence
      delete Element.prototype.scrollIntoView;
    }
  });

  it("clearing the species sends catalogId null", async () => {
    await mount();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Clear species"]')!.click(),
    );
    await submit();
    expect(h.update).toHaveBeenCalledWith("g1", "o1", { catalogId: null });
  });
});
