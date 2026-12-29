import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCareRulesJsonSchema, CARE_RULES_SCHEMA_PATH } from "./json-schema";
import {
  CARE_SPECIES,
  CARE_TASK_TYPES,
  SPRAYING_LABEL_NOTICE,
  careRuleSetSchema,
  carePlanResultSchema,
  computePlanVersion,
  makeProposalId,
  planScopeSchema,
  skippedItemSchema,
  checkVarietyGroups,
  formatIssues,
  gardenSnapshotSchema,
  normalizeVarietyName,
  proposedTaskSchema,
  speciesRuleFileSchema,
  varietiesFileSchema,
} from "./schema";

const root = path.resolve(import.meta.dirname, "../../..");
const readJson = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));

function example() {
  return structuredClone(readJson("data/care-rules/_example.json"));
}

/** Validates and returns the human-readable issue lines ([] when valid). */
function problems(data: unknown): string[] {
  const r = speciesRuleFileSchema.safeParse(data);
  return r.success ? [] : formatIssues(r.error);
}

describe("valid example", () => {
  it("parses and applies defaults", () => {
    const parsed = speciesRuleFileSchema.parse(example());
    expect(parsed.rules).toHaveLength(2);
    expect(parsed.rules[1].appliesTo.regions).toEqual(["LT-central"]);
  });

  it("applies appliesTo and safety defaults when omitted", () => {
    const data = example();
    delete data.rules[0].appliesTo;
    delete data.rules[0].safety;
    const rule = speciesRuleFileSchema.parse(data).rules[0];
    expect(rule.appliesTo).toEqual({ varietyGroups: ["*"], regions: ["LT-central"] });
    expect(rule.safety).toBeNull();
  });

  it("allows a one-off rule (recurrence null)", () => {
    const data = example();
    data.rules[0].recurrence = null;
    expect(problems(data)).toEqual([]);
  });
});

