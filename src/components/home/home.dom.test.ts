// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { buildOverviewSketch, summarizeObjects, type HarvestItem } from "@/lib/home";
import type { PlanObject } from "@/lib/plan/object-layer";
import { GardenOverview } from "./garden-overview";
import { HarvestSoon } from "./harvest-soon";
import { StartPlot } from "./start-plot";
import { TodayTasks } from "./today-tasks";

vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
  };
});
vi.mock("@/components/tasks/task-checkbox", async () => {
  const React = await import("react");
  return {
    TaskCheckbox: ({ taskId, readOnly }: { taskId: string; readOnly?: boolean }) =>
      React.createElement("input", { type: "checkbox", "data-id": taskId, disabled: !!readOnly }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(node: ReactElement, messages = en, locale = "en") {
  await act(async () =>
    root.render(createElement(NextIntlClientProvider, { locale, messages, children: node })),
  );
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

const tree: PlanObject = {
  id: "t",
  kind: "tree",
  name: "Apple",
  geometry: { type: "point", x: 5, y: 5, r: 2 },
  family: null,
};
const ring = [
  [0, 0],
  [20, 0],
  [20, 10],
  [0, 10],
] as const;
const base = {
  legacyCounts: { beds: 0, plants: 0 },
  canEdit: true,
};

describe("GardenOverview", () => {
  const objects = [tree, tree, { ...tree, id: "b", kind: "bed" as const }];
  it("shows the mini map, area, counts and links to the plan", async () => {
    await render(
      createElement(GardenOverview, {
        ...base,
        isV2: true,
        areaM2: 3420,
        summary: summarizeObjects(objects),
        sketch: buildOverviewSketch({ boundary: ring, objects }),
      }),
    );
    expect(container.querySelector("svg[data-testid=home-mini-map]")).not.toBeNull();
    expect(container.querySelector("svg")?.getAttribute("role")).toBe("img");
    expect(container.textContent).toContain("3,420 m²");
    expect(container.textContent).toContain("1 bed");
    expect(container.textContent).toContain("2 trees");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/plan");
    expect(container.querySelector("[data-testid=home-no-objects]")).toBeNull();
    // Nothing from the Maps stack: no script, iframe or image is rendered.
    expect(container.querySelector("script,iframe,img")).toBeNull();
  });
  it("localises counts with Lithuanian plurals and shows the lawn", async () => {
    const lawn: PlanObject = {
      id: "l",
      kind: "lawn",
      name: null,
      family: null,
      geometry: {
        type: "multipolygon",
        polygons: [
          {
            outer: [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
              [0, 0],
            ],
            holes: [],
          },
        ],
      },
    };
    const many = [tree, tree, tree, tree, tree, tree, tree, tree, tree, tree, tree, lawn];
    await render(
      createElement(GardenOverview, {
        ...base,
        isV2: true,
        areaM2: null,
        summary: summarizeObjects(many),
        sketch: null,
      }),
      lt as typeof en,
      "lt",
    );
    expect(container.textContent).toContain("11 medžių");
    expect(container.textContent).toContain("Veja 100 m²");
  });
  it("V2 garden with no objects keeps the plot map and offers the add call to action", async () => {
    await render(
      createElement(GardenOverview, {
        ...base,
        isV2: true,
        areaM2: 500,
        summary: summarizeObjects([]),
        sketch: buildOverviewSketch({ boundary: ring, objects: [] }),
      }),
    );
    const empty = container.querySelector("[data-testid=home-no-objects]")!;
    expect(empty.textContent).toContain("Nothing on the plan yet");
    expect(empty.querySelector("a")?.getAttribute("href")).toBe("/plan");
    expect(empty.querySelector("a")?.textContent).toBe("Add the first object");
    // The button is not nested inside the overview link.
    expect(empty.closest("a")).toBeNull();
    expect(container.querySelector("svg[data-testid=home-mini-map]")).not.toBeNull();
  });
  it("viewers get a plain 'open the plan' link instead of an add prompt", async () => {
    await render(
      createElement(GardenOverview, {
        ...base,
        canEdit: false,
        isV2: true,
        areaM2: null,
        summary: summarizeObjects([]),
        sketch: null,
      }),
    );
    expect(container.querySelector("[data-testid=home-no-objects] a")?.textContent).toBe(
      "Open the plan",
    );
  });
  it("V1 garden: bed and plant summary, no map", async () => {
    await render(
      createElement(GardenOverview, {
        ...base,
        isV2: false,
        areaM2: null,
        legacyCounts: { beds: 8, plants: 14 },
        summary: summarizeObjects([]),
        sketch: null,
      }),
    );
    expect(container.querySelector("svg[data-testid=home-mini-map]")).toBeNull();
    expect(container.textContent).toContain("8 beds");
    expect(container.textContent).toContain("14 plants");
    expect(container.querySelector("[data-testid=home-no-objects]")).toBeNull();
  });
  it("V1 garden with nothing in it gets the empty call to action", async () => {
    await render(
      createElement(GardenOverview, {
        ...base,
        isV2: false,
        areaM2: null,
        summary: summarizeObjects([]),
        sketch: null,
      }),
    );
    expect(container.querySelector("[data-testid=home-no-objects]")).not.toBeNull();
  });
});

describe("HarvestSoon", () => {
  const items: HarvestItem[] = [
    { id: "p", name: "Lettuce", kind: null, sortDate: "2026-12-28", precision: "day", month: 12 },
    { id: "a", name: "Apple", kind: "tree", sortDate: "2027-02-01", precision: "month", month: 2 },
    { id: "c", name: null, kind: "bush", sortDate: "2026-12-22", precision: "month", month: 12 },
  ];
  it("lists plants by day and trees/shrubs by season month, falling back to the kind label", async () => {
    await render(createElement(HarvestSoon, { items, today: "2026-12-22" }));
    const rows = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows[0]).toContain("Lettuce");
    expect(rows[0]).toContain("Dec 28");
    expect(rows[1]).toContain("Apple");
    expect(rows[1]).toContain("February");
    expect(rows[2]).toContain("Bush");
    expect(rows[2]).toContain("in season");
  });
  it("shows a dash when nothing is due", async () => {
    await render(createElement(HarvestSoon, { items: [], today: "2026-12-22" }));
    expect(container.querySelector("ul")).toBeNull();
    expect(container.textContent).toContain("—");
  });
});

describe("TodayTasks", () => {
  it("shows the object tag and marks overdue tasks", async () => {
    await render(
      createElement(TodayTasks, {
        today: "2026-12-22",
        canEdit: true,
        tasks: [
          {
            id: "1",
            title: "Prune the apple",
            dueDate: "2026-12-22",
            tag: { kind: "tree", name: "Apple" },
          },
          {
            id: "2",
            title: "Water",
            dueDate: "2026-12-20",
            tag: { kind: "greenhouse", name: null },
          },
          { id: "3", title: "Loose task", dueDate: "2026-12-22", tag: null },
        ],
      }),
    );
    const tags = [...container.querySelectorAll("[data-testid=task-object-tag]")].map(
      (n) => n.textContent,
    );
    expect(tags).toEqual(["Apple", "Greenhouse"]);
    expect(container.textContent).toContain("Overdue");
    expect(container.querySelectorAll("li")).toHaveLength(3);
    expect(container.querySelector("li a")).toBeNull();
  });
  it("disables the checkboxes for viewers and enables them for editors", async () => {
    const tasks = [{ id: "1", title: "Water", dueDate: "2026-12-22", tag: null }];
    const boxes = () => [...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    await render(createElement(TodayTasks, { tasks, today: "2026-12-22", canEdit: false }));
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0].disabled).toBe(true);
    await render(createElement(TodayTasks, { tasks, today: "2026-12-22", canEdit: true }));
    expect(boxes()[0].disabled).toBe(false);
  });
  it("says so when nothing is due", async () => {
    await render(createElement(TodayTasks, { tasks: [], today: "2026-12-22", canEdit: true }));
    expect(container.textContent).toContain("Nothing due today");
  });
});

describe("StartPlot (no garden)", () => {
  it("leads to the wizard and explains the invitation route", async () => {
    await render(createElement(StartPlot));
    expect(container.querySelector("h1")?.textContent).toBe("Let's start with the plot");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/gardens/new");
    const summary = container.querySelector("summary")!;
    expect(summary.textContent).toBe("I have an invitation");
    expect(container.querySelector("details")?.textContent).toContain("invitation link");
  });
  it("is localised", async () => {
    await render(createElement(StartPlot), lt as typeof en, "lt");
    expect(container.querySelector("h1")?.textContent).toBe("Pradėkime nuo sklypo");
    expect(container.querySelector("summary")?.textContent).toBe("Turiu kvietimą į sodą");
  });
});

describe("message parity", () => {
  it("dashboard keys match between lt and en", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" ? keys(v as object, `${p}${k}.`) : [`${p}${k}`],
      );
    expect(keys(lt.dashboard).sort()).toEqual(keys(en.dashboard).sort());
  });
});
