import { describe, expect, it } from "vitest";
import { buildCarePlan, type BuildCarePlanInput } from "./plan";
import { createVarietyResolver, rulesForSpeciesGroupMonth } from "./rules";
import {
  SKIP_REASONS,
  SPRAYING_LABEL_NOTICE,
  carePlanResultSchema,
  computePlanVersion,
  type CareRule,
  type CareRuleSet,
  type GardenSnapshot,
  type SnapshotPlant,
  type SnapshotTask,
} from "./schema";

const SOURCE = { title: "Test source", url: "https://example.org/a", retrieved: "2026-01-01" };

function rule(over: Partial<CareRule> & { id: string }): CareRule {
  return {
    taskType: "pruning",
    appliesTo: { varietyGroups: ["*"], regions: ["LT-central"] },
    window: { from: "03-01", to: "03-31" },
    recurrence: null,
    title: { en: "Prune", lt: "Genėti" },
    reason: { en: "Because.", lt: "Nes." },
    springShiftable: false,
    source: SOURCE,
    safety: null,
    ...over,
  };
}

function file(species: string, rules: CareRule[], groups: string[] = ["summer", "winter"]) {
  return {
    schemaVersion: 1 as const,
    species,
    names: { en: species, lt: species },
    latin: "Latinus nomen",
    catalogName: null,
    varietyGroups: groups.map((id) => ({ id, label: { en: id, lt: id } })),
    rules,
  } as CareRuleSet[number];
}

function plant(over: Partial<SnapshotPlant> & { id: string }): SnapshotPlant {
  return {
    species: "apple",
    variety: null,
    plantedYear: 2020,
    bedId: "bed1",
    quantity: 1,
    ...over,
  };
}

function garden(
  plants: SnapshotPlant[],
  tasks: SnapshotTask[] = [],
  region = "LT-central",
): GardenSnapshot {
  return { region, beds: [{ id: "bed1", name: "Bed" }], plants, tasks };
}

const APPLE_RULES = [rule({ id: "apple.prune.main" })];
const RULES: CareRuleSet = [file("apple", APPLE_RULES)];

function run(over: Partial<BuildCarePlanInput> = {}) {
  const input: BuildCarePlanInput = {
    garden: garden([plant({ id: "p1" })]),
    rules: RULES,
    today: "2026-02-10",
    ...over,
  };
  const out = buildCarePlan(input);
  expect(carePlanResultSchema.safeParse(out).success).toBe(true);
  return out;
}

const clampWarnings = (r: ReturnType<typeof run>) =>
  r.warnings.filter((w) => w.startsWith("scope-clamped"));
const dueOf = (r: ReturnType<typeof run>) => r.proposed.map((p) => p.dueDate);
const reasons = (r: ReturnType<typeof run>) => r.skipped.map((s) => s.reason);

describe("matching", () => {
  it("proposes a species rule with source, ids and grouping fields", () => {
    const out = run();
    expect(out.proposed).toHaveLength(1);
    const t = out.proposed[0];
    expect(t).toMatchObject({
      proposalId: "apple.prune.main@p1@2026-03-01",
      ruleId: "apple.prune.main",
      plantId: "p1",
      bedId: "bed1",
      plantLabel: "apple",
      type: "pruning",
      dueDate: "2026-03-01",
      windowEnd: "2026-03-31",
      recurrence: null,
      recurrenceEndsAt: null,
      safety: null,
      source: SOURCE,
    });
    expect(t.notes.en).toContain("Because.");
    expect(t.notes.en).toContain("https://example.org/a");
  });

  it("lists a species without rules as skipped, with a warning", () => {
    const out = run({ garden: garden([plant({ id: "p1", species: "kiwi" })]) });
    expect(out.proposed).toEqual([]);
    expect(out.skipped).toEqual([
      expect.objectContaining({ plantId: "p1", ruleId: null, reason: "no-rule-for-species" }),
    ]);
    expect(out.warnings).toEqual(['unknown-species: no care rules for species "kiwi"']);
  });

  it("applies a named group rule only to that group", () => {
    const rules = [
      file("apple", [
        rule({
          id: "apple.prune.summer",
          appliesTo: { varietyGroups: ["summer"], regions: ["LT-central"] },
        }),
      ]),
    ];
    const resolveVariety = (_s: string, v: string | null) =>
      v === "Pepin" ? "summer" : v === "Antonovka" ? "winter" : "unmapped";
    const out = run({
      rules,
      resolveVariety,
      garden: garden([
        plant({ id: "a", variety: "Pepin" }),
        plant({ id: "b", variety: "Antonovka" }),
      ]),
    });
    expect(out.proposed.map((p) => p.plantId)).toEqual(["a"]);
    expect(out.skipped).toEqual([
      expect.objectContaining({ plantId: "b", reason: "variety-group-mismatch" }),
    ]);
  });

  it("wildcard applies to every group including unmapped", () => {
    const resolveVariety = (_s: string, v: string | null) =>
      v === "Pepin" ? "summer" : "unmapped";
    const out = run({
      resolveVariety,
      garden: garden([
        plant({ id: "a", variety: "Pepin" }),
        plant({ id: "b", variety: "Mystery" }),
      ]),
    });
    expect(out.proposed.map((p) => p.plantId)).toEqual(["b", "a"]);
  });

  it("unmapped variety: wildcard applies, named-group rule is skipped, one warning per variety", () => {
    const rules = [
      file("apple", [
        rule({ id: "apple.prune.main" }),
        rule({
          id: "apple.prune.summer",
          appliesTo: { varietyGroups: ["summer"], regions: ["LT-central"] },
        }),
      ]),
    ];
    const out = run({
      rules,
      resolveVariety: () => "unmapped",
      garden: garden([
        plant({ id: "a", variety: "Mystery" }),
        plant({ id: "b", variety: "Mystery" }),
      ]),
    });
    expect(out.proposed.map((p) => p.ruleId)).toEqual(["apple.prune.main", "apple.prune.main"]);
    expect(reasons(out)).toEqual(["variety-group-mismatch", "variety-group-mismatch"]);
    expect(out.skipped[0].detail).toContain("not mapped");
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toContain('variety "Mystery"');
  });

  it("a null variety is unmapped without a warning; no resolver treats all as unmapped", () => {
    const out = run();
    expect(out.warnings).toEqual([]);
    const withVariety = run({ garden: garden([plant({ id: "a", variety: "X" })]) });
    expect(withVariety.warnings).toHaveLength(1);
    expect(withVariety.proposed).toHaveLength(1);
  });

  it("labels the plant by variety when known", () => {
    expect(
      run({ garden: garden([plant({ id: "a", variety: "Pepin" })]) }).proposed[0].plantLabel,
    ).toBe("Pepin");
  });

  it("skips region mismatches", () => {
    const out = run({ garden: garden([plant({ id: "p1" })], [], "LT-coast") });
    expect(reasons(out)).toEqual(["region-mismatch"]);
  });

  it("createVarietyResolver and rulesForSpeciesGroupMonth", () => {
    const resolve = createVarietyResolver({
      schemaVersion: 1,
      varieties: [
        { name: "Žaliasis Kauliukas", species: "plum", group: "early", aliases: ["Zal. K"] },
      ],
    });
    expect(resolve("plum", "zaliasis  kauliukas")).toBe("early");
    expect(resolve("plum", "zal. k")).toBe("early");
    expect(resolve("apple", "zaliasis kauliukas")).toBe("unmapped");
    expect(resolve("plum", null)).toBe("unmapped");
    const set = [
      file("apple", [
        rule({ id: "apple.a.x" }),
        rule({
          id: "apple.b.x",
          window: { from: "05-01", to: "05-31" },
          appliesTo: { varietyGroups: ["winter"], regions: ["LT-central"] },
        }),
      ]),
    ];
    expect(rulesForSpeciesGroupMonth(set, "apple", "summer", 3).map((r) => r.id)).toEqual([
      "apple.a.x",
    ]);
    expect(rulesForSpeciesGroupMonth(set, "apple", "summer", 5)).toEqual([]);
    expect(rulesForSpeciesGroupMonth(set, "apple", "winter", 5).map((r) => r.id)).toEqual([
      "apple.b.x",
    ]);
    expect(rulesForSpeciesGroupMonth(set, "pear", "winter", 5)).toEqual([]);
  });
});

