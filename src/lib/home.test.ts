import { describe, expect, it } from "vitest";
import type { PlanObject } from "@/lib/plan/object-layer";
import {
  buildOverviewSketch,
  countedKinds,
  HARVEST_SOON_DAYS,
  mergeHarvests,
  seasonStart,
  summarizeObjects,
  type HarvestItem,
} from "./home";

const obj = (
  id: string,
  kind: PlanObject["kind"],
  geometry: PlanObject["geometry"],
): PlanObject => ({
  id,
  kind,
  name: null,
  geometry,
  family: null,
});
const tree = (id: string) => obj(id, "tree", { type: "point", x: 1, y: 2, r: 2 });
const lawn = obj("l", "lawn", {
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
      holes: [
        [
          [2, 2],
          [4, 2],
          [4, 4],
          [2, 4],
          [2, 2],
        ],
      ],
    },
  ],
});

describe("summarizeObjects", () => {
  it("counts per kind, excludes the lawn and nets holes out of its area", () => {
    const s = summarizeObjects([
      tree("a"),
      tree("b"),
      lawn,
      obj("g", "greenhouse", tree("x").geometry),
    ]);
    expect(s.counts).toEqual({ tree: 2, greenhouse: 1 });
    expect(s.total).toBe(3);
    expect(s.lawnAreaM2).toBe(96);
  });
  it("has no lawn area without a lawn, and an empty garden is empty", () => {
    expect(summarizeObjects([tree("a")]).lawnAreaM2).toBeNull();
    expect(summarizeObjects([])).toEqual({ counts: {}, total: 0, lawnAreaM2: null });
  });
  it("lists counted kinds in catalog order", () => {
    expect(countedKinds({ tree: 1, bed: 2, bush: 0 })).toEqual(["bed", "tree"]);
  });
});

describe("buildOverviewSketch", () => {
  const ring = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ] as const;
  it("is null without a usable boundary (V1 gardens draw no map)", () => {
    expect(buildOverviewSketch({ boundary: null, objects: [] })).toBeNull();
    expect(buildOverviewSketch({ boundary: ring.slice(0, 2), objects: [] })).toBeNull();
    expect(
      buildOverviewSketch({
        boundary: [
          [0, 0],
          [1, NaN],
          [2, 2],
        ],
        objects: [],
      }),
    ).toBeNull();
  });
  it("fits the plot, flips y for SVG and paints the lawn under points", () => {
    const s = buildOverviewSketch({ boundary: ring, objects: [tree("a"), lawn] })!;
    const [minX, minY, w, h] = s.viewBox.split(" ").map(Number);
    expect(minX).toBeLessThan(0);
    expect(minY).toBeLessThan(-10);
    expect(w).toBeGreaterThan(20);
    expect(h).toBeGreaterThan(10);
    expect(s.boundary.d).toBe("M0 0L20 0L20 -10L0 -10Z");
    expect(s.items.map((i) => i.kind)).toEqual(["lawn", "tree"]);
    expect(s.items[1].circle).toEqual({ cx: 1, cy: -2, r: 2 });
  });
  it("keeps every shape class visible when the cap bites", () => {
    const beds = Array.from({ length: 400 }, (_, i) =>
      obj(`b${i}`, "bed", { type: "rect", x: i, y: 0, w: 1 + i * 0.01, h: 1, rot: 0 }),
    );
    const path = obj("p", "path", {
      type: "line",
      points: [
        [0, 0],
        [5, 5],
      ],
    });
    const s = buildOverviewSketch({ boundary: ring, objects: [...beds, path, tree("t")] })!;
    expect(s.items).toHaveLength(300);
    expect(s.items.some((i) => i.kind === "path")).toBe(true);
    expect(s.items.some((i) => i.kind === "tree")).toBe(true);
    // The biggest beds survive, the smallest go.
    expect(s.items.filter((i) => i.kind === "bed")).toHaveLength(298);
  });
  it("draws at most a bounded number of objects", () => {
    const many = Array.from({ length: 400 }, (_, i) => tree(String(i)));
    expect(buildOverviewSketch({ boundary: ring, objects: many })!.items).toHaveLength(300);
  });
});

describe("seasonStart", () => {
  it("is today while in season, including a window that wraps the new year", () => {
    expect(seasonStart({ from: 7, to: 9 }, "2026-08-10")).toEqual({
      sortDate: "2026-08-10",
      month: 8,
    });
    expect(seasonStart({ from: 11, to: 2 }, "2027-01-15")?.sortDate).toBe("2027-01-15");
  });
  it("is the next start inside the horizon, rolling into next year", () => {
    expect(seasonStart({ from: 2, to: 3 }, "2026-12-22")).toEqual({
      sortDate: "2027-02-01",
      month: 2,
    });
  });
  it("is null beyond the horizon or for an invalid window", () => {
    expect(HARVEST_SOON_DAYS).toBe(120);
    expect(seasonStart({ from: 8, to: 9 }, "2026-12-22")).toBeNull();
    expect(seasonStart({ from: 0, to: 9 }, "2026-12-22")).toBeNull();
    expect(seasonStart({ from: 3, to: 13 }, "2026-12-22")).toBeNull();
  });
});

describe("mergeHarvests", () => {
  const item = (id: string, sortDate: string, name: string | null): HarvestItem => ({
    id,
    name,
    kind: null,
    sortDate,
    precision: "day",
    month: 1,
  });
  it("sorts soonest first, breaks ties by name and caps the list", () => {
    const merged = mergeHarvests(
      [
        item("1", "2027-01-03", "Dill"),
        item("2", "2026-12-23", "Zeta"),
        item("3", "2026-12-23", "Alpha"),
      ],
      2,
    );
    expect(merged.map((m) => m.id)).toEqual(["3", "2"]);
  });
  it("does not mutate its input", () => {
    const input = [item("1", "2027-01-03", "a"), item("2", "2026-12-23", "b")];
    mergeHarvests(input);
    expect(input[0].id).toBe("1");
  });
});
