/**
 * AI-18 regression guard. `plan-regression.fixture.json` was recorded from the engine
 * BEFORE it learned to plan into the next year. Without a period that reaches past
 * 31 December the result (and the planVersion, which the public demo and the stale-plan
 * check rely on) must stay exactly the same, byte for byte, on the demo garden.
 */
import { describe, expect, it } from "vitest";
import fixture from "./plan-regression.fixture.json";
import { buildCarePlan } from "./plan";
import { createVarietyResolver } from "./rules";
import { computePlanVersion } from "./schema";
import { loadRules, loadVarieties, makeState } from "./demo/testkit";

const rules = loadRules();
const resolveVariety = createVarietyResolver(loadVarieties()!);

type Recorded = {
  planVersion: string;
  proposed: number;
  skipped: number;
  warnings: string[];
  firstIds: string[];
  fingerprint: string;
};

describe("engine output without a period that crosses the year is unchanged", () => {
  for (const [key, expected] of Object.entries(fixture as Record<string, Recorded>)) {
    it(key, () => {
      const [today, name, offset] = key.split("|");
      const y = today.slice(0, 4);
      const scopes: Record<string, object | undefined> = {
        none: undefined,
        empty: {},
        filtered: { species: ["apple", "tomato"], taskTypes: ["pruning", "fertilizing", "sowing"] },
        inYear: { from: `${y}-04-01`, to: `${y}-08-31` },
        toYearEnd: { to: `${y}-12-31` },
      };
      const garden = makeState({ now: { value: today } }).state.getSnapshot();
      const r = buildCarePlan({
        garden,
        rules,
        today,
        scope: scopes[name],
        springOffsetDays: Number(offset),
        resolveVariety,
      });
      expect({
        planVersion: r.planVersion,
        proposed: r.proposed.length,
        skipped: r.skipped.length,
        warnings: r.warnings,
        firstIds: r.proposed.slice(0, 3).map((p) => p.proposalId),
        fingerprint: computePlanVersion(r),
      }).toEqual(expected);
    });
  }
});