describe("age", () => {
  const aged = (min?: number, max?: number): CareRuleSet => [
    file("apple", [
      rule({
        id: "apple.prune.aged",
        appliesTo: { varietyGroups: ["*"], regions: ["LT-central"], ageYears: { min, max } },
      }),
    ]),
  ];
  // today year 2026
  it.each([
    [2023, 3, "proposed"], // age 3 == min
    [2024, 3, "age-out-of-range"], // age 2 < min
    [2020, 3, "proposed"], // age 6, no max
  ])("min 3: plantedYear %i -> %s", (plantedYear, min, expected) => {
    const out = run({
      rules: aged(min, undefined),
      garden: garden([plant({ id: "p", plantedYear })]),
    });
    expect(expected === "proposed" ? out.proposed.length : reasons(out)[0]).toBe(
      expected === "proposed" ? 1 : expected,
    );
  });
  it.each([
    [2021, "proposed"], // age 5 == max
    [2020, "age-out-of-range"], // age 6 > max
    [2026, "proposed"], // age 0
  ])("max 5: plantedYear %i -> %s", (plantedYear, expected) => {
    const out = run({
      rules: aged(undefined, 5),
      garden: garden([plant({ id: "p", plantedYear })]),
    });
    expect(expected === "proposed" ? out.proposed.length : reasons(out)[0]).toBe(
      expected === "proposed" ? 1 : expected,
    );
  });
  it("null plantedYear: age-limited rule is skipped age-unknown, unlimited rule applies", () => {
    const rules: CareRuleSet = [
      file("apple", [
        rule({
          id: "apple.prune.aged",
          appliesTo: { varietyGroups: ["*"], regions: ["LT-central"], ageYears: { min: 1 } },
        }),
        rule({ id: "apple.prune.any" }),
      ]),
    ];
    const out = run({ rules, garden: garden([plant({ id: "p", plantedYear: null })]) });
    expect(out.proposed.map((p) => p.ruleId)).toEqual(["apple.prune.any"]);
    expect(out.skipped).toEqual([
      expect.objectContaining({ ruleId: "apple.prune.aged", reason: "age-unknown" }),
    ]);
  });
  it("a future plantedYear (negative age) is out of range for a min bound", () => {
    const out = run({
      rules: aged(0, undefined),
      garden: garden([plant({ id: "p", plantedYear: 2027 })]),
    });
    expect(reasons(out)).toEqual(["age-out-of-range"]);
  });
  it("describes an open-ended bound in the detail", () => {
    const out = run({
      rules: aged(3, undefined),
      garden: garden([plant({ id: "p", plantedYear: 2025 })]),
    });
    expect(out.skipped[0].detail).toContain("3-any");
    const out2 = run({
      rules: aged(undefined, 1),
      garden: garden([plant({ id: "p", plantedYear: 2020 })]),
    });
    expect(out2.skipped[0].detail).toContain("0-1");
  });
});

