import { describe, expect, it } from "vitest";
import type { TaskType } from "@/db/schema";
import { nextDueDate, nextOccurrenceValues, type RecurrenceRule } from "@/lib/recurrence";
import { materialiseSeed } from "./seed";
import * as ops from "./lifecycle";
import type { DemoGarden, DemoTask } from "./model";
import { TODAY, seedJson } from "./testkit";

const seeded = (): DemoGarden => materialiseSeed(seedJson, TODAY, "en");

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
}

/** A garden holding one recurring task, to test completion in isolation. */
function withRecurring(
  dueDate: string,
  recurrence: RecurrenceRule,
  recurrenceEndsAt: string | null = null,
): { garden: DemoGarden; id: string } {
  const created = ok(
    ops.createTasks(seeded(), [
      {
        title: "Series",
        notes: "n",
        type: "watering",
        dueDate,
        plantId: "plant-tomato",
        recurrence,
        recurrenceEndsAt,
      },
    ]),
  );
  return { garden: created.garden, id: created.created[0] };
}

describe("createTasks", () => {
  it("creates open tasks, inherits the plant's bed and starts a series for recurrences", () => {
    const g = ok(
      ops.createTasks(seeded(), [
        { title: "One-off", type: "other", dueDate: "2026-07-01", plantId: "plant-potato" },
        {
          title: "Weekly",
          type: "watering",
          dueDate: "2026-07-02",
          recurrence: { freq: "weekly", interval: 1 },
        },
      ]),
    );
    const [a, b] = g.created.map((id) => g.garden.tasks.find((t) => t.id === id)!);
    expect(a).toMatchObject({ status: "open", bedId: "bed-veg-a", seriesId: null, notes: null });
    expect(b.seriesId).toBe(b.id);
  });

  it("keeps a caller-given seriesId, ruleId and proposalId", () => {
    const g = ok(
      ops.createTasks(seeded(), [
        {
          title: "x",
          type: "pruning",
          dueDate: "2026-07-01",
          seriesId: "my-series",
          ruleId: "apple.prune.formative",
          proposalId: "apple.prune.formative@plant-apple-melba@2026-07-01",
          recurrence: { freq: "monthly", interval: 12 },
        },
      ]),
    );
    expect(g.garden.tasks.at(-1)).toMatchObject({
      seriesId: "my-series",
      ruleId: "apple.prune.formative",
    });
  });

  it("accepts the new spraying type", () => {
    expect(
      ok(ops.createTasks(seeded(), [{ title: "s", type: "spraying", dueDate: "2026-07-01" }]))
        .created,
    ).toHaveLength(1);
  });

  it("does not mutate its input", () => {
    const before = seeded();
    const snapshot = structuredClone(before);
    ops.createTasks(before, [{ title: "x", type: "other", dueDate: "2026-07-01" }]);
    expect(before).toEqual(snapshot);
  });

  it("skips a repeated proposalId instead of duplicating", () => {
    const input = {
      title: "x",
      type: "pruning",
      dueDate: "2026-07-01",
      proposalId: "apple.prune.formative@plant-apple-melba@2026-07-01",
    };
    const g = ok(ops.createTasks(seeded(), [input, input]));
    expect(g.created).toHaveLength(1);
    expect(g.skipped).toEqual([input.proposalId]);
    const again = ok(ops.createTasks(g.garden, [input]));
    expect(again.created).toEqual([]);
    expect(again.garden.tasks).toHaveLength(g.garden.tasks.length);
  });

  const bad: [string, unknown, string][] = [
    ["not an array", { title: "x" }, "invalid-input"],
    ["empty batch", [], "invalid-input"],
    [
      "too large a batch",
      Array.from({ length: 201 }, () => ({ title: "x", type: "other", dueDate: "2026-07-01" })),
      "invalid-input",
    ],
    ["blank title", [{ title: "  ", type: "other", dueDate: "2026-07-01" }], "invalid-input"],
    ["unknown type", [{ title: "x", type: "dance", dueDate: "2026-07-01" }], "invalid-input"],
    [
      "unknown key",
      [{ title: "x", type: "other", dueDate: "2026-07-01", admin: 1 }],
      "invalid-input",
    ],
    ["bad date format", [{ title: "x", type: "other", dueDate: "01/07/2026" }], "invalid-date"],
    ["impossible date", [{ title: "x", type: "other", dueDate: "2026-02-30" }], "invalid-date"],
    ["missing date", [{ title: "x", type: "other" }], "invalid-date"],
    [
      "interval 0",
      [
        {
          title: "x",
          type: "other",
          dueDate: "2026-07-01",
          recurrence: { freq: "daily", interval: 0 },
        },
      ],
      "invalid-recurrence",
    ],
    [
      "interval 366",
      [
        {
          title: "x",
          type: "other",
          dueDate: "2026-07-01",
          recurrence: { freq: "daily", interval: 366 },
        },
      ],
      "invalid-recurrence",
    ],
    [
      "unknown freq",
      [
        {
          title: "x",
          type: "other",
          dueDate: "2026-07-01",
          recurrence: { freq: "hourly", interval: 1 },
        },
      ],
      "invalid-recurrence",
    ],
    [
      "bad weekday",
      [
        {
          title: "x",
          type: "other",
          dueDate: "2026-07-01",
          recurrence: { freq: "weekly", interval: 1, weekdays: [8] },
        },
      ],
      "invalid-recurrence",
    ],
    [
      "end without recurrence",
      [{ title: "x", type: "other", dueDate: "2026-07-01", recurrenceEndsAt: "2026-08-01" }],
      "invalid-recurrence",
    ],
    [
      "end before due",
      [
        {
          title: "x",
          type: "other",
          dueDate: "2026-07-01",
          recurrence: { freq: "daily", interval: 1 },
          recurrenceEndsAt: "2026-06-01",
        },
      ],
      "invalid-date",
    ],
    [
      "unknown plant",
      [{ title: "x", type: "other", dueDate: "2026-07-01", plantId: "ghost" }],
      "unknown-plant",
    ],
    [
      "unknown bed",
      [{ title: "x", type: "other", dueDate: "2026-07-01", bedId: "ghost" }],
      "unknown-bed",
    ],
    [
      "unsafe id",
      [{ title: "x", type: "other", dueDate: "2026-07-01", plantId: "a@b" }],
      "invalid-input",
    ],
    [
      "bad proposalId",
      [{ title: "x", type: "other", dueDate: "2026-07-01", proposalId: "nope" }],
      "invalid-input",
    ],
  ];
  it.each(bad)("rejects %s with ok:false", (_n, input, reason) => {
    expect(ops.createTasks(seeded(), input)).toMatchObject({ ok: false, reason });
  });

  it("is atomic: one bad entry creates nothing", () => {
    const before = seeded();
    const r = ops.createTasks(before, [
      { title: "good", type: "other", dueDate: "2026-07-01" },
      { title: "bad", type: "other", dueDate: "2026-07-01", plantId: "ghost" },
    ]);
    expect(r.ok).toBe(false);
    expect(before.tasks).toHaveLength(seeded().tasks.length);
  });

  it("enforces the task limit", () => {
    let g = seeded();
    while (g.tasks.length < 1000) {
      g = ok(
        ops.createTasks(
          g,
          Array.from({ length: Math.min(200, 1000 - g.tasks.length) }, () => ({
            title: "x",
            type: "other",
            dueDate: "2026-07-01",
          })),
        ),
      ).garden;
    }
    expect(
      ops.createTasks(g, [{ title: "x", type: "other", dueDate: "2026-07-01" }]),
    ).toMatchObject({
      ok: false,
      reason: "limit-exceeded",
    });
  });
});

