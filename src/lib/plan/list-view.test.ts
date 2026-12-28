import { describe, expect, it } from "vitest";
import type { ObjectKind } from "@/db/schema";
import {
  buildListItems,
  filterItems,
  formatArea,
  geometryAreaM2,
  groupItems,
  normalizeSearch,
  summarizeAreas,
  type ListSourceObject,
} from "./list-view";

const label = (k: ObjectKind) => ({ tree: "Medis", bed: "Lysvė", lawn: "Veja" })[k as string] ?? k;
const obj = (
  o: Partial<ListSourceObject> & Pick<ListSourceObject, "id" | "kind">,
): ListSourceObject => ({
  name: null,
  geometry: { type: "point", x: 0, y: 0 },
  ...o,
});

describe("normalizeSearch", () => {
  it("folds Lithuanian diacritics and case", () => {
    expect(normalizeSearch("  ĄČĘĖĮŠŲŪŽ  ąžuolas ")).toBe("aceeisuuz azuolas");
    expect(normalizeSearch("Obelis")).toBe("obelis");
    expect(normalizeSearch("Straße Łódź Đorđe Ørsted")).toBe("strasse lodz dorde orsted");
  });
});

describe("geometryAreaM2", () => {
  it("handles each geometry type", () => {
    expect(geometryAreaM2({ type: "rect", x: 5, y: 5, w: 3, h: 2, rot: 30 })).toBeCloseTo(6);
    expect(
      geometryAreaM2({
        type: "polygon",
        points: [
          [0, 0],
          [4, 0],
          [4, 3],
          [0, 3],
        ],
      }),
    ).toBeCloseTo(12);
    expect(geometryAreaM2({ type: "point", x: 0, y: 0, r: 2 })).toBe(0);
    expect(
      geometryAreaM2({
        type: "line",
        points: [
          [0, 0],
          [5, 0],
        ],
      }),
    ).toBe(0);
    const sq = (a: number): [number, number][] => [
      [0, 0],
      [a, 0],
      [a, a],
      [0, a],
      [0, 0],
    ];
    expect(
      geometryAreaM2({ type: "multipolygon", polygons: [{ outer: sq(10), holes: [sq(2)] }] }),
    ).toBeCloseTo(96);
  });
});

describe("list items", () => {
  const objects = [
    obj({ id: "1", kind: "tree", name: "Obelis" }),
    obj({ id: "2", kind: "tree", name: "Ąžuolas" }),
    obj({
      id: "3",
      kind: "bed",
      name: null,
      geometry: { type: "rect", x: 0, y: 0, w: 3, h: 1, rot: 0 },
    }),
    obj({
      id: "4",
      kind: "lawn",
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
    }),
  ];
  const info = {
    "1": { species: ["Obelis"], varieties: ["Antaninis"], terms: ["Malus domestica"] },
  };
  const items = buildListItems(objects, info, label, "lt");

  it("excludes the lawn row and falls back to the kind label", () => {
    expect(items.map((i) => i.id)).toEqual(["2", "3", "1"]);
    expect(items.some((i) => i.kind === "lawn")).toBe(false);
    expect(items.find((i) => i.id === "3")).toMatchObject({ title: "Lysvė", unnamed: true });
  });

  it("searches name, kind label, species, variety and extra terms ignoring diacritics", () => {
    expect(filterItems(items, "azuolas").map((i) => i.id)).toEqual(["2"]);
    expect(
      filterItems(items, "MEDIS")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["1", "2"]);
    expect(filterItems(items, "antan").map((i) => i.id)).toEqual(["1"]);
    expect(filterItems(items, "malus").map((i) => i.id)).toEqual(["1"]);
    expect(filterItems(items, "medis antaninis").map((i) => i.id)).toEqual(["1"]);
    expect(filterItems(items, "zzz")).toEqual([]);
    expect(filterItems(items, "   ")).toHaveLength(items.length);
  });

  it("groups in catalog order with counts", () => {
    const groups = groupItems(items);
    expect(groups.map((g) => [g.kind, g.items.length])).toEqual([
      ["bed", 1],
      ["tree", 2],
    ]);
  });
});

describe("summarizeAreas", () => {
  const objects = [
    obj({ id: "a", kind: "bed", geometry: { type: "rect", x: 0, y: 0, w: 2, h: 5, rot: 0 } }),
    obj({ id: "b", kind: "tree" }),
    obj({
      id: "l",
      kind: "lawn",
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
    }),
  ];
  it("totals garden, objects and lawn", () => {
    expect(summarizeAreas(objects, 3420)).toEqual({
      gardenM2: 3420,
      objectsM2: 10,
      lawnM2: 100,
      objectCount: 2,
    });
  });
  it("narrows objects by active filters but not garden or lawn", () => {
    expect(summarizeAreas(objects, 3420, new Set<ObjectKind>(["tree"]))).toEqual({
      gardenM2: 3420,
      objectsM2: 0,
      lawnM2: 100,
      objectCount: 1,
    });
  });
  it("tolerates an unknown garden area", () => {
    expect(summarizeAreas([], null).gardenM2).toBeNull();
    expect(summarizeAreas([], Number.NaN).gardenM2).toBeNull();
  });
});

describe("formatArea", () => {
  it("formats m² and ares per locale", () => {
    expect(formatArea(3420, "en")).toEqual({ m2: "3,420", ares: "34.2" });
    expect(formatArea(3420, "lt").ares).toBe("34,2");
  });
});

describe("performance", () => {
  it("handles 500 objects", () => {
    const many = Array.from({ length: 500 }, (_, i) =>
      obj({ id: String(i), kind: "tree", name: `Medis ${i}` }),
    );
    const items = buildListItems(many, {}, label, "lt");
    const t = performance.now();
    for (let i = 0; i < 20; i++) filterItems(items, "medis 4");
    expect(performance.now() - t).toBeLessThan(500);
  });
});