describe("windows", () => {
  const w = (from: string, to: string, over: Partial<CareRule> = {}): CareRuleSet => [
    file("apple", [rule({ id: "apple.prune.main", window: { from, to }, ...over })]),
  ];
  it("before the window: due on its start", () => {
    expect(dueOf(run({ rules: w("03-01", "03-31"), today: "2026-02-28" }))).toEqual(["2026-03-01"]);
  });
  it("inside the window: due today, windowEnd is the window end", () => {
    const out = run({ rules: w("03-01", "03-31"), today: "2026-03-15" });
    expect(dueOf(out)).toEqual(["2026-03-15"]);
    expect(out.proposed[0].windowEnd).toBe("2026-03-31");
  });
  it("first and last day of the window are open", () => {
    expect(dueOf(run({ rules: w("03-01", "03-31"), today: "2026-03-01" }))).toEqual(["2026-03-01"]);
    expect(dueOf(run({ rules: w("03-01", "03-31"), today: "2026-03-31" }))).toEqual(["2026-03-31"]);
  });
  it("after the window: skipped window-passed", () => {
    const out = run({ rules: w("03-01", "03-31"), today: "2026-04-01" });
    expect(out.proposed).toEqual([]);
    expect(out.skipped).toEqual([
      expect.objectContaining({ reason: "window-passed", ruleId: "apple.prune.main" }),
    ]);
  });
  it("year start and year end", () => {
    expect(dueOf(run({ rules: w("01-01", "01-10"), today: "2026-01-01" }))).toEqual(["2026-01-01"]);
    expect(dueOf(run({ rules: w("12-20", "12-31"), today: "2026-12-31" }))).toEqual(["2026-12-31"]);
    expect(reasons(run({ rules: w("01-01", "01-10"), today: "2026-12-31" }))).toEqual([
      "window-passed",
    ]);
  });
  it("02-28 / 03-01 around a leap and a non-leap year", () => {
    expect(dueOf(run({ rules: w("02-28", "02-28"), today: "2028-02-28" }))).toEqual(["2028-02-28"]);
    expect(reasons(run({ rules: w("02-28", "02-28"), today: "2028-02-29" }))).toEqual([
      "window-passed",
    ]);
    expect(dueOf(run({ rules: w("03-01", "03-01"), today: "2028-02-29" }))).toEqual(["2028-03-01"]);
    expect(dueOf(run({ rules: w("03-01", "03-01"), today: "2027-02-28" }))).toEqual(["2027-03-01"]);
  });
});

describe("spring shift", () => {
  const shiftable = (over: Partial<CareRule> = {}): CareRuleSet => [
    file("apple", [
      rule({
        id: "apple.prune.main",
        springShiftable: true,
        window: { from: "03-10", to: "03-20" },
        ...over,
      }),
    ]),
  ];
  it("positive offset moves start and end", () => {
    const out = run({ rules: shiftable(), springOffsetDays: 10, today: "2026-01-01" });
    expect(out.proposed[0]).toMatchObject({ dueDate: "2026-03-20", windowEnd: "2026-03-30" });
  });
  it("negative offset moves start and end", () => {
    const out = run({ rules: shiftable(), springOffsetDays: -10, today: "2026-01-01" });
    expect(out.proposed[0]).toMatchObject({ dueDate: "2026-02-28", windowEnd: "2026-03-10" });
  });
  it("non-shiftable rule ignores the offset", () => {
    const out = run({
      rules: shiftable({ springShiftable: false }),
      springOffsetDays: 30,
      today: "2026-01-01",
    });
    expect(out.proposed[0]).toMatchObject({ dueDate: "2026-03-10", windowEnd: "2026-03-20" });
  });
  it("the shift can turn an open window into a passed one and vice versa", () => {
    expect(
      reasons(run({ rules: shiftable(), springOffsetDays: -15, today: "2026-03-10" })),
    ).toEqual(["window-passed"]);
    expect(dueOf(run({ rules: shiftable(), springOffsetDays: 15, today: "2026-03-10" }))).toEqual([
      "2026-03-25",
    ]);
  });
  it("partial overlap clamps only the spilling side", () => {
    const early = run({
      rules: shiftable({ window: { from: "01-05", to: "01-20" } }),
      springOffsetDays: -10,
      today: "2026-01-01",
    });
    expect(early.proposed[0]).toMatchObject({ dueDate: "2026-01-01", windowEnd: "2026-01-10" });
    const late = run({
      rules: shiftable({ window: { from: "12-20", to: "12-31" } }),
      springOffsetDays: 10,
      today: "2026-12-01",
    });
    expect(late.proposed[0]).toMatchObject({ dueDate: "2026-12-30", windowEnd: "2026-12-31" });
  });
  it("a window shifted entirely out of the year is skipped with a warning, not invented", () => {
    const early = run({
      rules: shiftable({ window: { from: "01-05", to: "01-20" } }),
      springOffsetDays: -60,
      today: "2026-01-01",
    });
    expect(early.proposed).toEqual([]);
    expect(reasons(early)).toEqual(["shift-out-of-year"]);
    expect(early.warnings).toEqual([
      expect.stringMatching(/^shift-out-of-year: rule "apple.prune.main"/),
    ]);
    const late = run({
      rules: shiftable({ window: { from: "12-20", to: "12-31" } }),
      springOffsetDays: 60,
      today: "2026-12-01",
    });
    expect(late.proposed).toEqual([]);
    expect(reasons(late)).toEqual(["shift-out-of-year"]);
    // boundary: end shifted to exactly Jan 1 / start exactly Dec 31 still overlaps
    expect(
      run({
        rules: shiftable({ window: { from: "01-05", to: "01-20" } }),
        springOffsetDays: -19,
        today: "2026-01-01",
      }).proposed,
    ).toHaveLength(1);
    expect(
      run({
        rules: shiftable({ window: { from: "12-20", to: "12-31" } }),
        springOffsetDays: 11,
        today: "2026-12-01",
      }).proposed[0].dueDate,
    ).toBe("2026-12-31");
  });
  it("rejects an out-of-range or fractional offset", () => {
    expect(() => run({ springOffsetDays: 61 })).toThrow();
    expect(() => run({ springOffsetDays: 1.5 })).toThrow();
  });
});

