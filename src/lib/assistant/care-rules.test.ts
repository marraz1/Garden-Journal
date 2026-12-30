import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { getCareDataset } from "@/lib/care/app-plan";
import { SPRAYING_LABEL_NOTICE } from "@/lib/care/schema";
import { MAX_CARE_RULES, careRulesInputSchema, listCareRules } from "./care-rules";

const { ruleSet } = getCareDataset();

describe("listCareRules", () => {
  it("filters by species", () => {
    const r = listCareRules(ruleSet, { species: "apple" }, "en");
    expect(r.found).toBe(true);
    expect(r.rules.every((x) => x.species === "apple")).toBe(true);
  });

  it("filters by task type", () => {
    const r = listCareRules(ruleSet, { species: "apple", taskType: "pruning" }, "en");
    expect(r.rules.length).toBeGreaterThan(0);
    expect(r.rules.every((x) => x.taskType === "pruning")).toBe(true);
  });

  it("filters by month: the window must touch it", () => {
    const r = listCareRules(ruleSet, { species: "apple", month: 7 }, "en");
    for (const x of r.rules) {
      expect(Number(x.window.from.slice(0, 2))).toBeLessThanOrEqual(7);
      expect(Number(x.window.to.slice(0, 2))).toBeGreaterThanOrEqual(7);
    }
  });

  it("filters by variety group; rules for every group match too", () => {
    const file = ruleSet.find((f) => f.varietyGroups.length > 0)!;
    const group = file.varietyGroups[0].id;
    const r = listCareRules(ruleSet, { species: file.species as never, varietyGroup: group }, "en");
    const expected = file.rules.filter(
      (x) => x.appliesTo.varietyGroups.includes("*") || x.appliesTo.varietyGroups.includes(group),
    );
    expect(r.total).toBe(expected.length);
  });

  it("combines filters", () => {
    const all = listCareRules(ruleSet, { species: "tomato" }, "en").total;
    const some = listCareRules(ruleSet, { species: "tomato", taskType: "watering" }, "en").total;
    expect(some).toBeLessThanOrEqual(all);
  });

  it("returns the dataset's own rules (ids exist in getCareDataset)", () => {
    const ids = new Set(ruleSet.flatMap((f) => f.rules.map((x) => x.id)));
    const r = listCareRules(ruleSet, { species: "pear" }, "en");
    expect(r.rules.every((x) => ids.has(x.id))).toBe(true);
  });

  it("gives every rule a source link", () => {
    const r = listCareRules(ruleSet, {}, "en");
    expect(r.rules.length).toBeGreaterThan(0);
    for (const x of r.rules) {
      expect(x.source.url).toMatch(/^https?:\/\//);
      expect(x.source.title.length).toBeGreaterThan(0);
    }
  });

  it("says nothing was found for an empty result", () => {
    const r = listCareRules(ruleSet, { species: "apple", month: 1, taskType: "harvest" }, "en");
    expect(r).toEqual({ found: false, total: 0, truncated: false, rules: [] });
  });

  it("returns an empty result for an unknown variety group", () => {
    const r = listCareRules(ruleSet, { species: "apple", varietyGroup: "no-such-group" }, "en");
    // only rules for every group can match an unknown group
    expect(r.rules.every((x) => x.species === "apple")).toBe(true);
    const named = ruleSet
      .find((f) => f.species === "apple")!
      .rules.filter((x) => !x.appliesTo.varietyGroups.includes("*")).length;
    expect(r.total).toBe(ruleSet.find((f) => f.species === "apple")!.rules.length - named);
  });

  it("answers in the requested language", () => {
    const f = ruleSet.find((x) => x.species === "apple")!;
    const rule = f.rules[0];
    const e = listCareRules(ruleSet, { species: "apple" }, "en").rules[0];
    const l = listCareRules(ruleSet, { species: "apple" }, "lt").rules[0];
    expect(e.title).toBe(rule.title.en);
    expect(e.reason).toBe(rule.reason.en);
    expect(l.title).toBe(rule.title.lt);
    expect(l.reason).toBe(rule.reason.lt);
    expect(l.speciesName).toBe(f.names.lt);
  });

  it("attaches the label notice to every spraying rule, in the language, and to nothing else", () => {
    for (const locale of ["en", "lt"] as const) {
      const r = listCareRules(ruleSet, { taskType: "spraying" }, locale);
      expect(r.rules.length).toBeGreaterThan(0);
      for (const x of r.rules) expect(x.labelNotice).toBe(SPRAYING_LABEL_NOTICE[locale]);
    }
    const others = listCareRules(ruleSet, {}, "en").rules.filter((x) => x.taskType !== "spraying");
    expect(others.every((x) => x.labelNotice === null)).toBe(true);
  });

  it("bounds the response and reports the real total", () => {
    const r = listCareRules(ruleSet, {}, "en");
    expect(r.total).toBe(ruleSet.reduce((n, f) => n + f.rules.length, 0));
    expect(r.rules).toHaveLength(MAX_CARE_RULES);
    expect(r.truncated).toBe(true);
  });
});

describe("careRulesInputSchema", () => {
  it("accepts an empty object and valid filters", () => {
    expect(careRulesInputSchema.safeParse({}).success).toBe(true);
    expect(
      careRulesInputSchema.safeParse({ species: "apple", taskType: "pruning", month: 3 }).success,
    ).toBe(true);
  });

  it.each([
    { species: "banana" },
    { taskType: "dancing" },
    { month: 0 },
    { month: 13 },
    { month: 1.5 },
    { varietyGroup: "../x" },
    { extra: 1 },
  ])("rejects %j", (bad) => {
    expect(careRulesInputSchema.safeParse(bad).success).toBe(false);
  });
});

describe("messages", () => {
  it("has the error key in both catalogs", () => {
    expect(en.errors.careRulesInputInvalid).toBeTruthy();
    expect(lt.errors.careRulesInputInvalid).toBeTruthy();
  });
});
