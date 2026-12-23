// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { ProgressFormDialog } from "./progress-form-dialog";

const h = vi.hoisted(() => ({ create: vi.fn(), refresh: vi.fn() }));

vi.mock("@/actions/progress", () => ({
  createProgressLog: (...a: unknown[]) => h.create(...a),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
// The picker has its own tests; here only the value/onChange contract matters.
vi.mock("@/components/objects/object-picker", async () => {
  const React = await import("react");
  return {
    ObjectPicker: (p: { id?: string; onChange: (v: string | null) => void }) =>
      React.createElement(
        "button",
        { id: p.id, type: "button", onClick: () => p.onChange("obj1") },
        "pick",
      ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function mount(locale: "en" | "lt" = "en") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(ProgressFormDialog, {
          gardenId: "g1",
          open: true,
          onOpenChange: vi.fn(),
        }),
      }),
    );
  });
}

const labels = () => [...document.querySelectorAll("label")].map((l) => l.textContent);

beforeEach(() => {
  h.create.mockReset().mockResolvedValue({ ok: true, data: { id: "p1" } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ProgressFormDialog", () => {
  it("shows Object (no Bed / Plant), the Date label and the photo limit text", () => {
    mount();
    act(() => {
      (document.querySelector("button[type=button].self-start") as HTMLButtonElement).click();
    });
    expect(labels()).toContain("Object");
    expect(labels()).toContain("Date");
    expect(labels()).not.toContain("Today");
    expect(labels()).not.toContain("Bed");
    expect(labels()).not.toContain("Plant");
    expect(document.body.textContent).toContain("Limit — 10 photos");
    expect(document.querySelector("label[for=progress-object]")?.textContent).toBe("Object");
  });

  it("uses the Lithuanian copy", () => {
    mount("lt");
    expect(document.body.textContent).toContain("Limitas — 10 nuotraukų");
    expect(labels()).toContain("Objektas");
  });

  it("saves the picked object and harvest kg", async () => {
    mount();
    const note = document.querySelector("#progress-note") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        note,
        "Picked",
      );
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      (document.querySelector("#progress-object") as HTMLButtonElement).click();
      (document.querySelector("button[type=button].self-start") as HTMLButtonElement).click();
    });
    const kg = document.querySelector("#metric-harvest") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(kg, "1.2");
      kg.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      (document.querySelector("button[type=submit]") as HTMLButtonElement).click();
    });
    expect(h.create).toHaveBeenCalledTimes(1);
    const [gardenId, input] = h.create.mock.calls[0];
    expect(gardenId).toBe("g1");
    expect(input).toMatchObject({ objectId: "obj1", metrics: { harvestKg: 1.2 }, note: "Picked" });
    expect(input).not.toHaveProperty("bedId");
  });

  it("shows a message and does not save when a measurement is invalid", async () => {
    mount();
    const note = document.querySelector("#progress-note") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        note,
        "Hi",
      );
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      (document.querySelector("button[type=button].self-start") as HTMLButtonElement).click();
    });
    const kg = document.querySelector("#metric-harvest") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(kg, "-3");
      kg.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // Dispatch submit directly: the browser's own min=0 check would otherwise stop the click first.
    await act(async () => {
      document
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(h.create).not.toHaveBeenCalled();
    expect(document.querySelector("#metric-error")?.textContent).toContain("100,000 kg");
    expect(kg.getAttribute("aria-invalid")).toBe("true");
  });

  it("clears the metric error as soon as the field is edited", async () => {
    mount();
    const note = document.querySelector("#progress-note") as HTMLTextAreaElement;
    const setText = (el: HTMLInputElement | HTMLTextAreaElement, v: string) =>
      act(async () => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
        Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await setText(note, "Hi");
    act(() => {
      (document.querySelector("button[type=button].self-start") as HTMLButtonElement).click();
    });
    const kg = document.querySelector("#metric-harvest") as HTMLInputElement;
    await setText(kg, "200000");
    await act(async () => {
      document
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(document.querySelector("#metric-error")).not.toBeNull();
    await setText(kg, "5");
    expect(document.querySelector("#metric-error")).toBeNull();
    expect(kg.getAttribute("aria-invalid")).toBeNull();
  });
});