describe("scope", () => {
  const multi: CareRuleSet = [
    file("apple", [
      rule({ id: "apple.prune.main" }),
      rule({
        id: "apple.feed.main",
        taskType: "fertilizing",
        window: { from: "04-01", to: "04-30" },
      }),
    ]),
    file("pear", [rule({ id: "pear.prune.main" })]),
  ];
  const g = garden([
    plant({ id: "a1" }),
    plant({ id: "a2" }),
    plant({ id: "pr1", species: "pear" }),
  ]);
  it("filters by species", () => {
    expect(
      run({ rules: multi, garden: g, scope: { species: ["pear"] } }).proposed.map((p) => p.plantId),
    ).toEqual(["pr1"]);
  });
  it("filters by plant ids and warns about unknown ones", () => {
    const out = run({ rules: multi, garden: g, scope: { plantIds: ["a2", "ghost"] } });
    expect(new Set(out.proposed.map((p) => p.plantId))).toEqual(new Set(["a2"]));
    expect(out.warnings).toEqual(['scope-unknown-plant: plantId "ghost" is not in the garden']);
  });
  it("filters by task type", () => {
    const out = run({ rules: multi, garden: g, scope: { taskTypes: ["fertilizing"] } });
    expect(new Set(out.proposed.map((p) => p.type))).toEqual(new Set(["fertilizing"]));
  });
  it("a bed is just a plant filter: bedId is carried for grouping", () => {
    const gb = garden([plant({ id: "a1", bedId: "bed1" }), plant({ id: "a2", bedId: null })]);
    const out = run({ rules: multi, garden: gb });
    expect(out.proposed.map((p) => p.bedId)).toContain(null);
    expect(out.proposed.map((p) => p.bedId)).toContain("bed1");
  });
  it("default scope runs to Dec 31 of the planning year", () => {
    const late: CareRuleSet = [
      file("apple", [rule({ id: "apple.late.main", window: { from: "11-01", to: "11-30" } })]),
    ];
    const out = run({ rules: late, today: "2026-01-02" });
    expect(dueOf(out)).toEqual(["2026-11-01"]);
    expect(out.warnings).toEqual([]);
  });
  it("from/to bound the due dates", () => {
    const late: CareRuleSet = [
      file("apple", [rule({ id: "apple.late.main", window: { from: "09-01", to: "09-30" } })]),
    ];
    expect(run({ rules: late, scope: { to: "2026-09-15" } }).proposed).toHaveLength(1);
    expect(
      run({ rules: multi, scope: { from: "2026-04-05" } }).proposed.filter(
        (p) => p.ruleId === "apple.feed.main",
      )[0].dueDate,
    ).toBe("2026-04-05");
    expect(run({ rules: multi, scope: { from: "2026-05-01" } }).proposed).toEqual([]);
    expect(run({ rules: multi, scope: { to: "2026-02-28" } }).proposed).toEqual([]);
  });
  it("warns once with the count of otherwise-eligible tasks after an explicit scope.to", () => {
    const out = run({ rules: multi, garden: g, scope: { to: "2026-02-28", species: ["apple"] } });
    // apple prune (03-01) and feed (04-01) x 2 apple plants = 4
    expect(out.proposed).toEqual([]);
    expect(out.warnings).toEqual(["scope-excluded: 4 task(s) after 2026-02-28"]);
    // tasks excluded by other filters, passed windows or existing tasks are not counted
    const partial = run({
      rules: multi,
      garden: g,
      scope: { to: "2026-03-15", species: ["apple"], taskTypes: ["fertilizing"] },
    });
    expect(partial.warnings).toEqual(["scope-excluded: 2 task(s) after 2026-03-15"]);
    expect(run({ rules: multi, garden: g, scope: { to: "2026-12-31" } }).warnings).toEqual([]);
  });
  it("a from in the past never proposes past dates", () => {
    expect(dueOf(run({ scope: { from: "2020-01-01" } }))).toEqual(["2026-03-01"]);
  });
  it("limits scope.to to 12 months from today with a warning (AI-18)", () => {
    const out = run({ scope: { to: "2027-01-31" } });
    expect(clampWarnings(out)).toEqual([]); // within 12 months of 2026-02-10
    const far = run({ scope: { to: "2028-06-01" } });
    expect(far.warnings[0]).toMatch(/^scope-clamped:.*2027-02-10/);
  });
  it("rejects an inverted or malformed scope and malformed today", () => {
    expect(() => run({ scope: { from: "2026-05-01", to: "2026-04-01" } })).toThrow();
    expect(() => run({ today: "2026-2-1" })).toThrow();
  });
});