describe("addPlant", () => {
  it("adds a plant with defaults and a fresh id", () => {
    const r = ok(
      ops.addPlant(seeded(), TODAY, {
        species: "apple",
        variety: "Lobo",
        plantedYear: 2020,
        bedId: "bed-orchard",
      }),
    );
    expect(r.garden.plants.at(-1)).toMatchObject({ id: r.plantId, quantity: 1, plantedYear: 2020 });
  });
  it.each([
    ["no species", {}, "invalid-input"],
    ["bad species", { species: "Apple Tree" }, "invalid-input"],
    ["future year", { species: "apple", plantedYear: 2027 }, "invalid-input"],
    ["year 1800", { species: "apple", plantedYear: 1800 }, "invalid-input"],
    ["quantity 0", { species: "apple", quantity: 0 }, "invalid-input"],
    ["unknown bed", { species: "apple", bedId: "ghost" }, "unknown-bed"],
    ["extra key", { species: "apple", x: 1 }, "invalid-input"],
    ["not an object", "apple", "invalid-input"],
  ])("rejects %s", (_n, input, reason) => {
    expect(ops.addPlant(seeded(), TODAY, input)).toMatchObject({ ok: false, reason });
  });
});

describe("completeTask", () => {
  it("completes a one-off task and spawns nothing", () => {
    const r = ok(ops.completeTask(seeded(), TODAY, "seed-water-tomato"));
    expect(r).toMatchObject({ spawnedId: null, nextDate: null });
    expect(r.garden.tasks.find((t) => t.id === "seed-water-tomato")).toMatchObject({
      status: "done",
      completedOn: TODAY,
    });
  });

  it("materialises the next occurrence from the DUE date, carrying every link", () => {
    const { garden, id } = withRecurring("2026-06-01", { freq: "weekly", interval: 1 });
    const r = ok(ops.completeTask(garden, TODAY, id));
    const spawned = r.garden.tasks.find((t) => t.id === r.spawnedId)!;
    expect(r.nextDate).toBe("2026-06-08"); // due + 7, not today + 7
    expect(spawned).toMatchObject({
      dueDate: "2026-06-08",
      status: "open",
      plantId: "plant-tomato",
      bedId: "bed-greenhouse",
      title: "Series",
      notes: "n",
      type: "watering",
      seriesId: id,
      completedOn: null,
    });
  });

  it("double completion creates no second occurrence", () => {
    const { garden, id } = withRecurring("2026-06-10", { freq: "daily", interval: 1 });
    const first = ok(ops.completeTask(garden, TODAY, id));
    const second = ok(ops.completeTask(first.garden, TODAY, id));
    expect(second).toMatchObject({ spawnedId: null, nextDate: null });
    expect(second.garden.tasks).toHaveLength(first.garden.tasks.length);
  });

  it("does not spawn when an open occurrence of the series is already on that date", () => {
    const { garden, id } = withRecurring("2026-06-10", { freq: "daily", interval: 1 });
    const manual = ok(
      ops.createTasks(garden, [
        { title: "Series", type: "watering", dueDate: "2026-06-11", seriesId: id },
      ]),
    );
    const r = ok(ops.completeTask(manual.garden, TODAY, id));
    expect(r.spawnedId).toBeNull();
    expect(r.garden.tasks.filter((t) => t.dueDate === "2026-06-11")).toHaveLength(1);
  });

  it("stops at recurrenceEndsAt", () => {
    const { garden, id } = withRecurring(
      "2026-06-10",
      { freq: "daily", interval: 5 },
      "2026-06-14",
    );
    expect(ok(ops.completeTask(garden, TODAY, id))).toMatchObject({
      spawnedId: null,
      nextDate: null,
    });
    const { garden: g2, id: id2 } = withRecurring(
      "2026-06-10",
      { freq: "daily", interval: 5 },
      "2026-06-15",
    );
    expect(ok(ops.completeTask(g2, TODAY, id2)).nextDate).toBe("2026-06-15");
  });

  it("a series started from a seeded task uses its seriesId", () => {
    const r = ok(ops.completeTask(seeded(), TODAY, "seed-water-cucumber"));
    expect(r.garden.tasks.find((t) => t.id === r.spawnedId)).toMatchObject({
      seriesId: "series-water-cucumber",
      dueDate: "2026-06-19",
    });
  });

  it("a task with recurrence but no seriesId gets series = its own id (main-app semantics)", () => {
    const g = seeded();
    const task: DemoTask = {
      ...g.tasks.find((t) => t.id === "seed-harvest-potato")!,
      recurrence: { freq: "daily", interval: 1 },
    };
    const r = ok(
      ops.completeTask(
        { ...g, tasks: g.tasks.map((t) => (t.id === task.id ? task : t)) },
        TODAY,
        task.id,
      ),
    );
    expect(r.garden.tasks.find((t) => t.id === r.spawnedId)?.seriesId).toBe(task.id);
  });

  it.each([
    ["unknown id", "ghost", "not-found"],
    ["non-string", 42, "invalid-input"],
    ["unsafe id", "a b", "invalid-input"],
    ["undefined", undefined, "invalid-input"],
  ])("rejects %s", (_n, input, reason) => {
    expect(ops.completeTask(seeded(), TODAY, input)).toMatchObject({ ok: false, reason });
  });
});

