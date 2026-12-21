import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog-data";

const woody = CATALOG.filter((p) => p.category === "fruit_tree" || p.category === "shrub");
const validMonth = (m: number | null | undefined) =>
  m != null && Number.isInteger(m) && m >= 1 && m <= 12;

describe("plant catalog seed data", () => {
  it("has unique Lithuanian and English names (seed upserts on name_lt)", () => {
    const lt = CATALOG.map((p) => p.nameLt.toLowerCase());
    const en = CATALOG.map((p) => p.nameEn.toLowerCase());
    expect(new Set(lt).size).toBe(lt.length);
    expect(new Set(en).size).toBe(en.length);
  });

  it("gives every entry a valid category", () => {
    const allowed = ["vegetable", "herb", "berry", "fruit_tree", "shrub", "ornamental"];
    for (const p of CATALOG) expect(allowed).toContain(p.category);
  });

  it("keeps herb and berry categories aligned with family", () => {
    // Chives (allium family) are the one intentional herb outside family = herb.
    for (const p of CATALOG.filter(
      (p) => p.category === "herb" && p.nameLt !== "Laiškiniai svogūnai",
    )) {
      expect(p.family).toBe("herb");
    }
    for (const p of CATALOG.filter((p) => p.family === "herb")) expect(p.category).toBe("herb");
    for (const p of CATALOG.filter((p) => p.family === "berry" && p.category !== "shrub")) {
      expect(p.category).toBe("berry");
    }
  });

  it("includes the required fruit trees and shrubs by Lithuanian name", () => {
    const names = CATALOG.map((p) => p.nameLt);
    for (const n of [
      "Obelis",
      "Kriaušė",
      "Slyva",
      "Vyšnia",
      "Trešnė",
      "Valgomasis sausmedis",
      "Šaltalankis",
      "Aronija",
      "Lazdynas",
    ]) {
      expect(names).toContain(n);
    }
  });

  it("gives every tree and shrub harvest and pruning months", () => {
    expect(woody.length).toBeGreaterThanOrEqual(9);
    for (const p of woody) {
      for (const m of [p.harvestFromMonth, p.harvestToMonth, p.pruneFromMonth, p.pruneToMonth]) {
        expect(validMonth(m), p.nameLt).toBe(true);
      }
    }
  });

  it("pins category by name for the ambiguous rows", () => {
    const cat = (n: string) => CATALOG.find((p) => p.nameLt === n)?.category;
    expect(cat("Laiškiniai svogūnai")).toBe("herb");
    for (const n of ["Rabarbarai", "Krienai", "Cukriniai kukurūzai"]) {
      expect(cat(n), n).toBe("vegetable");
    }
    for (const n of ["Valgomasis sausmedis", "Šaltalankis", "Aronija", "Lazdynas"]) {
      expect(cat(n), n).toBe("shrub");
    }
    for (const n of ["Obelis", "Kriaušė", "Slyva", "Vyšnia", "Trešnė"]) {
      expect(cat(n), n).toBe("fruit_tree");
    }
  });
});