describe("idempotency", () => {
  const task = (over: Partial<SnapshotTask>): SnapshotTask => ({
    id: "t1",
    title: "x",
    type: "pruning",
    dueDate: "2026-03-05",
    status: "open",
    plantId: "p1",
    ruleId: "apple.prune.main",
    ...over,
  });
  it.each(["open", "done", "skipped"] as const)(
    "an existing %s task skips already-planned",
    (status) => {
      const out = run({ garden: garden([plant({ id: "p1" })], [task({ status })]) });
      expect(out.proposed).toEqual([]);
      expect(reasons(out)).toEqual(["already-planned"]);
    },
  );
  it("already-planned wins over window-passed", () => {
    const out = run({ today: "2026-06-01", garden: garden([plant({ id: "p1" })], [task({})]) });
    expect(reasons(out)).toEqual(["already-planned"]);
  });
  it("a task from a different year does not block", () => {
    const out = run({ garden: garden([plant({ id: "p1" })], [task({ dueDate: "2025-03-05" })]) });
    expect(out.proposed).toHaveLength(1);
  });
  it("a different plant, a different rule, or a free-standing task does not block", () => {
    const tasks = [
      task({ plantId: "other" }),
      task({ id: "t2", ruleId: "apple.other.x" }),
      task({ id: "t3", ruleId: null }),
      task({ id: "t4", plantId: null }),
    ];
    expect(run({ garden: garden([plant({ id: "p1" })], tasks) }).proposed).toHaveLength(1);
  });
});

describe("recurrence and spraying", () => {
  const withRec = (recurrence: CareRule["recurrence"]): CareRuleSet => [
    file("apple", [rule({ id: "apple.water.main", taskType: "watering", recurrence })]),
  ];
  it.each([
    [{ freq: "weekly", interval: 2, weekdays: [1] }, "2026-03-31"],
    [{ freq: "daily", interval: 3 }, "2026-03-31"],
    [{ freq: "monthly", interval: 1 }, "2026-03-31"],
    [{ freq: "monthly", interval: 12 }, null],
    [null, null],
  ] as const)("recurrence %j -> recurrenceEndsAt %s", (recurrence, ends) => {
    const out = run({ rules: withRec(recurrence as CareRule["recurrence"]) });
    expect(out.proposed[0].recurrence).toEqual(recurrence);
    expect(out.proposed[0].recurrenceEndsAt).toBe(ends);
  });
  it("does not share object references with the rule data", () => {
    const rules = withRec({ freq: "weekly", interval: 1 });
    const out = run({ rules });
    expect(out.proposed[0].recurrence).not.toBe(rules[0].rules[0].recurrence);
    expect(out.proposed[0].source).not.toBe(rules[0].rules[0].source);
  });
  const spray: CareRuleSet = [
    file("apple", [rule({ id: "apple.spray.main", taskType: "spraying", safety: "label-notice" })]),
  ];
  it("spraying tasks carry the fixed notice and safety flag, nothing else added", () => {
    const t = run({ rules: spray }).proposed[0];
    expect(t.safety).toBe("label-notice");
    expect(t.notes.en).toBe(
      `Because.\n\nSource: Test source, https://example.org/a, 2026-01-01\n\n${SPRAYING_LABEL_NOTICE.en}`,
    );
    expect(t.notes.lt.endsWith(SPRAYING_LABEL_NOTICE.lt)).toBe(true);
  });
  it("non-spraying notes have no notice", () => {
    expect(run().proposed[0].notes.en).not.toContain("registered product");
  });
  it("drops the URL from notes when they would overflow, keeping the notice", () => {
    const long = "https://example.org/" + "a".repeat(1500);
    const rules: CareRuleSet = [
      file("apple", [
        rule({
          id: "apple.spray.main",
          taskType: "spraying",
          safety: "label-notice",
          source: { ...SOURCE, url: long },
        }),
      ]),
    ];
    const t = run({ rules }).proposed[0];
    expect(t.notes.en.length).toBeLessThanOrEqual(1500);
    expect(t.notes.en).not.toContain(long);
    expect(t.notes.en.endsWith(SPRAYING_LABEL_NOTICE.en)).toBe(true);
    expect(t.source.url).toBe(long);
  });
});

describe("ordering and determinism", () => {
  const rules: CareRuleSet = [
    file("apple", [
      rule({ id: "apple.b.x", window: { from: "03-01", to: "03-10" } }),
      rule({ id: "apple.a.x", window: { from: "03-01", to: "03-10" } }),
      rule({ id: "apple.c.x", window: { from: "02-20", to: "02-25" } }),
      rule({ id: "apple.old.x", window: { from: "01-01", to: "01-05" } }),
    ]),
    file("pear", [rule({ id: "pear.a.x", window: { from: "03-01", to: "03-10" } })]),
  ];
  const plants = [
    plant({ id: "p3", species: "pear", variety: "Zeta" }),
    plant({ id: "p1", variety: "Beta" }),
    plant({ id: "p2", variety: "Alpha" }),
    plant({ id: "p4", species: "kiwi" }),
    plant({ id: "p5", plantedYear: null }),
  ];
  const base = () => run({ rules, garden: garden(plants) });

  it("sorts by dueDate, species, plantLabel, ruleId", () => {
    const out = base();
    const keys = out.proposed.map((p) => `${p.dueDate} ${p.plantLabel} ${p.ruleId}`);
    expect(out.proposed[0].dueDate).toBe("2026-02-20");
    expect(keys.slice(0, 3)).toEqual([
      "2026-02-20 Alpha apple.c.x",
      "2026-02-20 Beta apple.c.x",
      "2026-02-20 apple apple.c.x",
    ]);
    const sorted = [...out.proposed].map((p) => p.dueDate);
    expect(sorted).toEqual([...sorted].sort());
  });

  it("is independent of input order (plants, rules, files, tasks)", () => {
    const expected = base();
    for (let seed = 1; seed <= 20; seed++) {
      const shuffled = <T>(a: T[]) => {
        const c = [...a];
        let s = seed;
        for (let i = c.length - 1; i > 0; i--) {
          s = (s * 1103515245 + 12345) & 0x7fffffff;
          const j = s % (i + 1);
          [c[i], c[j]] = [c[j], c[i]];
        }
        return c;
      };
      const out = run({
        rules: shuffled(rules).map((f) => ({ ...f, rules: shuffled(f.rules) })),
        garden: garden(shuffled(plants)),
      });
      expect({ ...out, planVersion: "" }).toEqual({ ...expected, planVersion: "" });
    }
  });

  it("is deterministic: identical output and planVersion; any input change alters planVersion", () => {
    const a = base();
    const b = base();
    expect(a).toEqual(b);
    expect(a.planVersion).toBe(b.planVersion);
    const g = garden(plants);
    expect(a.planVersion).toBe(
      computePlanVersion({
        today: "2026-02-10",
        scope: {},
        springOffsetDays: 0,
        garden: g,
        rules,
      }),
    );
    const variants = [
      run({ rules, garden: g, today: "2026-02-11" }),
      run({ rules, garden: g, springOffsetDays: 1 }),
      run({ rules, garden: g, scope: { species: ["apple"] } }),
      run({ rules, garden: garden([...plants, plant({ id: "p9" })]) }),
      run({ rules: [file("apple", [rule({ id: "apple.b.x" })])], garden: g }),
    ];
    for (const v of variants) expect(v.planVersion).not.toBe(a.planVersion);
  });

  it("planVersion normalises undefined scope to {} and undefined offset to 0", () => {
    const g = garden(plants);
    const v = (extra: Partial<BuildCarePlanInput>) =>
      run({ rules, garden: g, ...extra }).planVersion;
    expect(v({ scope: undefined })).toBe(v({ scope: {} }));
    expect(v({ springOffsetDays: undefined })).toBe(v({ springOffsetDays: 0 }));
    expect(v({ scope: { species: ["apple"] } })).not.toBe(v({ scope: {} }));
  });

  it("does not mutate its input", () => {
    const g = garden(plants);
    const before = JSON.stringify({ g, rules });
    run({ rules, garden: g });
    expect(JSON.stringify({ g, rules })).toBe(before);
  });
});