describe("invalid fixtures fail with a specific message", () => {
  it("missing source", () => {
    const data = example();
    delete data.rules[0].source;
    expect(problems(data)).toEqual(["rules[0].source: source (title, url, retrieved) is required"]);
  });

  it("source without retrieval date or with a non-URL", () => {
    const data = example();
    delete data.rules[0].source.retrieved;
    data.rules[1].source.url = "not a url";
    expect(problems(data)).toEqual([
      "rules[0].source.retrieved: date is required",
      "rules[1].source.url: source.url must be an absolute http(s) URL with a host, no credentials, no whitespace or control characters",
    ]);
  });

  it("bad window format, impossible day, reversed window", () => {
    const data = example();
    data.rules[0].window = { from: "3-1", to: "04-10" };
    data.rules[1].window = { from: "02-29", to: "13-01" };
    const out = problems(data);
    expect(out).toContain(
      'rules[0].window.from: window date must be formatted MM-DD (e.g. "03-15")',
    );
    expect(out.some((l) => l.startsWith("rules[1].window.from:") && l.includes("02-29"))).toBe(
      true,
    );
    expect(out).toContain('rules[1].window.to: window date must be formatted MM-DD (e.g. "03-15")');

    const reversed = example();
    reversed.rules[0].window = { from: "05-01", to: "04-10" };
    expect(problems(reversed)).toEqual([
      "rules[0].window: window.from must not be after window.to (windows do not wrap the new year; split into two rules)",
    ]);
  });

  it("duplicate rule id", () => {
    const data = example();
    data.rules[1].id = data.rules[0].id;
    expect(problems(data)).toEqual([
      'rules[1].id: duplicate rule id "apple.prune.example" (first used at rules[0])',
    ]);
  });

  it("unknown task type", () => {
    const data = example();
    data.rules[0].taskType = "mulching";
    const [line] = problems(data);
    expect(line).toBe(
      `rules[0].taskType: unknown taskType "mulching"; allowed: ${CARE_TASK_TYPES.join(", ")}`,
    );
  });

  it("spraying without the label-notice flag", () => {
    for (const bad of [null, undefined, "other"]) {
      const data = example();
      if (bad === undefined) delete data.rules[1].safety;
      else data.rules[1].safety = bad;
      const out = problems(data);
      expect(out.length).toBeGreaterThan(0);
      expect(out.join("\n")).toMatch(/safety/);
    }
    const data = example();
    data.rules[1].safety = null;
    expect(problems(data)).toEqual([
      'rules[1].safety: spraying rule "apple.spray.example" must set safety to "label-notice"',
    ]);
  });

  it("safety flag on a non-spraying rule", () => {
    const data = example();
    data.rules[0].safety = "label-notice";
    expect(problems(data)).toEqual([
      'rules[0].safety: safety is only for spraying rules; "apple.prune.example" is pruning, set safety to null',
    ]);
  });

  it("missing Lithuanian text", () => {
    const data = example();
    delete data.rules[0].title.lt;
    data.rules[0].reason.en = "   ";
    expect(problems(data)).toEqual([
      "rules[0].title.lt: title.lt is required",
      "rules[0].reason.en: reason.en must not be empty",
    ]);
  });

  it("recurrence rejected by isValidRule", () => {
    const data = example();
    data.rules[0].recurrence = { freq: "monthly", interval: 0 };
    expect(problems(data)[0]).toMatch(
      /^rules\[0\]\.recurrence: recurrence is not accepted by isValidRule/,
    );
  });

  it("rule id without the species prefix or unknown variety group", () => {
    const data = example();
    data.rules[0].id = "pear.prune.example";
    data.rules[1].appliesTo.varietyGroups = ["autumn"];
    expect(problems(data)).toEqual([
      'rules[0].id: rule id "pear.prune.example" must start with the species prefix "apple."',
      'rules[1].appliesTo.varietyGroups[0]: rule "apple.spray.example" references unknown variety group "autumn" (declared: summer, winter)',
    ]);
  });

  it("duplicate variety group", () => {
    const data = example();
    data.varietyGroups.push(data.varietyGroups[0]);
    expect(problems(data)).toEqual(['varietyGroups[2].id: duplicate variety group id "summer"']);
  });

  it("unknown key and bad schemaVersion", () => {
    const data = example();
    data.extra = 1;
    data.schemaVersion = 2;
    const out = problems(data);
    expect(out).toContain("schemaVersion: schemaVersion must be 1");
    expect(out).toContain(`(root): Unrecognized key: "extra"`);
  });

  it("empty rules list and malformed age bounds", () => {
    const data = example();
    data.rules[0].appliesTo.ageYears = { min: 5, max: 2 };
    expect(problems(data)).toEqual([
      "rules[0].appliesTo.ageYears: ageYears.min must not exceed ageYears.max",
    ]);
    data.rules = [];
    expect(problems(data)).toEqual(["rules: a species file needs at least one rule"]);
  });
});

describe("rule set", () => {
  it("rejects the same species in two files", () => {
    const file = speciesRuleFileSchema.parse(example());
    const r = careRuleSetSchema.safeParse([file, file]);
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(formatIssues(r.error)).toEqual([
        '[1].species: species "apple" appears in more than one file',
      ]);
    }
  });
});

