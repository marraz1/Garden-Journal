import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { nextDueDate } from "../recurrence";
import { plantHash } from "./plan-export";
import {
  MAX_ACCEPT_PER_CALL,
  existingCareKeys,
  plantHeadings,
  careSeriesId,
  decideAcceptance,
  getCareDataset,
  importCoveredKeys,
  keyOfProposalId,
  latestOpenDue,
  mapGardenToSnapshot,
  parseCareSeriesId,
  planForSnapshot,
  scopeFromFilters,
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
    expect(keyOfProposalId("apple.prune@p1@2027-03-01")).toBe("apple.prune@p1@2027");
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
    status: "open" as "open" | "done" | "skipped",
    plantId,
    ruleId,
  });
  it("keys every task by the year of its due date, whatever the year", () => {
    const keys = existingCareKeys([
      t("2027-03-01", "r.a"),
      t("2028-02-01", "r.b"),
      t("2026-05-01", "r.c"),
      t("2029-01-01", "r.d"),
    ]);
    expect([...keys].sort()).toEqual(["r.a@p1@2027", "r.b@p1@2028", "r.c@p1@2026", "r.d@p1@2029"]);
  });
  it("a task of this year does not hide next year's proposal, and the reverse", () => {
    const snap = mapGardenToSnapshot(
      {
        beds: [],
        plants: [plantRow({ catalogNameLt: "Pomidorai" })],
        tasks: [],
      },
      ruleSet,
    ).snapshot;
    const period = { to: "2028-03-26" };
    const both = planForSnapshot(snap, "2027-03-26", new Set(), period);
    const first2028 = both.proposed.find(
      (p) =>
        p.dueDate.startsWith("2028") &&
        both.proposed.some((q) => q.ruleId === p.ruleId && q.dueDate.startsWith("2027")),
    )!;
    const first2027 = both.proposed.find(
      (p) => p.ruleId === first2028?.ruleId && p.dueDate.startsWith("2027"),
    )!;
    expect(first2027).toBeDefined();
    expect(first2028).toBeDefined();

    const key = (p: typeof first2027) => p.ruleId + "@" + p.plantId;
    const onlyThisYear = planForSnapshot(
      { ...snap, tasks: [t(first2027.dueDate, first2027.ruleId, first2027.plantId)] },
      "2027-03-26",
      new Set(),
      period,
    );
    expect(
      onlyThisYear.proposed.some((p) => key(p) === key(first2027) && p.dueDate.startsWith("2027")),
    ).toBe(false);
    expect(
      onlyThisYear.proposed.some((p) => key(p) === key(first2027) && p.dueDate.startsWith("2028")),
    ).toBe(true);

    const onlyNextYear = planForSnapshot(
      { ...snap, tasks: [t(first2028.dueDate, first2028.ruleId, first2028.plantId)] },
      "2027-03-26",
      new Set(),
      period,
    );
    expect(
      onlyNextYear.proposed.some((p) => key(p) === key(first2028) && p.dueDate.startsWith("2028")),
    ).toBe(false);
    // An OPEN task already due later (rescheduled forward) still hides the earlier proposal.
    expect(
      onlyNextYear.proposed.some((p) => key(p) === key(first2028) && p.dueDate.startsWith("2027")),
    ).toBe(false);
  });
  it("an alsoCovered (imported) key is year-aware too", () => {
    const snap = mapGardenToSnapshot(
      { beds: [], plants: [plantRow({ catalogNameLt: "Pomidorai" })], tasks: [] },
      ruleSet,
    ).snapshot;
    const period = { to: "2028-03-26" };
    const plan = planForSnapshot(snap, "2027-03-26", new Set(), period);
    const p28 = plan.proposed.find(
      (p) =>
        p.dueDate.startsWith("2028") &&
        plan.proposed.some((q) => q.ruleId === p.ruleId && q.dueDate.startsWith("2027")),
    )!;
    const p27 = plan.proposed.find((p) => p.ruleId === p28.ruleId && p.dueDate.startsWith("2027"))!;
    const covered = new Set([`${p27.ruleId}@${p27.plantId}@2027`]);
    const out = planForSnapshot(snap, "2027-03-26", covered, period);
    const same = out.proposed.filter((p) => p.ruleId === p27.ruleId);
    expect(same.some((p) => p.dueDate.startsWith("2027"))).toBe(false);
    expect(same.some((p) => p.dueDate.startsWith("2028"))).toBe(true);
  });
  describe("rescheduled forward (open task) vs done task", () => {
    const snap = mapGardenToSnapshot(
      { beds: [], plants: [plantRow({ catalogNameLt: "Pomidorai" })], tasks: [] },
      ruleSet,
    ).snapshot;
    const TODAY = "2026-03-26";
    const period = { to: "2027-03-26" };
    const RULE = "tomato.sow.indoors";
    const base = planForSnapshot(snap, TODAY, new Set(), period);
    const p26 = base.proposed.find((p) => p.ruleId === RULE && p.dueDate.startsWith("2026"))!;
    const p27 = base.proposed.find((p) => p.ruleId === RULE && p.dueDate.startsWith("2027"))!;
    const years = (tasks: ReturnType<typeof t>[]) =>
      planForSnapshot({ ...snap, tasks }, TODAY, new Set(), period)
        .proposed.filter((p) => p.ruleId === RULE)
        .map((p) => p.dueDate.slice(0, 4));

    it("has a proposal for both years to begin with", () => {
      expect(p26).toBeDefined();
      expect(p27).toBeDefined();
      expect(years([])).toEqual(["2026", "2027"]);
    });
    it("an open task moved from March 2026 to 5 January 2027 hides 2026 (rescheduled forward)", () => {
      expect(years([t("2027-01-05", RULE)]).includes("2026")).toBe(false);
      // It is also the series' task of 2027 (same-year rule), so 2027 is covered too.
      expect(years([t("2027-01-05", RULE)])).toEqual([]);
      // A task of 2027 dated after the 2027 proposal's own date covers 2027 alike; one of
      // another year that is NOT later does not.
      expect(years([t("2025-11-01", RULE)])).toEqual(["2026", "2027"]);
    });
    it("a done 2026 task hides 2026 only: the rule is proposed again for 2027", () => {
      expect(years([{ ...t("2026-03-30", RULE), status: "done" as const }])).toEqual(["2027"]);
    });
    it("an open task planned for the same year hides that year only", () => {
      expect(years([t("2026-03-30", RULE)])).toEqual(["2027"]);
    });
    it("a done task moved into next year does not hide this year", () => {
      expect(years([{ ...t("2027-01-05", RULE), status: "done" as const }])).toEqual(["2026"]);
    });
    it("an open task in a later year hides every earlier proposal", () => {
      expect(years([t("2029-04-01", RULE)])).toEqual([]);
    });
    it("accept agrees with suggest: the hidden proposal counts as already added", () => {
      const tasks = [t("2027-01-05", RULE)];
      const plan = planForSnapshot(snap, TODAY, new Set(), period);
      const decision = decideAcceptance({
        plan: base,
        planVersion: base.planVersion,
        proposalIds: [p26.proposalId, p27.proposalId],
        existingKeys: existingCareKeys(tasks),
        openLatest: latestOpenDue(tasks),
      });
      const onlyOld = decideAcceptance({
        plan: base,
        planVersion: base.planVersion,
        proposalIds: [p26.proposalId, p27.proposalId],
        existingKeys: existingCareKeys([t("2026-03-30", RULE)]),
        openLatest: latestOpenDue([t("2026-03-30", RULE)]),
      });
      expect(plan).toBeDefined();
      expect(decision).toMatchObject({ kind: "nothing", alreadyAdded: 2 });
      expect(onlyOld).toMatchObject({ kind: "create", alreadyAdded: 1 });
      if (onlyOld.kind === "create") {
        expect(onlyOld.tasks.map((x) => x.proposalId)).toEqual([p27.proposalId]);
      }
    });
  });
});

