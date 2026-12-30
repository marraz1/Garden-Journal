import { describe, expect, it } from "vitest";
import { fileText, task } from "./plan-export.testkit";
import {
  IMPORT_SERIES_PREFIX,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_TASKS,
  buildPlanExport,
  canonicalJson,
  importKey,
  parsePlanExport,
  planChecksum,
  type PlanExportTask,
} from "./plan-export";

describe("canonicalJson / planChecksum", () => {
  it("is independent of key order and ignores the checksum field", async () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      canonicalJson({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
    expect(await planChecksum({ a: 1, checksum: "x" })).toBe(await planChecksum({ a: 1 }));
    expect(await planChecksum({ a: 1 })).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe("buildPlanExport", () => {
  const input = {
    plants: [{ id: "p1", species: "apple", variety: "Antonovka" }],
    rules: [
      {
        species: "apple",
        names: { en: "Apple", lt: "Obelis" },
        rules: [{ id: "apple.prune", source: { title: "RHS", url: "https://example.org/a" } }],
      },
    ],
    locale: "lt" as const,
    now: new Date("2026-12-30T10:00:00Z"),
  };
  const demoTask = (over = {}) => ({
    title: "Genėti",
    notes: null,
    type: "pruning" as const,
    dueDate: "2027-03-10",
    status: "open",
    plantId: "p1",
    recurrence: null,
    recurrenceEndsAt: null,
    ruleId: "apple.prune",
    ...over,
  });

  it("exports open tasks with plant name, variety and source, and round-trips through parse", async () => {
    const doc = await buildPlanExport({
      ...input,
      tasks: [demoTask(), demoTask({ status: "done", dueDate: "2027-01-01" })],
    });
    expect(doc.tasks).toHaveLength(1);
    expect(doc.tasks[0]).toMatchObject({
      plant: { name: "Obelis", variety: "Antonovka" },
      sources: [{ title: "RHS", url: "https://example.org/a" }],
    });
    const parsed = await parsePlanExport(JSON.stringify(doc));
    expect(parsed.ok).toBe(true);
  });

  it("holds no user data or keys", async () => {
    const text = JSON.stringify(await buildPlanExport({ ...input, tasks: [demoTask()] }));
    expect(text).not.toMatch(/key|email|token|password/i);
  });
});

describe("parsePlanExport", () => {
  it("accepts a valid file", async () => {
    const r = await parsePlanExport(await fileText());
    expect(r.ok && r.plan.tasks[0].title).toBe("Prune apple trees");
  });

  it.each([
    ["not a string", undefined, "importInvalid"],
    ["not JSON", "{nope", "importInvalid"],
    ["an array", "[]", "importInvalid"],
    ["foreign format", JSON.stringify({ format: "x" }), "importInvalid"],
  ])("rejects %s", async (_n, raw, error) => {
    expect(await parsePlanExport(raw)).toEqual({ ok: false, error });
  });

  it("rejects an unsupported schema version with its own error", async () => {
    const raw = await fileText([task()], (d) => (d.schemaVersion = 2));
    expect(await parsePlanExport(raw)).toEqual({ ok: false, error: "importUnsupportedVersion" });
  });

  it("caps size before parsing (bytes, not characters)", async () => {
    expect(await parsePlanExport("x".repeat(MAX_IMPORT_BYTES + 1))).toEqual({
      ok: false,
      error: "importTooLarge",
    });
    // 3-byte characters: short in characters, over the cap in bytes.
    expect(await parsePlanExport("€".repeat(Math.ceil(MAX_IMPORT_BYTES / 3) + 1))).toEqual({
      ok: false,
      error: "importTooLarge",
    });
  });

  it("caps the task count", async () => {
    const many = Array.from({ length: MAX_IMPORT_TASKS + 1 }, () => task());
    expect(await parsePlanExport(await fileText(many))).toEqual({
      ok: false,
      error: "importTooManyTasks",
    });
    const max = Array.from({ length: MAX_IMPORT_TASKS }, (_, i) => task({ ruleId: `r.${i}` }));
    expect((await parsePlanExport(await fileText(max))).ok).toBe(true);
  });

  it("rejects an empty plan", async () => {
    expect(await parsePlanExport(await fileText([]))).toEqual({ ok: false, error: "importEmpty" });
  });

  it("detects tampering: an edit after export fails the checksum", async () => {
    const raw = await fileText(
      [task()],
      (d) => ((d.tasks as PlanExportTask[])[0].dueDate = "2027-04-01"),
      true,
    );
    expect(await parsePlanExport(raw)).toEqual({ ok: false, error: "importChecksum" });
    const edited = (await fileText()).replace("Prune apple trees", "Prune all trees");
    expect(await parsePlanExport(edited)).toEqual({ ok: false, error: "importChecksum" });
  });

  it("rejects a forged checksum shape", async () => {
    const raw = await fileText([task()], (d) => (d.checksum = "sha256:zz"));
    expect(
      (await parsePlanExport(raw.replace(/"checksum":"[^"]*"/, '"checksum":"sha256:zz"'))).ok,
    ).toBe(false);
  });

  const bad: [string, Partial<PlanExportTask>][] = [
    ["a non-date", { dueDate: "10/03/2027" }],
    ["an impossible date", { dueDate: "2027-02-30" }],
    ["a silly year", { dueDate: "1850-01-01" }],
    ["a far year", { dueDate: "2500-01-01" }],
    ["a bad type", { type: "dance" as never }],
    ["a blank title", { title: "   " }],
    ["a long title", { title: "x".repeat(121) }],
    ["long notes", { notes: "n".repeat(1501) }],
    ["a bad recurrence freq", { recurrence: { freq: "yearly", interval: 1 } as never }],
    ["a zero interval", { recurrence: { freq: "daily", interval: 0 } }],
    ["bad weekdays", { recurrence: { freq: "weekly", interval: 1, weekdays: [9] } }],
    ["an end date without a rule", { recurrenceEndsAt: "2027-05-01" }],
    [
      "an end before the start",
      { recurrence: { freq: "daily", interval: 1 }, recurrenceEndsAt: "2027-01-01" },
    ],
    ["a javascript: source", { sources: [{ title: "x", url: "javascript:alert(1)" }] }],
    ["a long variety", { plant: { name: "A", variety: "v".repeat(81) } }],
    ["a bad rule id", { ruleId: "A B" }],
    ["a NUL in the title", { title: "Prune\u0000" }],
    ["a lone surrogate in the title", { title: "Prune \ud800" }],
    ["a NUL in the notes", { notes: "a\u0000b" }],
    ["a lone surrogate in a plant name", { plant: { name: "A\udc00", variety: null } }],
    ["a NUL in a source title", { sources: [{ title: "x\u0000y", url: "https://example.org" }] }],
  ];
  it.each(bad)("rejects %s", async (_n, over) => {
    expect(await parsePlanExport(await fileText([task(over)]))).toEqual({
      ok: false,
      error: "importInvalid",
    });
  });

  it("rejects unknown fields (strict)", async () => {
    const raw = await fileText([{ ...task(), extra: 1 } as PlanExportTask]);
    expect((await parsePlanExport(raw)).ok).toBe(false);
  });

  it("accepts a weekly recurrence with weekdays and an end date", async () => {
    const r = await parsePlanExport(
      await fileText([
        task({
          recurrence: { freq: "weekly", interval: 2, weekdays: [1, 4] },
          recurrenceEndsAt: "2027-09-01",
        }),
      ]),
    );
    expect(r.ok).toBe(true);
  });
});

describe("importKey", () => {
  it("is stable, ignores the due date for rule-based tasks, and separates plants", async () => {
    const a = await importKey(task());
    expect(a).toMatch(new RegExp(`^${IMPORT_SERIES_PREFIX}apple\\.prune@[0-9a-f]{16}$`));
    expect(await importKey(task({ dueDate: "2028-03-10" }))).toBe(a);
    expect(await importKey(task({ plant: { name: "apple", variety: " antonovka " } }))).toBe(a);
    expect(await importKey(task({ plant: { name: "Apple", variety: "Other" } }))).not.toBe(a);
  });

  it("keys visitor-made tasks by type, title and date, never with the care: prefix", async () => {
    const k = await importKey(task({ ruleId: null, plant: null }));
    expect(k).toMatch(/^import:custom@[0-9a-f]{16}$/);
    expect(await importKey(task({ ruleId: null, dueDate: "2027-03-11" }))).not.toBe(
      await importKey(task({ ruleId: null })),
    );
  });
});