describe("variety mapping", () => {
  const file = {
    schemaVersion: 1,
    varieties: [
      { name: "Antaninis", species: "apple", group: "winter", aliases: ["Antonovka"] },
      { name: "Žaliasis kauliukas", species: "plum", group: "autumn" },
    ],
  };

  it("normalises case, diacritics and whitespace", () => {
    expect(normalizeVarietyName("  Žaliasis   KAULIUKAS ")).toBe("zaliasis kauliukas");
    expect(normalizeVarietyName("Ąžuolų Šaka")).toBe("azuolu saka");
  });

  it("accepts a valid file and defaults aliases", () => {
    const parsed = varietiesFileSchema.parse(file);
    expect(parsed.varieties[1].aliases).toEqual([]);
  });

  it("rejects an alias colliding after normalisation", () => {
    const r = varietiesFileSchema.safeParse({
      ...file,
      varieties: [...file.varieties, { name: "ANTONOVKA", species: "apple", group: "summer" }],
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(formatIssues(r.error)[0]).toMatch(/already used by "Antaninis"/);
  });

  it("cross-checks groups against the rule files", () => {
    const set = [speciesRuleFileSchema.parse(example())];
    const varieties = varietiesFileSchema.parse(file);
    expect(checkVarietyGroups(varieties, set)).toEqual([
      'variety "Žaliasis kauliukas": no rule file for species "plum"',
    ]);
    const bad = varietiesFileSchema.parse({
      schemaVersion: 1,
      varieties: [{ name: "X", species: "apple", group: "spring" }],
    });
    expect(checkVarietyGroups(bad, set)).toEqual([
      'variety "X": species "apple" has no variety group "spring"',
    ]);
  });
});

describe("engine contracts", () => {
  it("validates a garden snapshot and defaults region", () => {
    const g = gardenSnapshotSchema.parse({
      beds: [{ id: "b1", name: "Orchard" }],
      plants: [{ id: "p1", species: "apple", variety: null, plantedYear: 2020, bedId: "b1" }],
      tasks: [
        { id: "t1", title: "Prune", type: "spraying", dueDate: "2027-03-20", status: "open" },
      ],
    });
    expect(g.region).toBe("LT-central");
    expect(g.plants[0].quantity).toBe(1);
    expect(g.tasks[0].ruleId).toBeNull();
  });

  it("rejects a non-date dueDate in a snapshot", () => {
    const r = gardenSnapshotSchema.safeParse({
      beds: [],
      plants: [],
      tasks: [{ id: "t", title: "x", type: "other", dueDate: "2027-02-30", status: "open" }],
    });
    expect(r.success).toBe(false);
  });

  it("requires a source on a proposed task", () => {
    const base = {
      proposalId: "apple.prune.example@p1@2027-03-01",
      ruleId: "apple.prune.example",
      plantId: "p1",
      bedId: null,
      plantLabel: "Apple",
      type: "pruning",
      title: { en: "A", lt: "B" },
      notes: { en: "A", lt: "B" },
      dueDate: "2027-03-01",
      windowEnd: "2027-04-10",
      recurrence: { freq: "monthly", interval: 12 },
      recurrenceEndsAt: null,
      safety: null,
    };
    const r = proposedTaskSchema.safeParse(base);
    expect(r.success).toBe(false);
    if (!r.success)
      expect(formatIssues(r.error)).toEqual(["source: source (title, url, retrieved) is required"]);
  });

  it("exposes the fixed spraying notice in both languages", () => {
    expect(SPRAYING_LABEL_NOTICE.en).toMatch(/label/);
    expect(SPRAYING_LABEL_NOTICE.lt.length).toBeGreaterThan(20);
  });

  it("lists 12 unique species", () => {
    expect(new Set(CARE_SPECIES).size).toBe(12);
  });
});

describe("hardening (QA round)", () => {
  it("rejects a species typo", () => {
    const data = example();
    data.species = "aple";
    expect(problems(data)[0]).toMatch(/^species: unknown species "aple"; allowed: apple, pear/);
  });

  it.each([
    "https://user:pw@x.org/",
    "https:///a",
    "https:x",
    "https://x.org/a b",
    "https://x.org/\u0007",
    "ftp://x.org/a",
    "https://x.org/" + "a".repeat(2100),
  ])("rejects source url %s", (url) => {
    const data = example();
    data.rules[0].source.url = url;
    const out = problems(data);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0]).toMatch(/^rules\[0\]\.source\.url:/);
  });

  it("accepts a normal https source url and rejects an over-long title", () => {
    const data = example();
    data.rules[0].source.url = "https://www.example.lt/a/b?c=1#d";
    expect(problems(data)).toEqual([]);
    data.rules[0].source.title = "x".repeat(201);
    expect(problems(data)).toEqual([
      "rules[0].source.title: source.title is longer than 200 characters",
    ]);
  });

  it("rejects an own __proto__ key in parsed JSON text", () => {
    const text = readFileSync(path.join(root, "data/care-rules/_example.json"), "utf8").replace(
      '"latin"',
      '"__proto__": {"x": 1}, "latin"',
    );
    expect(problems(JSON.parse(text))).toEqual(['__proto__: forbidden key "__proto__"']);
    const nested = JSON.parse(
      '{"schemaVersion":1,"varieties":[{"name":"A","species":"apple","group":"summer","__proto__":{"x":1}}]}',
    );
    const r = varietiesFileSchema.safeParse(nested);
    expect(r.success).toBe(false);
    if (!r.success)
      expect(formatIssues(r.error)).toEqual(['varieties[0].__proto__: forbidden key "__proto__"']);
  });

  it("rejects duplicate, mixed and malformed varietyGroups", () => {
    const cases: [unknown, string][] = [
      [["summer", "summer"], "varietyGroups contains duplicates"],
      [
        ["*", "summer"],
        'varietyGroups mixes "*" with named groups; use ["*"] alone or list groups',
      ],
      [[], 'varietyGroups needs at least one entry (use ["*"] for all)'],
    ];
    for (const [groups, message] of cases) {
      const data = example();
      data.rules[0].appliesTo.varietyGroups = groups;
      expect(problems(data)).toEqual(["rules[0].appliesTo.varietyGroups: " + message]);
    }
  });

  it("rejects empty or oversized ageYears", () => {
    const data = example();
    data.rules[0].appliesTo.ageYears = {};
    expect(problems(data)).toEqual([
      "rules[0].appliesTo.ageYears: ageYears needs min or max (omit ageYears for no age limit)",
    ]);
    data.rules[0].appliesTo.ageYears = { max: 101 };
    expect(problems(data)[0]).toBe(
      "rules[0].appliesTo.ageYears.max: age bound must be at most 100 years",
    );
  });

  it("rejects weekdays on non-weekly recurrence and duplicate weekdays", () => {
    const data = example();
    data.rules[0].recurrence = { freq: "monthly", interval: 1, weekdays: [1] };
    expect(problems(data)).toEqual([
      'rules[0].recurrence.weekdays: recurrence.weekdays is only allowed with freq "weekly" (got "monthly")',
    ]);
    data.rules[0].recurrence = { freq: "weekly", interval: 1, weekdays: [1, 1] };
    expect(problems(data)).toEqual([
      "rules[0].recurrence.weekdays: recurrence.weekdays contains duplicates",
    ]);
    data.rules[0].recurrence = { freq: "weekly", interval: 1, weekdays: [1, 4] };
    expect(problems(data)).toEqual([]);
  });

  it.each(["apple.-prune", "apple.prune-", "apple.pr--une", "apple", "apple..x", "Apple.x"])(
    "rejects rule id %s",
    (id) => {
      const data = example();
      data.rules[0].id = id;
      const out = problems(data);
      expect(out.length).toBeGreaterThan(0);
      expect(out.some((l) => l.startsWith("rules[0].id:"))).toBe(true);
    },
  );

  it("rejects the same variety twice with different groups, or twice identically", () => {
    const mk = (extra: object) => ({
      schemaVersion: 1,
      varieties: [{ name: "Antaninis", species: "apple", group: "winter" }, extra],
    });
    const conflicting = varietiesFileSchema.safeParse(
      mk({ name: "ANTANINIS", species: "apple", group: "summer" }),
    );
    expect(conflicting.success).toBe(false);
    const same = varietiesFileSchema.safeParse(
      mk({ name: "Antaninis", species: "apple", group: "summer" }),
    );
    expect(same.success).toBe(false);
    if (!same.success) {
      expect(formatIssues(same.error)[0]).toMatch(/conflicting groups "winter" and "summer"/);
    }
    const dupe = varietiesFileSchema.safeParse(
      mk({ name: "Antaninis", species: "apple", group: "winter" }),
    );
    expect(dupe.success).toBe(false);
    // same name for a different species is fine
    expect(
      varietiesFileSchema.safeParse(mk({ name: "Antaninis", species: "pear", group: "winter" }))
        .success,
    ).toBe(true);
  });
});

