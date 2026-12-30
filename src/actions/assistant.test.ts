import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireGardenAccess: vi.fn(),
  results: [] as unknown[][],
  selected: [] as Record<string, unknown>[],
  calls: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: h.requireGardenAccess,
  };
});
vi.mock("@/db", () => {
  // Every query builder call returns the same chain; awaiting it yields the next queued result.
  const select = (fields: Record<string, unknown>) => {
    h.selected.push(fields);
    const rows = h.results[h.calls++] ?? [];
    const chain: Record<string, unknown> = {};
    for (const m of ["from", "where", "leftJoin", "innerJoin", "orderBy", "limit"]) {
      chain[m] = () => chain;
    }
    chain.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(rows).then(res, rej);
    return chain;
  };
  return { db: { select } };
});

import { getAssistantGardenState } from "@/actions/assistant";
import { GardenNotFoundError } from "@/lib/guards";
import { todayInAppZone } from "@/lib/dates";

/** Result queue in the order the action issues its queries. */
function queue(over: Partial<Record<string, unknown[]>> = {}) {
  h.calls = 0;
  h.results = [
    over.garden ?? [{ id: "g1", name: "Sodas" }],
    over.objects ?? [],
    over.beds ?? [],
    over.plantBed ?? [],
    over.plantObject ?? [],
    over.tasks ?? [],
    over.nObjects ?? [{ n: 0 }],
    over.nBeds ?? [{ n: 0 }],
    over.nPlantBed ?? [{ n: 0 }],
    over.nPlantObject ?? [{ n: 0 }],
    over.nTasks ?? [{ n: 0 }],
    over.ownObjects ?? (over.objects ?? []).map((o) => ({ id: (o as { id: string }).id })),
    over.ownBeds ?? (over.beds ?? []).map((b) => ({ id: (b as { id: string }).id })),
    over.ownBedPlants ?? (over.plantBed ?? []).map((p) => ({ id: (p as { id: string }).id })),
    over.ownObjectPlants ?? (over.plantObject ?? []).map((p) => ({ id: (p as { id: string }).id })),
  ];
}

beforeEach(() => {
  h.requireGardenAccess.mockReset();
  h.requireGardenAccess.mockResolvedValue({ user: { id: "u1" }, role: "viewer" });
  h.selected = [];
  h.calls = 0;
  queue();
});

