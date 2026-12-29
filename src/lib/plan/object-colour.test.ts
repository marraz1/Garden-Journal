import { describe, expect, it } from "vitest";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { FAMILY_COLOR_VAR } from "@/lib/plant-families";
import { buildListItems } from "./list-view";
import { objectColour } from "./object-colour";

describe("objectColour (#241 list/plan parity)", () => {
  it("a bed with a family takes the family colour", () => {
    expect(objectColour("bed", "root")).toBe(FAMILY_COLOR_VAR.root);
    expect(objectColour("bed", "root")).not.toBe(OBJECT_CATALOG.bed.colorVar);
  });

  it("a bed without a family, and every other kind, takes the kind colour", () => {
    expect(objectColour("bed", null)).toBe(OBJECT_CATALOG.bed.colorVar);
    expect(objectColour("bed", undefined)).toBe(OBJECT_CATALOG.bed.colorVar);
    expect(objectColour("tree", "root")).toBe(OBJECT_CATALOG.tree.colorVar);
  });

  it("the list row colour is the plan colour for the same object", () => {
    const point = { type: "point", x: 0, y: 0 } as const;
    const items = buildListItems(
      [
        { id: "b1", kind: "bed", name: "A", family: "brassica", geometry: point },
        { id: "b2", kind: "bed", name: "B", family: null, geometry: point },
        { id: "t1", kind: "tree", name: "C", geometry: point },
      ],
      {},
      (k) => k,
      "en",
    );
    const colour = (id: string) => items.find((i) => i.id === id)!.colour;
    expect(colour("b1")).toBe(objectColour("bed", "brassica"));
    expect(colour("b2")).toBe(objectColour("bed", null));
    expect(colour("t1")).toBe(objectColour("tree", null));
  });
});
