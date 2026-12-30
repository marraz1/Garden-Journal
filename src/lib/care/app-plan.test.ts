import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { nextDueDate } from "../recurrence";
import {
  MAX_ACCEPT_PER_CALL,
  existingCareKeys,
  plantHeadings,
  careSeriesId,
  decideAcceptance,
  getCareDataset,
  keyOfProposalId,
  mapGardenToSnapshot,
  parseCareSeriesId,
  planForSnapshot,
  taskRowFor,
} from "./app-plan";

const { ruleSet } = getCareDataset();
const plantRow = (
  over: Partial<Parameters<typeof mapGardenToSnapshot>[0]["plants"][number]> = {},
) => ({
  id: "p1",
  bedId: "b1",
  objectId: null,
  catalogNameLt: "Obelis",
  catalogNameEn: "Apple tree" as string | null,
  freeformName: null,
  variety: null,
  plantedDate: null,
  ...over,
});

describe("mapGardenToSnapshot", () => {
  it("maps catalog and free-form names to rule species and skips the rest", () => {
    const { snapshot, plantObjects } = mapGardenToSnapshot(
      {
        beds: [{ id: "b1", name: "A" }],
        plants: [
          plantRow({ id: "p2", catalogNameLt: "Pomidorai", variety: " Cherry ", objectId: "o1" }),
          plantRow({ id: "p1" }),
          plantRow({
            id: "p3",
            catalogNameLt: null,
            freeformName: "obelis",
            plantedDate: "2020-05-01",
          }),
          plantRow({ id: "p4", catalogNameLt: "Mėtos" }),
        ],
        tasks: [],
      },
      ruleSet,
    );
    expect(snapshot.plants.map((p) => [p.id, p.species])).toEqual([
      ["p1", "apple"],
      ["p2", "tomato"],
      ["p3", "apple"],
    ]);
    expect(snapshot.plants[1]).toMatchObject({ variety: "Cherry", plantedYear: null });
    expect(snapshot.plants[2].plantedYear).toBe(2020);
    expect(plantObjects.get("p2")).toBe("o1");
  });

  it("feeds only care-made tasks back, with the rule id from the series id", () => {
    const base = { title: "t", type: "other", status: "open", plantId: "p1" } as const;
    const { snapshot } = mapGardenToSnapshot(
      {
        beds: [],
        plants: [],
        tasks: [
          { ...base, id: "t1", dueDate: "2027-03-01", seriesId: "care:apple.prune@p1" },
          { ...base, id: "t2", dueDate: "2027-03-01", seriesId: "manual" },
          { ...base, id: "t3", dueDate: "2027-03-01", seriesId: null },
        ],
      },
      ruleSet,
    );
    expect(snapshot.tasks.map((t) => [t.id, t.ruleId])).toEqual([["t1", "apple.prune"]]);
  });
});

describe("keys", () => {
  it("round-trips the series id and derives the key from a proposal id", () => {
    expect(parseCareSeriesId(careSeriesId("apple.prune", "p1"))).toEqual({
      ruleId: "apple.prune",
      plantId: "p1",
    });
    expect(parseCareSeriesId("x")).toBeNull();
    expect(parseCareSeriesId("care:a@b@c")).toBeNull();
    expect(keyOfProposalId("apple.prune@p1@2027-03-01")).toBe("apple.prune@p1");
    expect(keyOfProposalId("apple.prune@p1")).toBeNull();
  });
});

