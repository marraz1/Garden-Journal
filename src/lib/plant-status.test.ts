import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
import { PLANT_STATUS_KEYS } from "./plant-status";

describe("PLANT_STATUS_KEYS", () => {
  it("maps every status to a translated label in both catalogs", () => {
    for (const [status, key] of Object.entries(PLANT_STATUS_KEYS)) {
      for (const catalog of [en, lt]) {
        const label = (catalog.plants as Record<string, string>)[key];
        expect(label, `${status}/${key}`).toBeTruthy();
        expect(label).not.toBe(status);
      }
    }
  });
});