describe("parity with the main app (src/lib/recurrence.ts, completeTask in src/actions/tasks.ts)", () => {
  const cases: [string, RecurrenceRule, string, string | null][] = [
    ["daily", { freq: "daily", interval: 1 }, "2026-06-10", null],
    ["every 3 days", { freq: "daily", interval: 3 }, "2026-12-30", null],
    ["weekly", { freq: "weekly", interval: 1 }, "2026-06-10", null],
    ["every 2 weeks", { freq: "weekly", interval: 2 }, "2026-06-10", null],
    [
      "weekly Mon+Thu from Wed",
      { freq: "weekly", interval: 1, weekdays: [1, 4] },
      "2026-06-10",
      null,
    ],
    [
      "weekly Mon+Thu from Thu",
      { freq: "weekly", interval: 1, weekdays: [1, 4] },
      "2026-06-11",
      null,
    ],
    ["biweekly Mon from Sun", { freq: "weekly", interval: 2, weekdays: [1] }, "2026-06-14", null],
    ["monthly", { freq: "monthly", interval: 1 }, "2026-06-10", null],
    ["monthly from 31 Jan (clamps)", { freq: "monthly", interval: 1 }, "2026-01-31", null],
    ["monthly from 31 Mar", { freq: "monthly", interval: 1 }, "2026-03-31", null],
    ["monthly from 29 Feb leap", { freq: "monthly", interval: 1 }, "2028-02-29", null],
    ["yearly (monthly 12) from 28 Feb", { freq: "monthly", interval: 12 }, "2026-02-28", null],
    ["yearly from 29 Feb leap", { freq: "monthly", interval: 12 }, "2028-02-29", null],
    ["yearly from 31 Mar", { freq: "monthly", interval: 12 }, "2026-03-31", null],
    ["yearly across year end", { freq: "monthly", interval: 12 }, "2026-12-31", null],
    ["ends exactly on next", { freq: "weekly", interval: 1 }, "2026-06-10", "2026-06-17"],
    ["ends one day before next", { freq: "weekly", interval: 1 }, "2026-06-10", "2026-06-16"],
  ];

  it.each(cases)("%s", (_n, rule, due, endsAt) => {
    const { garden, id } = withRecurring(due, rule, endsAt);
    const before = garden.tasks.find((t) => t.id === id)!;
    const r = ok(ops.completeTask(garden, TODAY, id));
    const expected = nextDueDate(rule, due, endsAt);
    expect(r.nextDate).toBe(expected);
    if (expected === null) {
      expect(r.spawnedId).toBeNull();
      return;
    }
    // The main app's row builder defines which fields carry over.
    const main = nextOccurrenceValues(
      {
        gardenId: "g",
        objectId: null,
        bedId: before.bedId,
        plantId: before.plantId,
        title: before.title,
        notes: before.notes,
        type: before.type as TaskType,
        recurrence: before.recurrence,
        recurrenceEndsAt: before.recurrenceEndsAt,
        seriesId: before.seriesId,
        createdBy: null,
        id: before.id,
      },
      expected,
    );
    const spawned = r.garden.tasks.find((t) => t.id === r.spawnedId)!;
    for (const k of [
      "bedId",
      "plantId",
      "title",
      "notes",
      "type",
      "dueDate",
      "recurrence",
      "recurrenceEndsAt",
      "seriesId",
    ] as const) {
      expect(spawned[k], k).toEqual(main[k]);
    }
  });

  it("yearly edge dates land where the main app puts them", () => {
    expect(nextDueDate({ freq: "monthly", interval: 12 }, "2028-02-29")).toBe("2029-02-28");
    const { garden, id } = withRecurring("2028-02-29", { freq: "monthly", interval: 12 });
    expect(ok(ops.completeTask(garden, TODAY, id)).nextDate).toBe("2029-02-28");
  });
});