describe("getAssistantGardenState", () => {
  it("checks view access for the garden before reading anything", async () => {
    await getAssistantGardenState("g1");
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "view");
  });

  it("a non-member gets notFound and no query runs", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await getAssistantGardenState("someone-elses")).toEqual({
      ok: false,
      error: "notFound",
      fieldErrors: undefined,
    });
    expect(h.selected).toHaveLength(0);
  });

  it("a viewer can read (no editor role needed)", async () => {
    const r = await getAssistantGardenState("g1");
    expect(r.ok).toBe(true);
  });

  it("signed-out maps to signInRequired", async () => {
    const { AuthError } = await import("@/lib/guards");
    h.requireGardenAccess.mockRejectedValue(new AuthError());
    expect(await getAssistantGardenState("g1")).toMatchObject({
      ok: false,
      error: "signInRequired",
    });
  });

  it("returns today in the Vilnius zone, with ids for objects, beds, plants and open tasks", async () => {
    queue({
      objects: [
        {
          id: "o1",
          kind: "tree",
          name: "Obelis",
          plant: "Obuolys",
          attributes: { variety: "Antanovka", plantingYear: 2020 },
        },
      ],
      beds: [{ id: "b1", name: "Lysvė", objectId: null, sunExposure: "full", notes: null }],
      plantBed: [
        {
          id: "p1",
          name: "Morka",
          nameEn: "Carrot",
          variety: null,
          quantity: 2,
          status: "planted",
          bedId: "b1",
          objectId: null,
          plantedDate: "2026-05-01",
          expectedHarvestDate: null,
        },
      ],
      plantObject: [
        {
          id: "p2",
          name: "Slyva",
          nameEn: null,
          variety: null,
          quantity: 1,
          status: "planned",
          bedId: null,
          objectId: "o1",
          plantedDate: null,
          expectedHarvestDate: null,
        },
      ],
      tasks: [
        {
          id: "t1",
          title: "Laistyti",
          notes: null,
          type: "watering",
          dueDate: "2000-01-01",
          recurrence: { freq: "daily", interval: 1 },
          bedId: "b1",
          plantId: null,
          objectId: null,
        },
      ],
      nObjects: [{ n: 1 }],
      nBeds: [{ n: 1 }],
      nPlantBed: [{ n: 1 }],
      nPlantObject: [{ n: 1 }],
      nTasks: [{ n: 1 }],
    });
    const r = await getAssistantGardenState("g1");
    if (!r.ok) throw new Error(r.error);
    expect(r.data.today).toBe(todayInAppZone());
    expect(r.data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.data.objects).toEqual([
      { id: "o1", kind: "tree", name: "Obelis", plant: "Obuolys", variety: "Antanovka" },
    ]);
    expect(r.data.beds.map((b) => b.id)).toEqual(["b1"]);
    expect(r.data.plants.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(r.data.tasks).toMatchObject([{ id: "t1", overdue: true, recurring: true, bedId: "b1" }]);
    expect(r.data.truncated).toBe(false);
  });

  it("works for a V1 garden (no objects at all) and an empty one", async () => {
    queue({
      beds: [{ id: "b1", name: "Lysvė", objectId: null, sunExposure: null, notes: null }],
      nBeds: [{ n: 1 }],
    });
    const r = await getAssistantGardenState("g1");
    if (!r.ok) throw new Error(r.error);
    expect(r.data.objects).toEqual([]);
    expect(r.data.beds).toHaveLength(1);
    queue();
    const empty = await getAssistantGardenState("g1");
    expect(empty.ok && empty.data.tasks).toEqual([]);
  });

  it("reports records beyond what was fetched as left out", async () => {
    queue({
      tasks: [
        {
          id: "t1",
          title: "a",
          notes: null,
          type: "other",
          dueDate: "2999-01-01",
          recurrence: null,
          bedId: null,
          plantId: null,
          objectId: null,
        },
      ],
      nTasks: [{ n: 1200 }],
    });
    const r = await getAssistantGardenState("g1");
    if (!r.ok) throw new Error(r.error);
    expect(r.data.omitted.tasks).toBe(1199);
    expect(r.data.truncated).toBe(true);
  });

  it("never selects email, member, address, coordinate, geometry or photo columns", async () => {
    await getAssistantGardenState("g1");
    const selected = h.selected.flatMap((f) => Object.keys(f));
    expect(selected.length).toBeGreaterThan(0);
    for (const key of selected) {
      expect(key, key).not.toMatch(
        /email|member|address|location|lat|lng|origin|boundary|geometry|url|pathname|photo|image|userId|createdBy|token/i,
      );
    }
  });

  it("does not leak extra columns a row happens to carry", async () => {
    queue({
      beds: [
        {
          id: "b1",
          name: "L",
          objectId: null,
          sunExposure: null,
          notes: null,
          gardenId: "g1",
          address: "Gatvė 1",
          email: "x@y.lt",
        },
      ],
      nBeds: [{ n: 1 }],
    });
    const r = await getAssistantGardenState("g1");
    expect(JSON.stringify(r)).not.toMatch(/Gatvė 1|x@y\.lt|gardenId/);
  });

  it("an unexpected database error becomes the generic error key", async () => {
    h.results = [];
    h.requireGardenAccess.mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await getAssistantGardenState("g1")).toMatchObject({ ok: false, error: "generic" });
    spy.mockRestore();
  });

  it("drops a task, plant or bed reference that points at another garden's record", async () => {
    queue({
      objects: [{ id: "o1", kind: "tree", name: "x", plant: null, attributes: {} }],
      beds: [{ id: "b1", name: "L", objectId: "o-foreign", sunExposure: null, notes: null }],
      plantBed: [
        {
          id: "p1",
          name: "M",
          nameEn: null,
          variety: null,
          quantity: 1,
          status: "planted",
          bedId: "b1",
          objectId: "o-foreign",
          plantedDate: null,
          expectedHarvestDate: null,
        },
      ],
      tasks: [
        {
          id: "t1",
          title: "a",
          notes: null,
          type: "other",
          dueDate: "2999-01-01",
          recurrence: null,
          bedId: "b-foreign",
          plantId: "p-foreign",
          objectId: "o-foreign",
        },
        {
          id: "t2",
          title: "b",
          notes: null,
          type: "other",
          dueDate: "2999-01-02",
          recurrence: null,
          bedId: "b1",
          plantId: "p1",
          objectId: "o1",
        },
      ],
      nObjects: [{ n: 1 }],
      nBeds: [{ n: 1 }],
      nPlantBed: [{ n: 1 }],
      nTasks: [{ n: 2 }],
    });
    const r = await getAssistantGardenState("g1");
    if (!r.ok) throw new Error(r.error);
    expect(JSON.stringify(r)).not.toContain("foreign");
    expect(r.data.tasks[0]).toMatchObject({ id: "t1", bedId: null, plantId: null, objectId: null });
    expect(r.data.tasks[1]).toMatchObject({ id: "t2", bedId: "b1", plantId: "p1", objectId: "o1" });
    expect(r.data.beds[0].objectId).toBeNull();
    expect(r.data.plants[0]).toMatchObject({ bedId: "b1", objectId: null });
  });
});
