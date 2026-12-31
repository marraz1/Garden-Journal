import { describe, expect, it } from "vitest";
import { pickCatalogMatch, type CatalogCandidate } from "./plant-match";

const row = (id: string, nameLt: string, nameEn: string, latinName: string | null = null) =>
  ({ id, nameLt, nameEn, latinName }) satisfies CatalogCandidate;

const APPLE = row("c1", "Obuolys", "Apple", "Malus domestica");
const TOMATO = row("c2", "Pomidoras", "Tomato", "Solanum lycopersicum");

describe("pickCatalogMatch (AI-17)", () => {
  it("links a whole-name match in Lithuanian, English or Latin, ignoring case and accents", () => {
    expect(pickCatalogMatch("obuolys", [APPLE])?.id).toBe("c1");
    expect(pickCatalogMatch(" APPLE ", [APPLE])?.id).toBe("c1");
    expect(pickCatalogMatch("malus domestica", [APPLE])?.id).toBe("c1");
    expect(pickCatalogMatch("Baklažanas", [row("c3", "Baklažanas", "Eggplant")])?.id).toBe("c3");
    expect(pickCatalogMatch("baklazanas", [row("c3", "Baklažanas", "Eggplant")])?.id).toBe("c3");
  });

  it("a partial name is not a match: the plant keeps the user's own words", () => {
    expect(pickCatalogMatch("obuolys antaninis", [APPLE])).toBeNull();
    expect(pickCatalogMatch("obuo", [APPLE])).toBeNull();
    expect(pickCatalogMatch("Mano rožė", [APPLE, TOMATO])).toBeNull();
    expect(pickCatalogMatch("", [APPLE])).toBeNull();
    expect(pickCatalogMatch("   ", [APPLE])).toBeNull();
  });

  it("prefers a unique Lithuanian-name match when two entries share another name, else links nothing", () => {
    const a = row("a", "Svogūnas", "Onion");
    const b = row("b", "Laiškinis svogūnas", "Onion");
    expect(pickCatalogMatch("Onion", [a, b])).toBeNull();
    expect(pickCatalogMatch("Svogūnas", [a, b])?.id).toBe("a");
  });

  it("the same row twice is one entry", () => {
    expect(pickCatalogMatch("Apple", [APPLE, APPLE])?.id).toBe("c1");
  });
});
