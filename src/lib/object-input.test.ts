import { describe, expect, it } from "vitest";
import { OBJECT_KINDS, validateObjectInput } from "@/lib/garden-objects";
import {
  MAX_BATCH_OBJECTS,
  kindAllowsCatalog,
  kindChangeAllowed,
  newObjectSchema,
  newObjectsSchema,
  objectPatchSchema,
} from "@/lib/object-input";

const tree = { kind: "tree", geometry: { type: "point", x: 1, y: 2 } };

describe("newObjectSchema", () => {
  it("accepts a minimal item and normalises a blank name to null", () => {
    expect(newObjectSchema.safeParse(tree).success).toBe(true);
    const r = newObjectSchema.parse({ ...tree, name: "   " });
    expect(r.name).toBeNull();
  });

  it("rejects unknown kinds and stray keys", () => {
    expect(newObjectSchema.safeParse({ ...tree, kind: "spaceship" }).success).toBe(false);
    expect(newObjectSchema.safeParse({ ...tree, gardenId: "other" }).success).toBe(false);
    expect(newObjectSchema.safeParse({ ...tree, name: "x".repeat(121) }).success).toBe(false);
  });
});

describe("newObjectsSchema", () => {
  it("rejects an empty batch and one over the cap", () => {
    expect(newObjectsSchema.safeParse([]).success).toBe(false);
    expect(newObjectsSchema.safeParse(Array(MAX_BATCH_OBJECTS).fill(tree)).success).toBe(true);
    expect(newObjectsSchema.safeParse(Array(MAX_BATCH_OBJECTS + 1).fill(tree)).success).toBe(false);
  });
  it("accepts 14 mixed point objects (the quick-mark case)", () => {
    const items = Array.from({ length: 14 }, (_, i) => ({
      ...tree,
      kind: i % 2 ? "bush" : "tree",
    }));
    expect(newObjectsSchema.safeParse(items).success).toBe(true);
  });
});

describe("objectPatchSchema", () => {
  it("requires at least one field and accepts clearing name/catalog", () => {
    expect(objectPatchSchema.safeParse({}).success).toBe(false);
    expect(objectPatchSchema.safeParse({ name: null }).success).toBe(true);
    expect(objectPatchSchema.safeParse({ catalogId: null }).success).toBe(true);
    expect(objectPatchSchema.safeParse({ geometry: tree.geometry }).success).toBe(true);
  });
  it("rejects unknown keys (no gardenId / createdBy smuggling)", () => {
    expect(objectPatchSchema.safeParse({ gardenId: "x" }).success).toBe(false);
    expect(objectPatchSchema.safeParse({ createdBy: "x" }).success).toBe(false);
  });
});

describe("kindChangeAllowed", () => {
  it("allows same kind and changes between non-bed, non-lawn kinds", () => {
    expect(kindChangeAllowed("tree", "bush")).toBe(true);
    expect(kindChangeAllowed("other", "other")).toBe(true);
    expect(kindChangeAllowed("bed", "bed")).toBe(true);
  });
  it("locks bed in both directions and the lawn entirely", () => {
    for (const k of OBJECT_KINDS) {
      if (k !== "bed") {
        expect(kindChangeAllowed("bed", k)).toBe(false);
        expect(kindChangeAllowed(k, "bed")).toBe(false);
      }
      if (k !== "lawn") {
        expect(kindChangeAllowed("lawn", k)).toBe(false);
        expect(kindChangeAllowed(k, "lawn")).toBe(false);
      }
    }
  });
});

describe("kindAllowsCatalog", () => {
  it("only tree, bush and plant", () => {
    expect(OBJECT_KINDS.filter(kindAllowsCatalog).sort()).toEqual(["bush", "plant", "tree"]);
  });
});

describe("control characters", () => {
  it("rejects NUL and other control characters in names, create and patch", () => {
    for (const bad of ["a\u0000b", "\u0000", "tab\there", "line\nbreak", "a\u0085b", "\u007f"]) {
      expect(newObjectSchema.safeParse({ ...tree, name: bad }).success).toBe(false);
      expect(objectPatchSchema.safeParse({ name: bad }).success).toBe(false);
    }
  });

  it("still accepts normal Lithuanian names", () => {
    for (const ok of ["Ąžuolas prie tvoros", "Agrastų krūmas, Žalgirio g.", "Šiltnamis №2"]) {
      expect(newObjectSchema.safeParse({ ...tree, name: ok }).success).toBe(true);
      expect(objectPatchSchema.safeParse({ name: ok }).success).toBe(true);
    }
  });

  it("rejects NUL in the variety attribute, accepts a normal one", () => {
    expect(validateObjectInput("tree", tree.geometry, { variety: "Antaninis\u0000" }).success).toBe(
      false,
    );
    expect(validateObjectInput("tree", tree.geometry, { variety: "Antaninis" }).success).toBe(true);
  });
});
