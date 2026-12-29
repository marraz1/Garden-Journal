import { describe, expect, it } from "vitest";
import { bucketForDueDate } from "@/lib/dates";
import { CARE_SPECIES, gardenSnapshotSchema } from "../schema";
import { createVarietyResolver } from "../rules";
import { checkSeedVarieties, demoSeedSchema, materialiseSeed } from "./seed";
import { toSnapshot } from "./lifecycle";
import { loadVarieties, seedJson } from "./testkit";

const seed = demoSeedSchema.parse(seedJson);

describe("data/demo-garden.json", () => {
  it("validates and has the AC-required size", () => {
    expect(seed.beds.length).toBeGreaterThanOrEqual(4);
    expect(seed.beds.length).toBeLessThanOrEqual(6);
    expect(seed.plants.length).toBeGreaterThanOrEqual(10);
    expect(seed.plants.length).toBeLessThanOrEqual(14);
    expect(seed.location.name).toBe("Vilnius");
  });

  it("covers every species of the demo script, using only CARE_SPECIES ids", () => {
    const species = new Set(seed.plants.map((p) => p.species));
    const script = [
      "apple",
      "pear",
      "plum",
      "cherry",
      "red-currant",
      "black-currant",
      "gooseberry",
      "raspberry",
      "strawberry",
      "tomato",
      "cucumber",
      "potato",
    ];
    for (const s of script) expect(species.has(s), s).toBe(true);
    for (const s of species) expect(CARE_SPECIES as readonly string[]).toContain(s);
  });

  it("has at least three apple varieties, all distinct", () => {
    const apples = seed.plants.filter((p) => p.species === "apple").map((p) => p.variety);
    expect(new Set(apples).size).toBeGreaterThanOrEqual(3);
  });

  it("has done, open, overdue and upcoming tasks and a recurring series", () => {
    const statuses = new Set(seed.tasks.map((t) => t.status));
    expect(statuses).toEqual(new Set(["open", "done"]));
    expect(seed.tasks.some((t) => t.status === "open" && t.dueOffsetDays < 0)).toBe(true);
    expect(seed.tasks.some((t) => t.status === "open" && t.dueOffsetDays > 0)).toBe(true);
    expect(seed.tasks.some((t) => t.recurrence !== null)).toBe(true);
  });

  it("has English and Lithuanian text for every bed and task", () => {
    for (const b of seed.beds) expect(b.name.lt.length && b.name.en.length).toBeGreaterThan(0);
    for (const t of seed.tasks) expect(t.title.lt.length && t.title.en.length).toBeGreaterThan(0);
  });

  const varieties = loadVarieties();
  it.skipIf(!varieties)(
    "every apple and pear variety resolves in varieties.json to a distinct group",
    () => {
      const resolve = createVarietyResolver(varieties!);
      const covered = new Set(varieties!.varieties.map((v) => v.species));
      expect(covered.has("apple") && covered.has("pear")).toBe(true);
      expect(checkSeedVarieties(seed, resolve, covered)).toEqual([]);
      const groups = new Set(
        seed.plants.filter((p) => p.species === "apple").map((p) => resolve("apple", p.variety)),
      );
      expect(groups).toEqual(new Set(["summer", "autumn", "winter"]));
    },
  );

  it("rejects bad seeds: unknown bed, unknown plant, too few plants", () => {
    const clone = () =>
      structuredClone(seedJson) as {
        plants: Record<string, unknown>[];
        tasks: Record<string, unknown>[];
      };
    const a = clone();
    a.plants[0].bedId = "nope";
    expect(demoSeedSchema.safeParse(a).success).toBe(false);
    const b = clone();
    b.tasks[0].plantId = "nope";
    expect(demoSeedSchema.safeParse(b).success).toBe(false);
    const c = clone();
    c.plants = c.plants.slice(0, 5);
    expect(demoSeedSchema.safeParse(c).success).toBe(false);
    const d = clone();
    d.tasks.push({
      ...d.tasks[0],
      id: "seed-x",
      recurrence: { freq: "weekly", interval: 0 },
      seriesId: "s",
    });
    expect(demoSeedSchema.safeParse(d).success).toBe(false);
  });
});

describe("materialiseSeed", () => {
  it("is deterministic and relative to today (never stale)", () => {
    const a = materialiseSeed(seedJson, "2026-06-10", "en");
    expect(materialiseSeed(seedJson, "2026-06-10", "en")).toEqual(a);
    const later = materialiseSeed(seedJson, "2031-01-05", "en");
    for (const g of [a, later]) {
      const today = g.seededOn;
      expect(g.tasks.some((t) => bucketForDueDate(t.dueDate, today) === "overdue")).toBe(true);
      expect(g.tasks.some((t) => t.status === "open" && t.dueDate >= today)).toBe(true);
    }
  });

  it("derives plantedYear from age and localises text", () => {
    const en = materialiseSeed(seedJson, "2026-06-10", "en");
    const lt = materialiseSeed(seedJson, "2026-06-10", "lt");
    const melba = en.plants.find((p) => p.id === "plant-apple-melba")!;
    expect(melba.plantedYear).toBe(2026 - 8);
    expect(en.beds[0].name).toBe("Orchard row");
    expect(lt.beds[0].name).toBe("Sodo eilė");
    expect(lt.tasks[0].title).not.toBe(en.tasks[0].title);
  });

  it("marks done tasks completed on their due date and links plant beds", () => {
    const g = materialiseSeed(seedJson, "2026-06-10", "en");
    for (const t of g.tasks.filter((x) => x.status === "done"))
      expect(t.completedOn).toBe(t.dueDate);
    const tomato = g.tasks.find((t) => t.plantId === "plant-tomato")!;
    expect(tomato.bedId).toBe("bed-greenhouse");
  });

  it("produces a valid GardenSnapshot", () => {
    const snap = toSnapshot(materialiseSeed(seedJson, "2026-06-10", "en"));
    expect(gardenSnapshotSchema.safeParse(snap).success).toBe(true);
  });

  it("throws on programmer error (bad date), it is not a user-input path", () => {
    expect(() => materialiseSeed(seedJson, "2026-13-40", "en")).toThrow();
  });
});
