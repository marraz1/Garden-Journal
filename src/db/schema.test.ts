import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { gardenObjects, gardens, objectKind } from "./schema";

describe("V2 map schema", () => {
  it("object_kind contains exactly the specified kinds", () => {
    expect([...objectKind.enumValues]).toEqual([
      "bed",
      "patch",
      "tree",
      "bush",
      "plant",
      "greenhouse",
      "lawn",
      "building",
      "hedge",
      "path",
      "water",
      "other",
    ]);
  });

  it("gardens has the map columns with the specified types and defaults", () => {
    const c = getTableColumns(gardens);
    expect(c.boundary.getSQLType()).toBe("jsonb");
    expect(c.boundary.notNull).toBe(false);
    expect(c.areaM2.getSQLType()).toBe("numeric");
    expect(c.address.getSQLType()).toBe("text");
    expect(c.originLat.getSQLType()).toBe("double precision");
    expect(c.originLng.getSQLType()).toBe("double precision");
    expect(c.bearingDeg.getSQLType()).toBe("real");
    expect(c.bearingDeg.default).toBe(0);
    expect(c.mapVeil.getSQLType()).toBe("smallint");
    expect(c.mapVeil.default).toBe(55);
  });

  it("keeps the V1 columns", () => {
    const c = getTableColumns(gardens);
    expect(c.sizeM2).toBeDefined();
    expect(c.location).toBeDefined();
  });

  it("garden_object cascades from garden, nulls catalog, and indexes (garden_id, kind)", () => {
    const cfg = getTableConfig(gardenObjects);
    const action = (col: string) =>
      cfg.foreignKeys.find((fk) => fk.reference().columns[0].name === col)?.onDelete;
    expect(action("garden_id")).toBe("cascade");
    expect(action("catalog_id")).toBe("set null");
    const idx = cfg.indexes.find((i) => i.config.name === "garden_object_garden_idx");
    expect(idx?.config.columns.map((col) => (col as { name: string }).name)).toEqual([
      "garden_id",
      "kind",
    ]);
  });
});
