import { describe, expect, it } from "vitest";
import { carePlanFiltersSchema } from "@/lib/validation";

describe("carePlanFiltersSchema (AI-19)", () => {
  it("accepts no filters, a period, plants and task types", () => {
    expect(carePlanFiltersSchema.safeParse({}).success).toBe(true);
    expect(
      carePlanFiltersSchema.safeParse({
        from: "2027-03-01",
        to: "2027-03-01",
        plantIds: ["a-1", "b_2"],
        taskTypes: ["watering"],
      }).success,
    ).toBe(true);
  });

  it("refuses bad dates, reversed periods, empty or unknown lists and unknown keys", () => {
    for (const bad of [
      { from: "2027-02-30" },
      { to: "tomorrow" },
      { from: "2027-06-01", to: "2027-05-01" },
      { plantIds: [] },
      { plantIds: ["a b"] },
      { plantIds: Array.from({ length: 501 }, (_, i) => `p${i}`) },
      { taskTypes: [] },
      { taskTypes: ["nope"] },
      { extra: true },
    ])
      expect(carePlanFiltersSchema.safeParse(bad).success).toBe(false);
  });
});