describe("rescheduleTask", () => {
  it("moves only that occurrence and keeps the series", () => {
    const { garden, id } = withRecurring("2026-06-10", { freq: "weekly", interval: 1 });
    const spawn = ok(ops.completeTask(garden, TODAY, id));
    const next = spawn.garden.tasks.find((t) => t.id === spawn.spawnedId)!;
    const r = ok(ops.rescheduleTask(spawn.garden, next.id, "2026-06-25"));
    const moved = r.garden.tasks.find((t) => t.id === next.id)!;
    expect(moved).toEqual({ ...next, dueDate: "2026-06-25" });
    expect(moved.seriesId).toBe(id);
    expect(r.garden.tasks.filter((t) => t.id !== next.id)).toEqual(
      spawn.garden.tasks.filter((t) => t.id !== next.id),
    );
  });

  it.each([
    ["unknown task", "ghost", "2026-06-25", "not-found"],
    ["bad id", 7, "2026-06-25", "invalid-input"],
    ["bad date", "seed-water-tomato", "tomorrow", "invalid-date"],
    ["impossible date", "seed-water-tomato", "2026-02-30", "invalid-date"],
    ["no date", "seed-water-tomato", undefined, "invalid-date"],
    ["done task", "seed-prune-melba", "2026-06-25", "task-done"],
  ])("rejects %s", (_n, taskId, date, reason) => {
    expect(ops.rescheduleTask(seeded(), taskId, date)).toMatchObject({ ok: false, reason });
  });
});

