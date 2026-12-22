// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { ObjectPicker } from "./object-picker";

const h = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/actions/object-picker", () => ({
  loadObjectPickerData: (...a: unknown[]) => h.load(...a),
}));
vi.mock("@/components/plan/plan-map-layer", async () => {
  const React = await import("react");
  return {
    PlanMapLayer: (p: { children?: React.ReactNode }) =>
      React.createElement("div", null, p.children),
  };
});
vi.mock("@/components/plan/plan-object-layer", async () => {
  const React = await import("react");
  return {
    PlanObjectLayer: (p: { objects: { id: string }[]; onSelect?: (id: string) => void }) =>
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
            o.id,
          ),
        ),
      ),
  };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pt = { type: "point", x: 0, y: 0 } as const;
const data = {
  objects: [
    { id: "t1", kind: "tree", name: "Obelis", geometry: pt, family: null },
    { id: "l1", kind: "lawn", name: null, geometry: pt, family: null },
  ],
  info: {},
  map: { origin: { lat: 1, lng: 1 }, center: { lat: 1, lng: 1 }, zoom: 18, heading: 0 },
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  h.load.mockReset().mockResolvedValue({ ok: true, data });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

function Harness({ initial }: { initial: string | null }) {
  const [v, setV] = useState<string | null>(initial);
  return createElement(ObjectPicker, { gardenId: "g1", value: v, onChange: setV, id: "pick" });
}
async function render(initial: string | null) {
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Harness, { initial }),
      }),
    ),
  );
}

describe("QA probes", () => {
  it("map hides the lawn, like the list", async () => {
    await render(null);
    const trigger = document.querySelector<HTMLButtonElement>("#pick")!;
    await act(async () => trigger.click());
    const optionIds = [...document.querySelectorAll('[role="option"]')].length;
    expect(optionIds).toBe(1); // list: tree only
    const mapBtn = [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Pick on map"),
    )!;
    await act(async () => mapBtn.click());
    expect(document.querySelector('[data-map-object="l1"]')).toBeNull();
    expect(document.querySelector('[data-map-object="t1"]')).not.toBeNull();
  });

  it("returns focus to the trigger after picking from the list", async () => {
    await render(null);
    const trigger = document.querySelector<HTMLButtonElement>("#pick")!;
    trigger.focus();
    await act(async () => trigger.click());
    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(document.activeElement?.id).toBe("pick");
  });

  it("a saved value whose object is gone shows the fallback label and can be cleared", async () => {
    await render("gone");
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(document.querySelector("#pick")!.textContent).toContain("Linked object");
    expect(document.querySelector('button[aria-label="Remove the linked object"]')).not.toBeNull();
  });
});
