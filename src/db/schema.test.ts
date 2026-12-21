import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { beds, gardenObjects, gardens, objectKind, plants, progressLogs, tasks } from "./schema";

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

  describe("object links (V2-02)", () => {
    const fks = (table: Parameters<typeof getTableConfig>[0]) =>
      getTableConfig(table).foreignKeys.map((fk) => {
        const ref = fk.reference();
        return {
          columns: ref.columns.map((c) => c.name),
          foreign: ref.foreignColumns.map((c) => c.name),
          foreignTable: getTableConfig(ref.foreignTable).name,
          onDelete: fk.onDelete,
        };
      });
    const names = (table: Parameters<typeof getTableConfig>[0]) => ({
      indexes: getTableConfig(table).indexes.map((i) => i.config.name),
      checks: getTableConfig(table).checks.map((c) => c.name),
    });

    it("bed.object_id is unique and keeps the V1 grid columns", () => {
      const c = getTableColumns(beds);
      expect(c.objectId.notNull).toBe(false);
      expect(c.gridX).toBeDefined();
      expect(c.gridW).toBeDefined();
      const idx = getTableConfig(beds).indexes.find((i) => i.config.name === "bed_object_idx");
      expect(idx?.config.unique).toBe(true);
    });

    it("bed links only to a garden_object of kind bed (composite FK + check)", () => {
      expect(fks(beds)).toContainEqual({
        columns: ["object_id", "object_kind"],
        foreign: ["id", "kind"],
        foreignTable: "garden_object",
        onDelete: "set null",
      });
      expect(names(beds).checks).toContain("bed_object_kind_chk");
      const unique = getTableConfig(gardenObjects).indexes.find(
        (i) => i.config.name === "garden_object_id_kind_idx",
      );
      expect(unique?.config.unique).toBe(true);
    });

    it("plant.bed_id is nullable, object_id exists, and one of them is required", () => {
      const c = getTableColumns(plants);
      expect(c.bedId.notNull).toBe(false);
      expect(c.objectId.notNull).toBe(false);
      expect(names(plants).checks).toContain("plant_location_chk");
      expect(fks(plants)).toContainEqual({
        columns: ["object_id"],
        foreign: ["id"],
        foreignTable: "garden_object",
        onDelete: "cascade",
      });
    });

    it.each([
      ["task", tasks],
      ["progress_log", progressLogs],
    ] as const)("%s.object_id is nullable and ON DELETE SET NULL", (_name, table) => {
      expect(getTableColumns(table).objectId.notNull).toBe(false);
      expect(fks(table)).toContainEqual({
        columns: ["object_id"],
        foreign: ["id"],
        foreignTable: "garden_object",
        onDelete: "set null",
      });
    });

    it("keeps task.bed_id / task.plant_id", () => {
      expect(getTableColumns(tasks).bedId).toBeDefined();
      expect(getTableColumns(tasks).plantId).toBeDefined();
    });

    it("indexes the new FK columns", () => {
      expect(names(tasks).indexes).toContain("task_object_idx");
      expect(names(progressLogs).indexes).toContain("progress_log_object_idx");
      expect(names(plants).indexes).toContain("plant_object_idx");
    });
  });
});
