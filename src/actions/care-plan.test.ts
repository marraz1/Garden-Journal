import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  order: [] as string[],
  role: "editor" as "owner" | "editor" | "viewer" | null,
  today: "2027-01-15",
  rows: { beds: [] as unknown[], plants: [] as unknown[], tasks: [] as unknown[] },
  inserted: [] as Record<string, unknown>[][],
  locks: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/dates", () => ({ todayInAppZone: () => h.today }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async (_id: string, action: string) => {
      h.order.push(`guard:${action}`);
      if (h.role === null) throw new GardenNotFoundError();
      if (h.role === "viewer" && action !== "view") throw new ForbiddenError();
      return { user: { id: "u1" }, role: h.role };
    }),
  };
});

// select() calls come in a fixed order from computePlan: beds, plants, tasks.
function reader() {
  let n = 0;
  return {
    select: () => {
      h.order.push("db");
      const rows = [h.rows.beds, h.rows.plants, h.rows.tasks][n++ % 3];
      const chain: Record<string, unknown> = {};
      for (const m of ["from", "leftJoin", "where", "orderBy", "limit"]) chain[m] = () => chain;
      chain.then = (res: (v: unknown) => unknown) => Promise.resolve(rows).then(res);
      return chain;
    },
  };
}
vi.mock("@/db", () => ({
  db: {
    ...reader(),
    transaction: async (cb: (tx: unknown) => unknown) =>
      cb({
        ...reader(),
        execute: async () => {
          h.locks++;
        },
        insert: () => ({
          values: async (v: Record<string, unknown>[]) => {
            h.inserted.push(v);
          },
        }),
      }),
  },
}));

import { acceptCarePlan, suggestCarePlan } from "@/actions/care-plan";
import { requireGardenAccess } from "@/lib/guards";
import { plantHash } from "@/lib/care/plan-export";

const tomato = {
  id: "p1",
  bedId: "b1",
  objectId: null,
  catalogNameLt: "Pomidorai",
  catalogNameEn: "Tomato",
  freeformName: null,
  variety: null,
  plantedDate: null,
};

beforeEach(() => {
  h.order = [];
  h.role = "editor";
  h.today = "2027-01-15";
  h.rows = { beds: [{ id: "b1", name: "A" }], plants: [tomato], tasks: [] };
  h.inserted = [];
  h.locks = 0;
  vi.mocked(requireGardenAccess).mockClear();
});

