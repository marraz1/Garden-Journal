import { describe, expect, it } from "vitest";
import { demoGardenSchema } from "./model";
import { materialiseSeed } from "./seed";
import { TODAY, loadRules, makeState, seedJson } from "./testkit";

/** Deterministic PRNG (mulberry32) so a failure reproduces from its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DATES = [
  "2026-06-10",
  "2026-06-11",
  "2026-12-31",
  "2027-02-28",
  "2028-02-29",
  "2026-01-31",
  "2200-12-31",
  "2199-12-31",
  "9999-12-31",
  "0001-01-01",
  "2026-02-30",
  "garbage",
];
const RULES = [
  null,
  { freq: "daily", interval: 1 },
  { freq: "daily", interval: 365 },
  { freq: "weekly", interval: 2, weekdays: [1, 4] },
  { freq: "monthly", interval: 1 },
  { freq: "monthly", interval: 12 },
  { freq: "daily", interval: 0 },
];
const TYPES = ["watering", "spraying", "pruning", "harvest", "other", "bogus"];
const rules = loadRules();

describe("operation fuzz (fixed seeds)", () => {
  it("keeps the garden valid, never throws, round-trips storage and resets to the seed", () => {
    const seedState = materialiseSeed(seedJson, TODAY, "en");
    for (let s = 1; s <= 200; s++) {
      const rand = rng(s);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
      const { state, storage } = makeState();
      const ids = () => state.getState().garden.tasks.map((t) => t.id);
      const label = (i: number, op: string) => `seed ${s} step ${i} (${op})`;

      for (let i = 0; i < 8; i++) {
        const op = pick([
          "add",
          "create",
          "complete",
          "reschedule",
          "remove",
          "removeSeries",
          "plan",
          "reset",
        ] as const);
        let result: { ok: boolean };
        expect(
          () => {
            if (op === "add") {
              result = state.addPlant({
                species: pick(["apple", "plum", "Bad Species"]),
                plantedYear: pick([2020, 2999, null]),
                bedId: pick([null, "bed-orchard", "ghost"]),
              });
            } else if (op === "create") {
              result = state.createTasks([
                {
                  title: "t",
                  type: pick(TYPES),
                  dueDate: pick(DATES),
                  recurrence: pick(RULES),
                  recurrenceEndsAt: pick([null, null, ...DATES]),
                  plantId: pick([null, "plant-tomato", "ghost"]),
                },
              ]);
            } else if (op === "complete") {
              result = state.completeTask(pick([...ids(), "ghost"]));
            } else if (op === "reschedule") {
              result = state.rescheduleTask(pick([...ids(), "ghost"]), pick(DATES));
            } else if (op === "remove") {
              result = state.removeTasks({ taskIds: [pick([...ids(), "ghost"])] });
            } else if (op === "removeSeries") {
              result = state.removeTasks({ seriesId: pick(["series-water-cucumber", "ghost"]) });
            } else if (op === "plan") {
              const p = state.plan({ rules });
              result = p.ok ? state.applyPlan(p.plan.proposed, p.plan.planVersion, { rules }) : p;
            } else {
              result = state.reset();
            }
          },
          label(i, op),
        ).not.toThrow();

        const { garden } = state.getState();
        expect(demoGardenSchema.safeParse(garden).success, label(i, op)).toBe(true);
        const reloaded = makeState({ storage }).state.getState();
        expect(reloaded.notice, label(i, op)).toBeNull();
        expect(reloaded.garden, label(i, op)).toEqual(garden);
        void result!;
      }

      state.reset();
      expect(state.getState().garden, `seed ${s} reset`).toEqual(seedState);
    }
  }, 30_000);
});