describe("skip reasons coverage", () => {
  it("every SKIP_REASON except none is reachable", () => {
    const seen = new Set<string>();
    const rules: CareRuleSet = [
      file("apple", [
        rule({ id: "apple.old.x", window: { from: "01-01", to: "01-02" } }),
        rule({
          id: "apple.grp.x",
          appliesTo: { varietyGroups: ["summer"], regions: ["LT-central"] },
        }),
        rule({
          id: "apple.age.x",
          appliesTo: { varietyGroups: ["*"], regions: ["LT-central"], ageYears: { min: 50 } },
        }),
        rule({ id: "apple.reg.x", appliesTo: { varietyGroups: ["*"], regions: ["LT-coast"] } }),
        rule({ id: "apple.done.x" }),
        rule({
          id: "apple.shift.x",
          springShiftable: true,
          window: { from: "12-20", to: "12-31" },
        }),
      ]),
    ];
    const out = run({
      rules,
      springOffsetDays: 60,
      garden: garden(
        [
          plant({ id: "p1" }),
          plant({ id: "p2", plantedYear: null }),
          plant({ id: "p3", species: "kiwi" }),
        ],
        [
          {
            id: "t",
            title: "t",
            type: "pruning",
            dueDate: "2026-03-01",
            status: "done",
            plantId: "p1",
            ruleId: "apple.done.x",
          },
        ],
      ),
    });
    for (const s of out.skipped) seen.add(s.reason);
    expect([...seen].sort()).toEqual([...SKIP_REASONS].sort());
  });
});

describe("properties", () => {
  it("all dates are valid, within [today, year end], and ids unique, over many dates and offsets", () => {
    const rules: CareRuleSet = [
      file("apple", [
        rule({ id: "apple.a.x", springShiftable: true, window: { from: "01-01", to: "01-15" } }),
        rule({ id: "apple.b.x", springShiftable: true, window: { from: "02-28", to: "03-01" } }),
        rule({
          id: "apple.c.x",
          springShiftable: true,
          window: { from: "06-10", to: "09-30" },
          recurrence: { freq: "weekly", interval: 1 },
        }),
        rule({ id: "apple.d.x", springShiftable: true, window: { from: "12-15", to: "12-31" } }),
        rule({ id: "apple.e.x", window: { from: "05-05", to: "05-05" } }),
      ]),
    ];
    const g = garden([plant({ id: "p1" }), plant({ id: "p2", variety: "V" })]);
    let seed = 42;
    const rnd = (n: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % n;
    };
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    for (let i = 0; i < 600; i++) {
      const year = 2024 + rnd(5); // includes leap years
      const dayOfYear = rnd(366);
      const d = new Date(Date.UTC(year, 0, 1 + dayOfYear));
      if (d.getUTCFullYear() !== year) continue;
      const today = d.toISOString().slice(0, 10);
      const offset = rnd(121) - 60;
      const out = buildCarePlan({
        garden: g,
        rules,
        today,
        springOffsetDays: offset,
        scope: { to: `${year}-12-31` },
      });
      expect(carePlanResultSchema.safeParse(out).success).toBe(true);
      const ids = new Set<string>();
      for (const p of out.proposed) {
        for (const date of [p.dueDate, p.windowEnd, p.recurrenceEndsAt ?? p.dueDate]) {
          expect(date).toMatch(iso);
          expect(date >= today).toBe(true);
          expect(date <= `${year}-12-31`).toBe(true);
        }
        expect(p.windowEnd >= p.dueDate).toBe(true);
        expect(ids.has(p.proposalId)).toBe(false);
        ids.add(p.proposalId);
      }
    }
  });
});

