import { describe, expect, it } from "vitest";
import { resolveTaskTag, type TaskTagSources } from "./task-tag";

const none: TaskTagSources = {
  objectKind: null,
  objectName: null,
  objectCatalogName: null,
  bedName: null,
  plantName: null,
};

describe("resolveTaskTag", () => {
  it("is null for a task attached to nothing", () => {
    expect(resolveTaskTag(none)).toBeNull();
  });

  it("uses the linked object's kind and name", () => {
    expect(resolveTaskTag({ ...none, objectKind: "tree", objectName: "Obelis" })).toEqual({
      kind: "tree",
      name: "Obelis",
    });
  });

  it("falls back to the species name, then to no name", () => {
    expect(resolveTaskTag({ ...none, objectKind: "tree", objectCatalogName: "Apple" })?.name).toBe(
      "Apple",
    );
    expect(resolveTaskTag({ ...none, objectKind: "bush" })?.name).toBeNull();
  });

  it("prefers the object over legacy bed and plant links", () => {
    const tag = resolveTaskTag({
      ...none,
      objectKind: "tree",
      objectName: "Obelis",
      bedName: "Old bed",
      plantName: "Carrot",
    });
    expect(tag).toEqual({ kind: "tree", name: "Obelis" });
  });

  it("keeps showing a legacy bed or plant link", () => {
    expect(resolveTaskTag({ ...none, bedName: "Bed 1" })).toEqual({ kind: "bed", name: "Bed 1" });
    expect(resolveTaskTag({ ...none, plantName: "Carrot" })).toEqual({
      kind: "plant",
      name: "Carrot",
    });
    expect(resolveTaskTag({ ...none, bedName: "Bed 1", plantName: "Carrot" })?.kind).toBe("bed");
  });
});
