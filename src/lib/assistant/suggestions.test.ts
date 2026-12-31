import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import {
  MAX_SUGGESTIONS,
  pickSuggestionPlant,
  selectSuggestions,
  type SuggestionFacts,
} from "./suggestions";

const base: SuggestionFacts = {
  gardenName: "Orchard",
  overdueTasks: 0,
  plants: [{ name: "Obelis", nameEn: "Apple tree" }],
  plantCount: 1,
};
const ids = (
  f: SuggestionFacts | null,
  role: Parameters<typeof selectSuggestions>[1],
  l: "lt" | "en" = "lt",
) => selectSuggestions(f, role, l).map((s) => s.id);

describe("selectSuggestions", () => {
  it("shows the overdue question only when tasks are overdue", () => {
    expect(ids(base, "owner")).not.toContain("overdue");
    expect(ids({ ...base, overdueTasks: 2 }, "owner")[0]).toBe("overdue");
    expect(ids(null, "owner")).not.toContain("overdue");
  });

  it("names a plant only when the garden has one, using the language's name", () => {
    expect(selectSuggestions(base, "owner", "lt").find((s) => s.id === "plantCare")?.plant).toBe(
      "Obelis",
    );
    expect(selectSuggestions(base, "owner", "en").find((s) => s.id === "plantCare")?.plant).toBe(
      "Apple tree",
    );
    const noName = { ...base, plants: [{ name: null, nameEn: null }] };
    expect(ids(noName, "owner")).not.toContain("plantCare");
    expect(ids({ ...base, plants: [], plantCount: 0 }, "owner")).not.toContain("plantCare");
  });

  it("gives a garden without plants questions that need no plants", () => {
    const empty = { ...base, plants: [], plantCount: 0 };
    const got = ids(empty, "owner");
    expect(got).toEqual(["whatToPlant", "upcoming", "addPlant", "nextYear"]);
    expect(got).not.toContain("planSeason");
    expect(ids(empty, "viewer")).toContain("careRules");
  });

  it("never gives a viewer (or no role) a question that changes the garden", () => {
    for (const role of ["viewer", null] as const) {
      for (const f of [
        base,
        { ...base, overdueTasks: 3 },
        { ...base, plants: [], plantCount: 0 },
        null,
      ]) {
        const got = ids(f, role);
        expect(got).not.toContain("planSeason");
        expect(got).not.toContain("addPlant");
        expect(got.length).toBeGreaterThan(0);
      }
    }
    expect(ids(base, "editor")).toContain("planSeason");
  });

  it("shows at most four, in a stable order", () => {
    const rich = { ...base, overdueTasks: 5 };
    const a = ids(rich, "owner");
    expect(a).toHaveLength(MAX_SUGGESTIONS);
    expect(a).toEqual(["overdue", "plantCare", "planSeason", "upcoming"]);
    expect(ids(rich, "owner")).toEqual(a);
  });

  it("falls back to generic questions when facts are missing", () => {
    expect(ids(null, "editor")).toEqual(["whatToPlant", "upcoming", "addPlant", "nextYear"]);
  });

  it("has copy in both languages for every suggestion", () => {
    for (const msgs of [en, lt]) {
      const all = [
        "overdue",
        "plantCare",
        "planSeason",
        "whatToPlant",
        "upcoming",
        "addPlant",
        "nextYear",
        "careRules",
        "summary",
      ];
      for (const id of all)
        expect((msgs.assistant.suggest.items as Record<string, string>)[id]).toBeTruthy();
    }
  });
});

describe("pickSuggestionPlant", () => {
  it("skips blank names and falls back to the stored name in English", () => {
    expect(
      pickSuggestionPlant(
        [
          { name: " ", nameEn: null },
          { name: "Mano obelis", nameEn: null },
        ],
        "en",
      ),
    ).toBe("Mano obelis");
  });
});