describe("seeded invariants", () => {
  const deepFreeze = <T>(v: T): T => {
    if (v !== null && typeof v === "object" && !Object.isFrozen(v)) {
      Object.freeze(v);
      for (const c of Object.values(v)) deepFreeze(c);
    }
    return v;
  };
  const rules: CareRuleSet = [
    file("apple", [
      rule({ id: "apple.a.x", springShiftable: true, window: { from: "01-01", to: "02-10" } }),
      rule({
        id: "apple.b.x",
        springShiftable: true,
        window: { from: "03-20", to: "05-10" },
        recurrence: { freq: "weekly", interval: 1 },
      }),
      rule({
        id: "apple.c.x",
        window: { from: "07-01", to: "07-31" },
        appliesTo: { varietyGroups: ["summer"], regions: ["LT-central"], ageYears: { min: 2 } },
      }),
      rule({
        id: "apple.d.x",
        springShiftable: true,
        taskType: "spraying",
        safety: "label-notice",
        window: { from: "12-01", to: "12-31" },
      }),
    ]),
    file("pear", [rule({ id: "pear.a.x", window: { from: "02-28", to: "03-01" } })]),
  ];
  const resolveVariety = (_s: string, v: string | null) => (v === "Pepin" ? "summer" : "unmapped");

  it("holds for 60 seeded random gardens", () => {
    for (let seed = 1; seed <= 60; seed++) {
      let st = seed * 7919;
      const rnd = (n: number) => {
        st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
        return st % n;
      };
      const year = 2024 + rnd(4);
      const d = new Date(Date.UTC(year, 0, 1 + rnd(365)));
      const today = d.toISOString().slice(0, 10);
      const offset = rnd(121) - 60;
      const plants: SnapshotPlant[] = Array.from({ length: 1 + rnd(8) }, (_, i) =>
        plant({
          id: `p${i}`,
          species: ["apple", "pear", "kiwi"][rnd(3)],
          variety: [null, "Pepin", "Other"][rnd(3)],
          plantedYear: [null, year - 5, year][rnd(3)],
          bedId: rnd(2) ? "bed1" : null,
        }),
      );
      const tasks: SnapshotTask[] = plants
        .filter(() => rnd(4) === 0)
        .map((p, i) => ({
          id: `t${i}`,
          title: "t",
          type: "pruning",
          dueDate: `${year}-03-01`,
          status: "open",
          plantId: p.id,
          ruleId: "apple.a.x",
        }));
      const shuffled = <T>(a: T[]) => {
        const c = [...a];
        for (let i = c.length - 1; i > 0; i--) {
          const j = rnd(i + 1);
          [c[i], c[j]] = [c[j], c[i]];
        }
        return c;
      };
      const build = (ps: SnapshotPlant[], rs: CareRuleSet) =>
        buildCarePlan({
          garden: deepFreeze(structuredClone(garden(ps, tasks))),
          rules: deepFreeze(structuredClone(rs)),
          today,
          springOffsetDays: offset,
          resolveVariety,
        });
      const a = build(plants, rules);
      const b = build(
        shuffled(plants),
        shuffled(rules).map((f) => ({ ...f, rules: shuffled(f.rules) })),
      );
      expect({ ...b, planVersion: "" }, `seed ${seed}`).toEqual({ ...a, planVersion: "" });
      expect(carePlanResultSchema.safeParse(a).success, `seed ${seed}`).toBe(true);
      const ids = a.proposed.map((p) => p.proposalId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of a.proposed) {
        expect(p.dueDate >= today && p.dueDate <= `${year}-12-31`, `seed ${seed}`).toBe(true);
        expect(p.windowEnd <= `${year}-12-31`).toBe(true);
      }
    }
  });
});