describe("importCoveredKeys", () => {
  it("covers the year of the imported task's due date, not the other years", async () => {
    const rows = [plantRow({ id: "p1", catalogNameLt: "Pomidorai" })];
    const snap = mapGardenToSnapshot({ beds: [], plants: rows, tasks: [] }, ruleSet).snapshot;
    const hash = await plantHash("Pomidorai", null);
    const covered = await importCoveredKeys(
      [{ seriesId: `import:tomato.sow@${hash}`, dueDate: "2028-04-01" }],
      rows,
      snap.plants,
      ruleSet,
    );
    expect([...covered]).toEqual(["tomato.sow@p1@2028"]);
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

describe("scopeFromFilters and planForSnapshot with filters (AI-19)", () => {
  const snap = () =>
    mapGardenToSnapshot(
      {
        beds: [{ id: "b1", name: "A" }],
        plants: [plantRow(), plantRow({ id: "p2" })],
        tasks: [],
      },
      ruleSet,
    ).snapshot;

  it("no filters means no scope; arrays are de-duplicated and sorted", () => {
    expect(scopeFromFilters(undefined, "2027-01-15")).toBeUndefined();
    expect(scopeFromFilters({}, "2027-01-15")).toBeUndefined();
    expect(
      scopeFromFilters(
        { plantIds: ["b", "a", "b"], taskTypes: ["watering", "pruning"] },
        "2027-01-15",
      ),
    ).toEqual({ plantIds: ["a", "b"], taskTypes: ["pruning", "watering"] });
  });

  it("closes an open-ended `from` at the end of its year (or of this year if from is past)", () => {
    expect(scopeFromFilters({ from: "2028-03-01" }, "2027-01-15")).toEqual({
      from: "2028-03-01",
      to: "2028-12-31",
    });
    expect(scopeFromFilters({ from: "2026-03-01" }, "2027-01-15")).toEqual({
      from: "2026-03-01",
      to: "2027-12-31",
    });
    expect(scopeFromFilters({ from: "2027-03-01", to: "2027-04-01" }, "2027-01-15")).toEqual({
      from: "2027-03-01",
      to: "2027-04-01",
    });
  });

  it("plans only the requested plant and period, and is stable for the same request", () => {
    const s = snap();
    const scope = scopeFromFilters(
      { plantIds: ["p2"], from: "2027-03-01", to: "2027-05-31" },
      "2027-01-15",
    );
    const a = planForSnapshot(s, "2027-01-15", new Set(), scope);
    const b = planForSnapshot(s, "2027-01-15", new Set(), scope);
    expect(a.proposed.length).toBeGreaterThan(0);
    expect(a.proposed.every((p) => p.plantId === "p2")).toBe(true);
    expect(a.proposed.every((p) => p.dueDate >= "2027-03-01" && p.dueDate <= "2027-05-31")).toBe(
      true,
    );
    expect(a.planVersion).toBe(b.planVersion);
    expect(planForSnapshot(s, "2027-01-15").planVersion).not.toBe(a.planVersion);
  });
});