describe("plan contracts (QA round)", () => {
  const proposal = () => ({
    proposalId: makeProposalId("apple.prune.example", "p1", "2027-03-01"),
    ruleId: "apple.prune.example",
    plantId: "p1",
    bedId: "b1",
    plantLabel: "Antaninis",
    type: "pruning",
    title: { en: "A", lt: "B" },
    notes: { en: "A", lt: "B" },
    dueDate: "2027-03-01",
    windowEnd: "2027-04-10",
    recurrence: { freq: "weekly", interval: 2 },
    recurrenceEndsAt: "2027-04-10",
    safety: null,
    source: { title: "Src title", url: "https://x.org/a", retrieved: "2026-12-29" },
  });

  it("accepts a full proposal and checks proposalId against its parts", () => {
    expect(proposedTaskSchema.safeParse(proposal()).success).toBe(true);
    const bad = { ...proposal(), dueDate: "2027-03-02" };
    const r = proposedTaskSchema.safeParse(bad);
    expect(r.success).toBe(false);
    if (!r.success) expect(formatIssues(r.error)[0]).toMatch(/^proposalId: proposalId must equal/);
  });

  it("rejects ids with @ or dots in plant/bed ids and a recurrenceEndsAt without recurrence", () => {
    expect(proposedTaskSchema.safeParse({ ...proposal(), plantId: "p@1" }).success).toBe(false);
    const r = proposedTaskSchema.safeParse({ ...proposal(), recurrence: null });
    expect(r.success).toBe(false);
    if (!r.success)
      expect(formatIssues(r.error)).toEqual([
        "recurrenceEndsAt: recurrenceEndsAt requires a recurrence",
      ]);
  });

  it("garden snapshot: plantedYear nullable, ids safe", () => {
    const g = gardenSnapshotSchema.parse({
      beds: [],
      plants: [{ id: "p1", species: "rose", variety: null, bedId: null }],
      tasks: [],
    });
    expect(g.plants[0].plantedYear).toBeNull();
    expect(
      gardenSnapshotSchema.safeParse({
        beds: [],
        plants: [{ id: "p@1", species: "apple", variety: null, bedId: null }],
        tasks: [],
      }).success,
    ).toBe(false);
  });

  it("validates scope and skipped items", () => {
    expect(planScopeSchema.safeParse({ from: "2027-05-01", to: "2027-04-01" }).success).toBe(false);
    expect(planScopeSchema.safeParse({ species: ["aple"] }).success).toBe(false);
    expect(planScopeSchema.safeParse({ species: ["apple"], taskTypes: ["spraying"] }).success).toBe(
      true,
    );
    expect(
      skippedItemSchema.safeParse({
        plantId: "p1",
        bedId: null,
        plantLabel: "Apple",
        ruleId: "apple.prune.example",
        reason: "age-unknown",
      }).success,
    ).toBe(true);
  });

  it("planVersion is deterministic, order-insensitive for keys, and input-sensitive", () => {
    const a = computePlanVersion({ today: "2027-03-01", scope: { species: ["apple"] }, n: 1 });
    expect(a).toMatch(/^pv1-[0-9a-f]{14}$/);
    expect(computePlanVersion({ n: 1, scope: { species: ["apple"] }, today: "2027-03-01" })).toBe(
      a,
    );
    expect(
      computePlanVersion({ today: "2027-03-02", scope: { species: ["apple"] }, n: 1 }),
    ).not.toBe(a);
    const r = carePlanResultSchema.safeParse({
      planVersion: a,
      proposed: [proposal()],
      skipped: [],
      warnings: [],
    });
    expect(r.success).toBe(true);
  });
});

describe("rules.schema.json", () => {
  it("is in sync with the Zod schema (run `npm run care:schema` to regenerate)", () => {
    expect(readJson(CARE_RULES_SCHEMA_PATH)).toEqual(
      JSON.parse(JSON.stringify(buildCareRulesJsonSchema())),
    );
  });

  it("describes the example file's required keys", () => {
    const schema = readJson(CARE_RULES_SCHEMA_PATH);
    for (const key of ["schemaVersion", "species", "names", "rules"]) {
      expect(schema.required).toContain(key);
    }
  });
});