describe("planning into the next year (AI-18)", () => {
  const SPRING: CareRuleSet = [
    file("apple", [
      rule({ id: "apple.prune.main", window: { from: "03-01", to: "03-31" } }),
      rule({
        id: "apple.spray.spring",
        taskType: "spraying",
        window: { from: "04-15", to: "05-15" },
      }),
    ]),
  ];
  const task = (over: Partial<SnapshotTask> & { id: string; dueDate: string }): SnapshotTask => ({
    title: "t",
    type: "pruning",
    status: "open",
    plantId: "p1",
    ruleId: "apple.prune.main",
    ...over,
  });
  const ids = (r: ReturnType<typeof run>) => r.proposed.map((p) => `${p.ruleId}:${p.dueDate}`);

  it("on 30 December, March-May of next year yields the spring tasks", () => {
    const out = run({
      rules: SPRING,
      today: "2026-12-30",
      scope: { from: "2027-03-01", to: "2027-05-31" },
    });
    expect(ids(out)).toEqual(["apple.prune.main:2027-03-01", "apple.spray.spring:2027-04-15"]);
    expect(clampWarnings(out)).toEqual([]);
    // Without a period the same day plans nothing: the year is over.
    expect(run({ rules: SPRING, today: "2026-12-30" }).proposed).toEqual([]);
  });

  it("a period may cross 31 December and hold tasks of both years", () => {
    const winter: CareRuleSet = [
      file("apple", [
        rule({ id: "apple.dec", window: { from: "12-15", to: "12-31" } }),
        rule({ id: "apple.jan", window: { from: "01-10", to: "01-31" } }),
        rule({ id: "apple.jul", window: { from: "07-01", to: "07-31" } }),
      ]),
    ];
    const out = run({
      rules: winter,
      today: "2026-12-20",
      scope: { to: "2027-02-28" },
    });
    expect(ids(out)).toEqual(["apple.dec:2026-12-20", "apple.jan:2027-01-10"]);
    expect(clampWarnings(out)).toEqual([]);
  });

  it("limits the period to 12 months from today and warns", () => {
    const out = run({ rules: SPRING, today: "2026-12-30", scope: { to: "2028-06-01" } });
    expect(clampWarnings(out)).toEqual([
      "scope-clamped: a period may end at most 12 months from today; scope.to was limited to 2027-12-30",
    ]);
    expect(out.proposed.every((p) => p.dueDate <= "2027-12-30")).toBe(true);
    // Exactly 12 months is allowed.
    expect(
      clampWarnings(run({ rules: SPRING, today: "2026-12-30", scope: { to: "2027-12-30" } })),
    ).toEqual([]);
  });

  it("handles a leap day: 29 Feb + 12 months is 28 Feb", () => {
    const out = run({ rules: SPRING, today: "2028-02-29", scope: { to: "2029-03-01" } });
    expect(clampWarnings(out)[0]).toContain("limited to 2029-02-28");
    expect(
      clampWarnings(run({ rules: SPRING, today: "2028-02-29", scope: { to: "2029-02-28" } })),
    ).toEqual([]);
    // 28 Feb in a common year + 12 months stays 28 Feb of a leap year (29 is one day more).
    expect(clampWarnings(run({ today: "2027-02-28", scope: { to: "2028-02-29" } }))[0]).toContain(
      "limited to 2028-02-28",
    );
    // A leap February window is planned in the leap year.
    const feb: CareRuleSet = [
      file("apple", [rule({ id: "apple.feb", window: { from: "02-28", to: "03-02" } })]),
    ];
    const leap = run({
      rules: feb,
      today: "2027-12-30",
      scope: { from: "2028-02-29", to: "2028-03-31" },
    });
    expect(leap.proposed.map((p) => [p.dueDate, p.windowEnd])).toEqual([
      ["2028-02-29", "2028-03-02"],
    ]);
  });

  it("does not propose again a rule already planned for the same year", () => {
    const g = garden([plant({ id: "p1" })], [task({ id: "t1", dueDate: "2027-03-20" })]);
    const out = run({
      rules: SPRING,
      garden: g,
      today: "2026-12-30",
      scope: { from: "2027-03-01", to: "2027-05-31" },
    });
    expect(ids(out)).toEqual(["apple.spray.spring:2027-04-15"]);
    expect(out.skipped.filter((s) => s.reason === "already-planned")).toEqual([
      expect.objectContaining({
        ruleId: "apple.prune.main",
        reason: "already-planned",
        detail: "A task for this rule already exists in 2027",
      }),
    ]);
  });

  it("proposes again for next year a rule already planned this year", () => {
    const g = garden(
      [plant({ id: "p1" })],
      [task({ id: "t1", dueDate: "2026-12-30", status: "done" })],
    );
    const out = run({
      rules: SPRING,
      garden: g,
      today: "2026-12-30",
      scope: { from: "2027-03-01", to: "2027-05-31" },
    });
    expect(ids(out)).toContain("apple.prune.main:2027-03-01");
  });

  it("computes the plant's age for the year of the task", () => {
    const aged: CareRuleSet = [
      file("apple", [
        rule({
          id: "apple.mature",
          window: { from: "02-01", to: "12-31" },
          appliesTo: { varietyGroups: ["*"], regions: ["LT-central"], ageYears: { min: 2 } },
        }),
      ]),
    ];
    const out = run({
      rules: aged,
      garden: garden([plant({ id: "p1", plantedYear: 2025 })]),
      today: "2026-12-30",
      scope: { to: "2027-06-30" },
    });
    // 2026: age 1 (too young), 2027: age 2 (fine).
    expect(ids(out)).toEqual(["apple.mature:2027-02-01"]);
    expect(out.skipped).toEqual([
      expect.objectContaining({
        reason: "age-out-of-range",
        detail: expect.stringContaining("1 years"),
      }),
    ]);
  });

  it("warns when scope.from is after the end of the period, even a clamped one", () => {
    const beyond = run({
      rules: SPRING,
      today: "2026-12-30",
      scope: { from: "2028-06-01", to: "2028-09-01" },
    });
    expect(beyond.proposed).toEqual([]);
    expect(beyond.warnings.some((w) => w.startsWith("scope-outside-horizon"))).toBe(true);
    const noTo = run({ rules: SPRING, today: "2026-12-30", scope: { from: "2027-03-01" } });
    expect(noTo.warnings.some((w) => w.startsWith("scope-outside-horizon"))).toBe(true);
    const fine = run({
      rules: SPRING,
      today: "2026-12-30",
      scope: { from: "2027-03-01", to: "2027-05-31" },
    });
    expect(fine.warnings.some((w) => w.startsWith("scope-outside-horizon"))).toBe(false);
  });

  it("gives the same planVersion for the same garden, rules, date and period", () => {
    const input = {
      rules: SPRING,
      today: "2026-12-30",
      scope: { from: "2027-03-01", to: "2027-05-31" },
    };
    expect(run(input).planVersion).toBe(run({ ...input }).planVersion);
    expect(run(input).planVersion).not.toBe(
      run({ ...input, scope: { from: "2027-03-01", to: "2027-06-30" } }).planVersion,
    );
    // Clamped periods hash with the clamp, so they are stable and distinct from the unclamped one.
    const clamped = { rules: SPRING, today: "2026-12-30", scope: { to: "2029-01-01" } };
    expect(run(clamped).planVersion).toBe(run({ ...clamped }).planVersion);
    expect(run(clamped).planVersion).toBe(
      computePlanVersion({
        today: "2026-12-30",
        scope: { to: "2029-01-01" },
        clampedTo: "2027-12-30",
        springOffsetDays: 0,
        garden: garden([plant({ id: "p1" })]),
        rules: SPRING,
      }),
    );
  });
});