async function plan() {
  const r = await suggestCarePlan("g1", "en");
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

describe("suggestCarePlan", () => {
  it("checks access (view) before touching the database", async () => {
    await plan();
    expect(requireGardenAccess).toHaveBeenCalledWith("g1", "view");
    expect(h.order[0]).toBe("guard:view");
    expect(h.order.indexOf("db")).toBeGreaterThan(0);
  });

  it("proposes tasks for a mapped plant, with source and spraying notice", async () => {
    const p = await plan();
    expect(p.matchedPlants).toBe(1);
    expect(p.tasks.length).toBeGreaterThan(0);
    expect(p.tasks.every((t) => t.plantId === "p1" && t.source.url.startsWith("http"))).toBe(true);
    for (const t of p.tasks) expect(t.notice !== null).toBe(t.type === "spraying");
  });

  it("lets a viewer read", async () => {
    h.role = "viewer";
    expect((await suggestCarePlan("g1", "lt")).ok).toBe(true);
  });

  it("gives a non-member 'notFound' and reads nothing", async () => {
    h.role = null;
    expect(await suggestCarePlan("g1")).toEqual({ ok: false, error: "notFound" });
    expect(h.order).not.toContain("db");
  });

  it("returns an empty plan, not an error, in the dormant season", async () => {
    h.today = "2026-12-30";
    const p = await plan();
    expect(p.tasks).toEqual([]);
    expect(p.matchedPlants).toBe(1);
  });

  it("reports zero matched plants when nothing has rules", async () => {
    h.rows.plants = [{ ...tomato, catalogNameLt: "Mėtos", catalogNameEn: "Mint" }];
    const p = await plan();
    expect(p).toMatchObject({ tasks: [], matchedPlants: 0 });
  });
});

describe("acceptCarePlan", () => {
  it("requires editContent: a viewer is forbidden and nothing is read or written", async () => {
    h.role = "viewer";
    const r = await acceptCarePlan("g1", { planVersion: "x", proposalIds: ["a@b@2027-03-01"] });
    expect(r).toEqual({ ok: false, error: "forbidden" });
    expect(requireGardenAccess).toHaveBeenCalledWith("g1", "editContent");
    expect(h.order).not.toContain("db");
    expect(h.inserted).toEqual([]);
  });

  it("gives a non-member 'notFound'", async () => {
    h.role = null;
    const r = await acceptCarePlan("g1", { planVersion: "x", proposalIds: [] });
    expect(r).toEqual({ ok: false, error: "notFound" });
  });

  it("creates the selected tasks in one insert, with the care series id and recurrence", async () => {
    const p = await plan();
    const ids = p.tasks.map((t) => t.proposalId);
    const r = await acceptCarePlan("g1", {
      planVersion: p.planVersion,
      proposalIds: ids,
      locale: "en",
    });
    expect(r).toEqual({ ok: true, data: { created: ids.length, alreadyAdded: 0 } });
    expect(h.locks).toBe(1);
    expect(h.inserted).toHaveLength(1);
    const rows = h.inserted[0];
    expect(rows).toHaveLength(ids.length);
    for (const row of rows) {
      expect(row).toMatchObject({ gardenId: "g1", plantId: "p1", bedId: "b1", createdBy: "u1" });
      expect(String(row.seriesId)).toMatch(/^care:tomato\..+@p1$/);
    }
    expect(rows.some((row) => row.recurrence !== null)).toBe(true);
  });

  it("is idempotent: tasks that already exist are not inserted again", async () => {
    const p = await plan();
    const ids = p.tasks.map((t) => t.proposalId);
    h.rows.tasks = ids.map((id, i) => {
      const [ruleId, plantId] = id.split("@");
      return {
        id: `t${i}`,
        title: "x",
        type: "other",
        dueDate: "2027-03-01",
        status: "open",
        plantId,
        seriesId: `care:${ruleId}@${plantId}`,
      };
    });
    const r = await acceptCarePlan("g1", { planVersion: p.planVersion, proposalIds: ids });
    expect(r).toEqual({ ok: true, data: { created: 0, alreadyAdded: ids.length } });
    expect(h.inserted).toEqual([]);
  });

  it("refuses a stale plan version", async () => {
    const p = await plan();
    const r = await acceptCarePlan("g1", {
      planVersion: "old",
      proposalIds: [p.tasks[0].proposalId],
    });
    expect(r).toEqual({ ok: false, error: "planStale" });
    expect(h.inserted).toEqual([]);
  });

  it("refuses an empty, oversized or malformed selection", async () => {
    const p = await plan();
    const v = p.planVersion;
    expect(await acceptCarePlan("g1", { planVersion: v, proposalIds: [] })).toEqual({
      ok: false,
      error: "selectionEmpty",
    });
    const many = Array.from({ length: 101 }, (_, i) => `r${i}@p1@2027-03-01`);
    expect(await acceptCarePlan("g1", { planVersion: v, proposalIds: many })).toEqual({
      ok: false,
      error: "selectionTooLarge",
    });
    expect(await acceptCarePlan("g1", { planVersion: v, proposalIds: ["nope"] })).toEqual({
      ok: false,
      error: "selectionInvalid",
    });
    expect(await acceptCarePlan("g1", "garbage")).toEqual({ ok: false, error: "selectionInvalid" });
    expect(h.inserted).toEqual([]);
  });

  it("refuses an id the fresh plan does not contain", async () => {
    const p = await plan();
    const r = await acceptCarePlan("g1", {
      planVersion: p.planVersion,
      proposalIds: ["tomato.fake@p1@2027-03-01"],
    });
    expect(r).toEqual({ ok: false, error: "planStale" });
  });
});

describe("AW-55: tasks imported from a demo plan cover proposals", () => {
  const importedFor = async (
    ruleIds: string[],
    name: string,
    variety: string | null,
    dueDate = "2027-03-01",
  ) => {
    const hash = await plantHash(name, variety);
    return ruleIds.map((ruleId, i) => ({
      id: `i${i}`,
      title: "x",
      type: "other",
      dueDate,
      status: "open",
      plantId: null,
      seriesId: `import:${ruleId}@${hash}`,
    }));
  };
  const ruleIdsOf = (p: Awaited<ReturnType<typeof plan>>) => [
    ...new Set(p.tasks.map((t) => t.proposalId.split("@")[0])),
  ];

  it("Suggest drops proposals of an imported rule, matching the plant by any of its names", async () => {
    const before = await plan();
    const rules = ruleIdsOf(before);
    expect(rules.length).toBeGreaterThan(1);
    // English name in the file, the garden plant is catalogued in Lithuanian + English.
    h.rows.tasks = await importedFor([rules[0]], "Tomato", null);
    const after = await plan();
    expect(ruleIdsOf(after)).not.toContain(rules[0]);
    expect(after.tasks.length).toBeLessThan(before.tasks.length);
    // Lithuanian name matches too.
    h.rows.tasks = await importedFor([rules[0]], "  POMIDORAI ", null);
    expect(ruleIdsOf(await plan())).not.toContain(rules[0]);
  });

  it("Accept counts them as alreadyAdded with the same set (no duplicate insert)", async () => {
    const before = await plan();
    const rule = ruleIdsOf(before)[0];
    h.rows.tasks = await importedFor([rule], "Tomato", null);
    const ids = before.tasks
      .filter((t) => t.proposalId.startsWith(`${rule}@`))
      .map((t) => t.proposalId);
    const r = await acceptCarePlan("g1", { planVersion: before.planVersion, proposalIds: ids });
    expect(r).toEqual({ ok: true, data: { created: 0, alreadyAdded: ids.length } });
    expect(h.inserted).toEqual([]);
  });

  it("stays conservative: another variety, another plant or another year does not cover", async () => {
    const before = await plan();
    const rule = ruleIdsOf(before)[0];
    for (const rows of [
      await importedFor([rule], "Tomato", "Sungold"),
      await importedFor([rule], "Apple", null),
      await importedFor([rule], "Tomato", null, "2030-03-01"),
    ]) {
      h.rows.tasks = rows;
      expect(ruleIdsOf(await plan())).toContain(rule);
    }
  });
});
