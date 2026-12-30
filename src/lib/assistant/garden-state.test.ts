import { describe, expect, it } from "vitest";
import {
  GARDEN_STATE_LIMITS,
  scopeReferences,
  GARDEN_STATE_NOTICE,
  cleanText,
  trimGardenState,
  type GardenStateRaw,
} from "./garden-state";

const TODAY = "2026-12-30";

function raw(over: Partial<GardenStateRaw> = {}): GardenStateRaw {
  return {
    today: TODAY,
    garden: { id: "g1", name: "Sodas" },
    objects: [],
    beds: [],
    plants: [],
    tasks: [],
    totals: { objects: 0, beds: 0, plants: 0, tasks: 0 },
    ...over,
  };
}

const task = (i: number, dueDate: string, extra: Record<string, unknown> = {}) => ({
  id: `t${i}`,
  title: `Task ${i}`,
  notes: null,
  type: "other",
  dueDate,
  recurring: false,
  bedId: null,
  plantId: null,
  objectId: null,
  ...extra,
});

const day = (offset: number) => {
  const d = new Date(Date.UTC(2026, 11, 30 + offset));
  return d.toISOString().slice(0, 10);
};

const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

describe("cleanText", () => {
  it("flattens control characters and newlines, trims, and returns null for blank", () => {
    expect(cleanText("  a\n\nb\tc\u0000d ", 50)).toBe("a b c d");
    expect(cleanText("   \n ", 50)).toBeNull();
    expect(cleanText(null, 50)).toBeNull();
  });
  it("cuts by characters, not UTF-16 units, and marks the cut", () => {
    expect(cleanText("ąčęėįšųūž", 4)).toBe("ąčę…");
    expect(Array.from(cleanText("😀".repeat(10), 5)!)).toHaveLength(5);
  });
});