describe("planForSnapshot and acceptance", () => {
  const garden = mapGardenToSnapshot(
    {
      beds: [{ id: "b1", name: "A" }],
      plants: [plantRow({ catalogNameLt: "Pomidorai" })],
      tasks: [],
    },
    ruleSet,
  ).snapshot;

  it("is empty in the dormant season and non-empty before spring", () => {
    expect(planForSnapshot(garden, "2026-12-30").proposed).toEqual([]);
    expect(planForSnapshot(garden, "2027-01-15").proposed.length).toBeGreaterThan(0);
  });

  it("drops what already exists, so a second accept is a no-op", () => {
    const plan = planForSnapshot(garden, "2027-01-15");
    const ids = plan.proposed.map((p) => p.proposalId);
    const first = decideAcceptance({
      plan,
      planVersion: plan.planVersion,
      proposalIds: ids,
      existingKeys: new Set(),
    });
    expect(first).toMatchObject({ kind: "create", alreadyAdded: 0 });
    const keys = new Set(ids.map((i) => keyOfProposalId(i)!));
    const again = decideAcceptance({
      plan,
      planVersion: "stale-ok",
      proposalIds: ids,
      existingKeys: keys,
    });
    expect(again).toEqual({ kind: "nothing", alreadyAdded: new Set(ids).size });
  });

  it("dedupes repeated ids in one selection", () => {
    const plan = planForSnapshot(garden, "2027-01-15");
    const id = plan.proposed[0].proposalId;
    const d = decideAcceptance({
      plan,
      planVersion: plan.planVersion,
      proposalIds: [id, id],
      existingKeys: new Set(),
    });
    expect(d).toMatchObject({ kind: "create" });
    expect(d.kind === "create" && d.tasks).toHaveLength(1);
  });

  it("applies the cap, then validity, then staleness", () => {
    const plan = planForSnapshot(garden, "2027-01-15");
    const run = (proposalIds: string[], planVersion = plan.planVersion) =>
      decideAcceptance({ plan, planVersion, proposalIds, existingKeys: new Set() });
    const many = Array.from({ length: MAX_ACCEPT_PER_CALL + 1 }, (_, i) => `r${i}@p@2027-01-01`);
    expect(run(many)).toEqual({ kind: "error", error: "selectionTooLarge" });
    expect(run([])).toEqual({ kind: "error", error: "selectionEmpty" });
    expect(run(["bad"])).toEqual({ kind: "error", error: "selectionInvalid" });
    expect(run([plan.proposed[0].proposalId], "old")).toEqual({
      kind: "error",
      error: "planStale",
    });
    expect(run(["x.y@p1@2027-01-01"])).toEqual({ kind: "error", error: "planStale" });
    const exactlyCap = plan.proposed.slice(0, MAX_ACCEPT_PER_CALL).map((p) => p.proposalId);
    expect(run(exactlyCap).kind).toBe("create");
  });

  it("builds rows like createTask so completeTask can materialise the next occurrence", () => {
    const plan = planForSnapshot(garden, "2027-01-15");
    const rec = plan.proposed.find((p) => p.recurrence);
    expect(rec).toBeDefined();
    const row = taskRowFor(rec!, { gardenId: "g1", userId: "u1", locale: "lt", objectId: "o1" });
    expect(row).toMatchObject({
      gardenId: "g1",
      objectId: "o1",
      plantId: rec!.plantId,
      title: rec!.title.lt,
      seriesId: careSeriesId(rec!.ruleId, rec!.plantId),
    });
    // The same function completeTask uses must accept the stored rule.
    expect(nextDueDate(row.recurrence, row.dueDate, row.recurrenceEndsAt)).toBeTypeOf("string");
  });

  it("keeps the spraying notice inside the notes", () => {
    const plan = planForSnapshot(
      mapGardenToSnapshot(
        {
          beds: [],
          plants: [plantRow({ catalogNameLt: "Obelis", plantedDate: "2010-01-01" })],
          tasks: [],
        },
        ruleSet,
      ).snapshot,
      "2027-01-15",
    );
    for (const p of plan.proposed.filter((x) => x.type === "spraying")) {
      expect(p.safety).toBe("label-notice");
      expect(
        taskRowFor(p, { gardenId: "g", userId: "u", locale: "en", objectId: null }).notes,
      ).toContain("label");
    }
  });
});

describe("plantHeadings", () => {
  const rows = [
    plantRow({ id: "a", variety: "Antonovka" }),
    plantRow({ id: "b", catalogNameLt: "Pomidorai", catalogNameEn: "Tomato" }),
    plantRow({ id: "c", catalogNameLt: null, catalogNameEn: null, freeformName: "red currant" }),
    plantRow({ id: "d", catalogNameLt: "Pomidorai", catalogNameEn: "Tomato" }),
    plantRow({ id: "e", catalogNameLt: "Pomidorai", catalogNameEn: "Tomato", variety: "Sungold" }),
  ];
  it("uses the plant's own name in the UI language, plus the variety", () => {
    const lt = plantHeadings(rows, "lt");
    const en = plantHeadings(rows, "en");
    expect(lt.get("a")).toBe("Obelis · Antonovka");
    expect(en.get("a")).toBe("Apple tree · Antonovka");
    expect(lt.get("e")).toBe("Pomidorai · Sungold");
    expect(en.get("e")).toBe("Tomato · Sungold");
    expect(en.get("c")).toBe("Red currant");
  });
  it("numbers plants that would read the same, in id order", () => {
    const en = plantHeadings(rows, "en");
    expect(en.get("b")).toBe("Tomato (1)");
    expect(en.get("d")).toBe("Tomato (2)");
  });
  it("never shows the engine's raw species slug", () => {
    for (const h of plantHeadings(rows, "lt").values()) expect(h).not.toMatch(/^[a-z-]+$/);
  });
});

describe("existingCareKeys", () => {
  const t = (dueDate: string, ruleId = "r.a", plantId = "p1") => ({
    id: dueDate,
    title: "",
    type: "other" as const,
    dueDate,
    status: "open" as const,
    plantId,
    ruleId,
  });
  it("counts the planning year and the next one, not older years", () => {
    const keys = existingCareKeys(
      [
        t("2027-03-01", "r.a"),
        t("2028-02-01", "r.b"),
        t("2026-05-01", "r.c"),
        t("2029-01-01", "r.d"),
      ],
      "2027-01-15",
    );
    expect([...keys].sort()).toEqual(["r.a@p1", "r.b@p1"]);
  });
  it("hides a proposal whose task was moved into next year", () => {
    const snap = mapGardenToSnapshot(
      {
        beds: [],
        plants: [plantRow({ catalogNameLt: "Pomidorai" })],
        tasks: [],
      },
      ruleSet,
    ).snapshot;
    const plan = planForSnapshot(snap, "2027-01-15");
    const first = plan.proposed[0];
    const moved = {
      ...snap,
      tasks: [t("2028-01-10", first.ruleId, first.plantId)],
    };
    const after = planForSnapshot(moved, "2027-01-15");
    expect(after.proposed.some((p) => p.ruleId === first.ruleId)).toBe(false);
  });
});

describe("message catalogs", () => {
  it.each(["planStale", "selectionEmpty", "selectionTooLarge", "selectionInvalid"])(
    "has errors.%s in both languages",
    (key) => {
      expect((en.errors as Record<string, string>)[key]).toBeTruthy();
      expect((lt.errors as Record<string, string>)[key]).toBeTruthy();
    },
  );
  it("has identical carePlan keys", () => {
    expect(Object.keys(lt.carePlan).sort()).toEqual(Object.keys(en.carePlan).sort());
  });
});
