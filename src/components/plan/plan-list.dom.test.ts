// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { ObjectKind } from "@/db/schema";
import type { ListSourceObject } from "@/lib/plan/list-view";
import { PlanList, type PlanListProps } from "./plan-list";

vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pt = { type: "point", x: 0, y: 0 } as const;
const objects: ListSourceObject[] = [
  { id: "t1", kind: "tree", name: "Obelis", geometry: pt },
  { id: "t2", kind: "tree", name: "Ąžuolas", geometry: pt },
  {
    id: "b1",
    kind: "bed",
    name: "Morkos",
    geometry: { type: "rect", x: 0, y: 0, w: 3, h: 1, rot: 0 },
  },
];

let container: HTMLDivElement;
let root: Root;

async function render(props: Partial<PlanListProps> = {}, messages = en, locale = "en") {
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        children: createElement(PlanList, { objects, gardenAreaM2: 3420, ...props }),
      }),
    ),
  );
}

async function type(value: string) {
  const input = container.querySelector<HTMLInputElement>("input[type=search]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("PlanList", () => {
  it("groups by type with headings, counts, links and a labelled search", async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>("input[type=search]")!;
    expect(container.querySelector(`label[for="${input.id}"]`)?.textContent).toBe("Search objects");
    const headings = [...container.querySelectorAll("h2")].map((h) => h.textContent);
    expect(headings[0]).toContain("Beds · 1");
    expect(headings[1]).toContain("Trees · 2");
    expect(container.querySelectorAll("section ul").length).toBe(2);
    const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("/objects/t1");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("3 objects found");
  });

  it("shows the area summary in m² and ares", async () => {
    await render();
    const text = container.querySelector("dl")!.textContent!;
    expect(text).toContain("3,420 m² · 34.2 a");
    expect(text).toContain("3 m²");
  });

  it("formats Lithuanian numbers and copy", async () => {
    await render({}, lt as typeof en, "lt");
    expect(container.querySelector("dl")!.textContent).toContain("34,2 a");
    expect(container.querySelector("h2")!.textContent).toContain("Lysvės · 1");
  });

  it("searches diacritic-insensitively and announces the count", async () => {
    await render();
    await type("azuol");
    const rows = [...container.querySelectorAll("li a")].map((a) => a.getAttribute("href"));
    expect(rows).toEqual(["/objects/t2"]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 object found");
  });

  it("shows a helpful empty state for no results and can clear", async () => {
    await render();
    await type("zzz");
    expect(container.textContent).toContain('Nothing matches "zzz"');
    expect(container.querySelector('[role="status"]')?.textContent).toBe("No objects found");
    const clear = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Clear search",
    )!;
    await act(async () => clear.click());
    expect(container.querySelectorAll("li a").length).toBe(3);
  });

  it("wraps a long unbroken query in the no-results title", async () => {
    await render();
    await type("x".repeat(80));
    const title = [...container.querySelectorAll("p")].find((p) =>
      p.textContent?.includes("Nothing matches"),
    )!;
    expect(title.className).toContain("break-words");
  });

  it("shows an empty state when there are no objects", async () => {
    await render({ objects: [] });
    expect(container.textContent).toContain("No objects yet");
    expect(container.querySelector("li")).toBeNull();
  });

  it("respects active kind filters", async () => {
    await render({ visibleKinds: new Set<ObjectKind>(["bed"]) });
    expect([...container.querySelectorAll("li a")].map((a) => a.getAttribute("href"))).toEqual([
      "/objects/b1",
    ]);
    expect(container.textContent).toContain("Filters are on");
  });

  it("collapses long groups and expands on request", async () => {
    const many: ListSourceObject[] = Array.from({ length: 30 }, (_, i) => ({
      id: `p${i}`,
      kind: "plant" as const,
      name: `Plant ${i}`,
      geometry: pt,
    }));
    await render({ objects: many });
    expect(container.querySelectorAll("li a").length).toBe(8);
    const btn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Show all 30",
    )!;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await act(async () => btn.click());
    expect(container.querySelectorAll("li a").length).toBe(30);
  });
});