describe("trimGardenState", () => {
  it("returns today's date (as given, Vilnius date-only), ids and the data notice", () => {
    const s = trimGardenState(
      raw({
        objects: [
          { id: "o1", kind: "tree", name: "Obelis", plant: "Obuolys", variety: "Antanovka" },
        ],
        beds: [{ id: "b1", name: "Lysvė", objectId: null, sunExposure: "full", notes: null }],
        plants: [
          {
            id: "p1",
            name: "Morka",
            nameEn: "Carrot",
            variety: null,
            quantity: 3,
            status: "planted",
            bedId: "b1",
            objectId: null,
            plantedDate: "2026-05-01",
            expectedHarvestDate: null,
          },
        ],
        tasks: [task(1, TODAY, { bedId: "b1" })],
        totals: { objects: 1, beds: 1, plants: 1, tasks: 1 },
      }),
    );
    expect(s.today).toBe(TODAY);
    expect(s.garden).toEqual({ id: "g1", name: "Sodas" });
    expect(s.objects[0].id).toBe("o1");
    expect(s.beds[0].id).toBe("b1");
    expect(s.plants[0].id).toBe("p1");
    expect(s.tasks[0]).toMatchObject({ id: "t1", overdue: false, bedId: "b1" });
    expect(s.notice).toBe(GARDEN_STATE_NOTICE);
    expect(s.truncated).toBe(false);
    expect(s.omitted).toEqual({ objects: 0, beds: 0, plants: 0, tasks: 0 });
  });

  it("works for a V1 garden: beds and tasks, no objects, no bed-object link", () => {
    const s = trimGardenState(
      raw({
        beds: [{ id: "b1", name: "Lysvė", objectId: null, sunExposure: null, notes: null }],
        tasks: [task(1, TODAY)],
        totals: { objects: 0, beds: 1, plants: 0, tasks: 1 },
      }),
    );
    expect(s.objects).toEqual([]);
    expect(s.beds).toHaveLength(1);
    expect(s.beds[0].objectId).toBeNull();
    expect(s.tasks).toHaveLength(1);
  });

  it("copies only known fields: nothing extra on a row reaches the model", () => {
    const dirty = {
      ...task(1, TODAY),
      createdBy: "user-1",
      email: "a@b.lt",
      photoUrl: "https://blob/x.jpg",
    };
    const s = trimGardenState(
      raw({
        tasks: [dirty],
        objects: [
          {
            id: "o1",
            kind: "tree",
            name: "x",
            plant: null,
            variety: null,
            geometry: { type: "point", x: 1, y: 2 },
            lat: 54.6,
          } as never,
        ],
        beds: [
          {
            id: "b1",
            name: "b",
            objectId: null,
            sunExposure: null,
            notes: null,
            address: "Gatvė 1",
          } as never,
        ],
        totals: { objects: 1, beds: 1, plants: 0, tasks: 1 },
      }),
    );
    const json = JSON.stringify(s);
    for (const leak of ["user-1", "a@b.lt", "blob", "geometry", "lat", "Gatvė 1", "createdBy"]) {
      expect(json, leak).not.toContain(leak);
    }
    expect(json).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(Object.keys(s).sort()).toEqual(
      [
        "beds",
        "garden",
        "notice",
        "objects",
        "omitted",
        "plants",
        "tasks",
        "today",
        "truncated",
      ].sort(),
    );
  });

  it("shortens long texts and strips line breaks", () => {
    const s = trimGardenState(
      raw({
        tasks: [task(1, TODAY, { title: "x".repeat(500), notes: "a\nb".repeat(200) })],
        totals: { objects: 0, beds: 0, plants: 0, tasks: 1 },
      }),
    );
    expect(Array.from(s.tasks[0].title)).toHaveLength(GARDEN_STATE_LIMITS.title);
    expect(Array.from(s.tasks[0].notes!).length).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.notes);
    expect(s.tasks[0].notes).not.toMatch(/\n/);
  });

  describe("size limit", () => {
    it("cuts every list at its limit and reports how many records were left out", () => {
      const many = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
      const s = trimGardenState(
        raw({
          objects: many(300, (i) => ({
            id: `o${i}`,
            kind: "tree" as const,
            name: "n",
            plant: null,
            variety: null,
          })),
          beds: many(300, (i) => ({
            id: `b${i}`,
            name: "n",
            objectId: null,
            sunExposure: null,
            notes: null,
          })),
          plants: many(500, (i) => ({
            id: `p${i}`,
            name: "n",
            nameEn: null,
            variety: null,
            quantity: 1,
            status: "planted" as const,
            bedId: "b1",
            objectId: null,
            plantedDate: null,
            expectedHarvestDate: null,
          })),
          tasks: many(500, (i) => task(i, day(i + 1))),
          totals: { objects: 1000, beds: 350, plants: 900, tasks: 800 },
        }),
      );
      expect(s.objects).toHaveLength(GARDEN_STATE_LIMITS.objects);
      expect(s.beds).toHaveLength(GARDEN_STATE_LIMITS.beds);
      expect(s.plants.length).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.plants);
      expect(s.tasks.length).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.upcomingTasks);
      expect(s.omitted).toEqual({
        objects: 1000 - s.objects.length,
        beds: 350 - s.beds.length,
        plants: 900 - s.plants.length,
        tasks: 800 - s.tasks.length,
      });
      expect(s.truncated).toBe(true);
      expect(size(s)).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.maxBytes);
    });

    it("keeps the whole result under the byte budget even with the longest texts (Lithuanian, multi-byte)", () => {
      const long = "ž".repeat(500);
      const s = trimGardenState(
        raw({
          objects: Array.from({ length: 80 }, (_, i) => ({
            id: `o${i}`,
            kind: "tree" as const,
            name: long,
            plant: long,
            variety: long,
          })),
          beds: Array.from({ length: 60 }, (_, i) => ({
            id: `b${i}`,
            name: long,
            objectId: `o${i}`,
            sunExposure: "full",
            notes: long,
          })),
          plants: Array.from({ length: 150 }, (_, i) => ({
            id: `p${i}`,
            name: long,
            nameEn: long,
            variety: long,
            quantity: 9,
            status: "planted" as const,
            bedId: `b${i}`,
            objectId: null,
            plantedDate: "2026-05-01",
            expectedHarvestDate: "2026-09-01",
          })),
          tasks: Array.from({ length: 300 }, (_, i) =>
            task(i, day(i - 100), { title: long, notes: long }),
          ),
          totals: { objects: 80, beds: 60, plants: 150, tasks: 300 },
        }),
      );
      expect(size(s)).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.maxBytes);
      expect(s.truncated).toBe(true);
      expect(
        s.omitted.plants + s.omitted.objects + s.omitted.beds + s.omitted.tasks,
      ).toBeGreaterThan(0);
    });

    it("an uncut garden reports nothing omitted", () => {
      const s = trimGardenState(
        raw({ tasks: [task(1, TODAY)], totals: { objects: 0, beds: 0, plants: 0, tasks: 1 } }),
      );
      expect(s.truncated).toBe(false);
    });

    it("counts records the query never fetched as omitted", () => {
      const s = trimGardenState(
        raw({ tasks: [task(1, TODAY)], totals: { objects: 0, beds: 0, plants: 0, tasks: 1500 } }),
      );
      expect(s.omitted.tasks).toBe(1499);
      expect(s.truncated).toBe(true);
    });
  });

  describe("overdue tasks are never the ones left out", () => {
    it("keeps every overdue task when the upcoming list is cut", () => {
      const overdue = Array.from({ length: 25 }, (_, i) => task(i, day(-30 + i)));
      const upcoming = Array.from({ length: 200 }, (_, i) => task(100 + i, day(i)));
      const s = trimGardenState(
        raw({
          tasks: [...overdue, ...upcoming],
          totals: { objects: 0, beds: 0, plants: 0, tasks: 225 },
        }),
      );
      const kept = new Set(s.tasks.map((t) => t.id));
      for (const t of overdue) expect(kept.has(t.id), t.id).toBe(true);
      expect(s.tasks.filter((t) => t.overdue)).toHaveLength(25);
      expect(s.tasks.filter((t) => !t.overdue)).toHaveLength(GARDEN_STATE_LIMITS.upcomingTasks);
      expect(s.omitted.tasks).toBe(225 - s.tasks.length);
    });

    it("marks overdue by the date only: due today is not overdue, yesterday is", () => {
      const s = trimGardenState(
        raw({
          tasks: [task(1, day(-1)), task(2, TODAY)],
          totals: { objects: 0, beds: 0, plants: 0, tasks: 2 },
        }),
      );
      expect(s.tasks.map((t) => [t.id, t.overdue])).toEqual([
        ["t1", true],
        ["t2", false],
      ]);
    });

    it("under byte pressure, other lists and upcoming tasks go before any overdue task", () => {
      const long = "ž".repeat(500);
      const overdue = Array.from({ length: 40 }, (_, i) =>
        task(i, day(-60 + i), { title: long, notes: long }),
      );
      const s = trimGardenState(
        raw({
          plants: Array.from({ length: 150 }, (_, i) => ({
            id: `p${i}`,
            name: long,
            nameEn: long,
            variety: long,
            quantity: 1,
            status: "planted" as const,
            bedId: null,
            objectId: `o${i}`,
            plantedDate: null,
            expectedHarvestDate: null,
          })),
          tasks: [
            ...overdue,
            ...Array.from({ length: 60 }, (_, i) => task(100 + i, day(i), { title: long })),
          ],
          totals: { objects: 0, beds: 0, plants: 150, tasks: 100 },
        }),
      );
      expect(s.tasks.filter((t) => t.overdue)).toHaveLength(40);
      expect(size(s)).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.maxBytes);
    });
  });

  describe("overdue tasks and the structure under a tight budget (QA D1)", () => {
    const long = "ž".repeat(500);
    const structure = () => ({
      objects: Array.from({ length: 300 }, (_, i) => ({
        id: `o${i}`,
        kind: "tree" as const,
        name: long,
        plant: long,
        variety: long,
      })),
      beds: Array.from({ length: 300 }, (_, i) => ({
        id: `b${i}`,
        name: long,
        objectId: `o${i}`,
        sunExposure: "full",
        notes: long,
      })),
      plants: Array.from({ length: 600 }, (_, i) => ({
        id: `p${i}`,
        name: long,
        nameEn: long,
        variety: long,
        quantity: 9,
        status: "planted" as const,
        bedId: `b${i % 300}`,
        objectId: null,
        plantedDate: "2026-05-01",
        expectedHarvestDate: "2026-09-01",
      })),
    });

    it("scenario 1: 100 overdue tasks with long multi-byte text + 200 upcoming: all 100 overdue kept, structure present", () => {
      const overdue = Array.from({ length: 100 }, (_, i) =>
        task(i, day(-200 + i), { title: long, notes: long }),
      );
      const upcoming = Array.from({ length: 200 }, (_, i) =>
        task(1000 + i, day(i), { title: long, notes: long }),
      );
      const s = trimGardenState(
        raw({
          ...structure(),
          tasks: [...overdue, ...upcoming],
          totals: { objects: 300, beds: 300, plants: 600, tasks: 300 },
        }),
      );
      expect(s.tasks.filter((t) => t.overdue)).toHaveLength(100);
      expect(s.objects.length).toBeGreaterThan(0);
      expect(s.beds.length).toBeGreaterThan(0);
      expect(s.plants.length).toBeGreaterThan(0);
      expect(size(s)).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.maxBytes);
      expect(s.omitted.tasks).toBe(300 - s.tasks.length);
    });

    it("scenario 2: 450 overdue + 20 upcoming: overdue are cut last, structure is not wiped, omitted is accurate", () => {
      const overdue = Array.from({ length: 450 }, (_, i) => task(i, day(-500 + i)));
      const upcoming = Array.from({ length: 20 }, (_, i) => task(1000 + i, day(i)));
      const s = trimGardenState(
        raw({
          ...structure(),
          tasks: [...overdue, ...upcoming],
          totals: { objects: 300, beds: 300, plants: 600, tasks: 470 },
        }),
      );
      const keptOverdue = s.tasks.filter((t) => t.overdue);
      expect(keptOverdue.length).toBeGreaterThanOrEqual(100);
      // Upcoming tasks go first: none stays while an overdue task was dropped.
      expect(s.tasks.filter((t) => !t.overdue)).toHaveLength(0);
      // The oldest overdue tasks are the ones kept.
      expect(keptOverdue[0].id).toBe("t0");
      expect(s.objects.length).toBeGreaterThan(0);
      expect(s.beds.length).toBeGreaterThan(0);
      expect(s.plants.length).toBeGreaterThan(0);
      expect(s.omitted.tasks).toBe(470 - s.tasks.length);
      expect(s.truncated).toBe(true);
      expect(size(s)).toBeLessThanOrEqual(GARDEN_STATE_LIMITS.maxBytes);
    });

    it("guarantee: 100 overdue tasks with the longest allowed Lithuanian titles always fit, whatever else is large", () => {
      const overdue = Array.from({ length: 100 }, (_, i) =>
        task(i, day(-300 + i), {
          title: long,
          notes: long,
          bedId: `b${i}`,
          plantId: `p${i}`,
          objectId: `o${i}`,
        }),
      );
      const s = trimGardenState(
        raw({
          ...structure(),
          tasks: overdue,
          totals: { objects: 300, beds: 300, plants: 600, tasks: 100 },
        }),
      );
      expect(s.tasks).toHaveLength(100);
      expect(s.omitted.tasks).toBe(0);
    });
  });

  describe("scopeReferences (QA O1)", () => {
    it("keeps references to this garden's records and nulls the rest", () => {
      const scoped = scopeReferences(
        raw({
          beds: [{ id: "b1", name: "b", objectId: "o-x", sunExposure: null, notes: null }],
          plants: [
            {
              id: "p1",
              name: "n",
              nameEn: null,
              variety: null,
              quantity: null,
              status: "planted",
              bedId: "b-x",
              objectId: "o1",
              plantedDate: null,
              expectedHarvestDate: null,
            },
          ],
          tasks: [task(1, TODAY, { bedId: "b1", plantId: "p-x", objectId: "o-x" })],
        }),
        { beds: new Set(["b1"]), objects: new Set(["o1"]), plants: new Set(["p1"]) },
      );
      expect(scoped.beds[0].objectId).toBeNull();
      expect(scoped.plants[0]).toMatchObject({ bedId: null, objectId: "o1" });
      expect(scoped.tasks[0]).toMatchObject({ bedId: "b1", plantId: null, objectId: null });
    });
  });
});