describe("removeTasks", () => {
  it("removes one occurrence and leaves the rest of the series", () => {
    const r = ok(ops.removeTasks(seeded(), { taskIds: ["seed-water-cucumber"] }));
    expect(r.removed).toEqual(["seed-water-cucumber"]);
    expect(r.garden.tasks.some((t) => t.id === "seed-water-cucumber")).toBe(false);
  });

  it("removes a whole series, including done occurrences", () => {
    const first = ok(ops.completeTask(seeded(), TODAY, "seed-water-cucumber"));
    expect(first.garden.tasks.filter((t) => t.seriesId === "series-water-cucumber")).toHaveLength(
      2,
    );
    const r = ok(ops.removeTasks(first.garden, { seriesId: "series-water-cucumber" }));
    expect(r.removed).toHaveLength(2);
    expect(r.garden.tasks.some((t) => t.seriesId === "series-water-cucumber")).toBe(false);
    expect(r.garden.tasks).toHaveLength(seeded().tasks.length - 1);
  });

  it("is atomic across ids", () => {
    const r = ops.removeTasks(seeded(), { taskIds: ["seed-water-tomato", "ghost"] });
    expect(r).toMatchObject({ ok: false, reason: "not-found" });
  });

  it.each([
    ["unknown series", { seriesId: "ghost" }, "not-found"],
    ["empty ids", { taskIds: [] }, "invalid-input"],
    ["both keys", { taskIds: ["a"], seriesId: "b" }, "invalid-input"],
    ["neither", {}, "invalid-input"],
    ["null", null, "invalid-input"],
    ["bad id", { taskIds: ["a b"] }, "invalid-input"],
  ])("rejects %s", (_n, input, reason) => {
    expect(ops.removeTasks(seeded(), input)).toMatchObject({ ok: false, reason });
  });
});
