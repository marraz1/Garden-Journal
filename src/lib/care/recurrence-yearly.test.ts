import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isValidRule,
  nextDueDate,
  nextOccurrenceValues,
  type RecurrenceRule,
} from "@/lib/recurrence";

/**
 * AW-17: a yearly care task is `{ freq: "monthly", interval: 12 }`. These tests
 * pin down how the existing recurrence module behaves for it. They document
 * behaviour; `src/lib/recurrence.ts` is not changed (no bug was proven).
 */
const YEARLY: RecurrenceRule = { freq: "monthly", interval: 12 };

describe("yearly rule validity", () => {
  it("is accepted by isValidRule", () => {
    expect(isValidRule(YEARLY)).toBe(true);
  });

  it("interval 12 is a legal monthly interval; 0 and 366 are not", () => {
    expect(isValidRule({ freq: "monthly", interval: 0 })).toBe(false);
    expect(isValidRule({ freq: "monthly", interval: 366 })).toBe(false);
    expect(isValidRule({ freq: "monthly", interval: 12.5 })).toBe(false);
  });
});

describe("yearly nextDueDate", () => {
  it("moves a plain date forward exactly one year", () => {
    expect(nextDueDate(YEARLY, "2026-03-15")).toBe("2027-03-15");
    expect(nextDueDate(YEARLY, "2026-12-31")).toBe("2027-12-31");
    expect(nextDueDate(YEARLY, "2026-01-01")).toBe("2027-01-01");
  });

  it("accepts a Date as well as a date string", () => {
    expect(nextDueDate(YEARLY, new Date(2026, 2, 15))).toBe("2027-03-15");
  });

  describe("leap day (29 February)", () => {
    it("a 29 Feb start lands on 28 Feb in a non-leap year", () => {
      expect(nextDueDate(YEARLY, "2028-02-29")).toBe("2029-02-28");
    });

    it("the series then stays on 28 Feb, even in the next leap year (permanent drift to the 28th)", () => {
      // Each occurrence is computed from the previous occurrence's due date, so the
      // clamp to 28 Feb is never undone. Documented behaviour, not a defect for the
      // dataset: rule windows may not contain 02-29 (monthDaySchema), so only a
      // user-created task on 29 Feb can drift.
      let due = "2028-02-29";
      const seen: string[] = [];
      for (let i = 0; i < 5; i++) {
        due = nextDueDate(YEARLY, due)!;
        seen.push(due);
      }
      expect(seen).toEqual(["2029-02-28", "2030-02-28", "2031-02-28", "2032-02-28", "2033-02-28"]);
    });

    it("a 28 Feb start in the year before a leap year does not jump to 29 Feb", () => {
      expect(nextDueDate(YEARLY, "2027-02-28")).toBe("2028-02-28");
    });

    it("a 28 Feb start in a leap year stays on 28 Feb", () => {
      expect(nextDueDate(YEARLY, "2028-02-28")).toBe("2029-02-28");
    });

    it("29 Feb to 29 Feb across a leap-to-leap step needs 48 months, not 12", () => {
      expect(nextDueDate({ freq: "monthly", interval: 48 }, "2028-02-29")).toBe("2032-02-29");
    });
  });

  describe("month ends", () => {
    it("31 January stays 31 January (January always has 31 days)", () => {
      expect(nextDueDate(YEARLY, "2026-01-31")).toBe("2027-01-31");
      expect(nextDueDate(YEARLY, "2027-01-31")).toBe("2028-01-31");
    });

    it("30 April stays 30 April", () => {
      expect(nextDueDate(YEARLY, "2026-04-30")).toBe("2027-04-30");
    });

    it("31 March, 31 May, 31 July, 31 August, 31 October and 31 December stay put", () => {
      for (const md of ["03-31", "05-31", "07-31", "08-31", "10-31", "12-31"]) {
        expect(nextDueDate(YEARLY, `2026-${md}`)).toBe(`2027-${md}`);
      }
    });

    it("28 February stays 28 February in a non-leap to non-leap step", () => {
      expect(nextDueDate(YEARLY, "2026-02-28")).toBe("2027-02-28");
    });
  });

  describe("day-31 drift", () => {
    it("never drifts: a 12-month step keeps the month, so a day that exists in it exists every year", () => {
      // Drift exists for interval 1 (31 Jan -> 28 Feb -> 28 Mar ...), not for 12.
      for (const [m, days] of [
        [1, 31],
        [3, 31],
        [4, 30],
        [5, 31],
        [6, 30],
        [7, 31],
        [8, 31],
        [9, 30],
        [10, 31],
        [11, 30],
        [12, 31],
      ] as const) {
        const mm = String(m).padStart(2, "0");
        let due = `2026-${mm}-${days}`;
        for (let i = 0; i < 30; i++) due = nextDueDate(YEARLY, due)!;
        expect(due).toBe(`2056-${mm}-${days}`);
      }
    });

    it("contrast: monthly interval 1 from 31 January does drift, which is why yearly uses 12", () => {
      const feb = nextDueDate({ freq: "monthly", interval: 1 }, "2026-01-31")!;
      expect(feb).toBe("2026-02-28");
      expect(nextDueDate({ freq: "monthly", interval: 1 }, feb)).toBe("2026-03-28");
    });
  });

  describe("many consecutive years", () => {
    it("keeps month and day for 100 years from a non-leap-day start", () => {
      let due = "2026-05-14";
      for (let i = 0; i < 100; i++) due = nextDueDate(YEARLY, due)!;
      expect(due).toBe("2126-05-14");
    });

    it("always advances by exactly one year and is strictly increasing", () => {
      let due = "2026-10-31";
      for (let year = 2027; year <= 2100; year++) {
        const next = nextDueDate(YEARLY, due)!;
        expect(next).toBe(`${year}-10-31`);
        expect(next > due).toBe(true);
        due = next;
      }
    });
  });

  describe("date-only: DST does not matter", () => {
    it("dates on and around EU DST changes keep their calendar day", () => {
      // 2027-03-28 and 2027-10-31 are the EU clock-change Sundays; the next year's are 03-26 and 10-29.
      // The module parses and formats local calendar dates only, never UTC instants.
      for (const d of [
        "2027-03-27",
        "2027-03-28",
        "2027-03-29",
        "2027-10-30",
        "2027-10-31",
        "2027-11-01",
      ]) {
        expect(nextDueDate(YEARLY, d)).toBe(`2028-${d.slice(5)}`);
      }
    });

    it("returns a yyyy-MM-dd string with no time component", () => {
      expect(nextDueDate(YEARLY, "2026-06-01")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe("recurrenceEndsAt", () => {
    it("returns the next date when it falls before the end date", () => {
      expect(nextDueDate(YEARLY, "2026-05-01", "2028-01-01")).toBe("2027-05-01");
    });

    it("returns the next date when it equals the end date (inclusive)", () => {
      expect(nextDueDate(YEARLY, "2026-05-01", "2027-05-01")).toBe("2027-05-01");
    });

    it("returns null when the next date is after the end date", () => {
      expect(nextDueDate(YEARLY, "2026-05-01", "2027-04-30")).toBeNull();
    });

    it("returns null when the end date is already behind the current occurrence", () => {
      expect(nextDueDate(YEARLY, "2026-05-01", "2026-01-01")).toBeNull();
    });

    it("treats null, undefined and empty-string end dates as no end", () => {
      expect(nextDueDate(YEARLY, "2026-05-01", null)).toBe("2027-05-01");
      expect(nextDueDate(YEARLY, "2026-05-01", undefined)).toBe("2027-05-01");
      expect(nextDueDate(YEARLY, "2026-05-01", "")).toBe("2027-05-01");
    });

    it("applies the end date to the clamped leap-day result", () => {
      expect(nextDueDate(YEARLY, "2028-02-29", "2029-02-28")).toBe("2029-02-28");
      expect(nextDueDate(YEARLY, "2028-02-29", "2029-02-27")).toBeNull();
    });

    it("a series with an end date terminates after the expected number of occurrences", () => {
      let due: string | null = "2026-05-01";
      let count = 0;
      while (due) {
        count += 1;
        due = nextDueDate(YEARLY, due, "2030-05-01");
        if (count > 50) throw new Error("series did not terminate");
      }
      // 2026 (start), then 2027, 2028, 2029, 2030 are created: five occurrences in total.
      expect(count).toBe(5);
    });
  });

  it("returns null for an invalid rule instead of guessing", () => {
    expect(nextDueDate({ freq: "monthly", interval: 0 }, "2026-05-01")).toBeNull();
    expect(nextDueDate(null, "2026-05-01")).toBeNull();
  });
});

describe("dataset parity: every recurrence in data/care-rules", () => {
  const dir = path.resolve(import.meta.dirname, "../../../data/care-rules");
  const rules = readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
    .flatMap((f) => {
      const json = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as {
        rules: { id: string; recurrence: RecurrenceRule | null }[];
      };
      return json.rules.map((r) => ({ file: f, id: r.id, recurrence: r.recurrence }));
    });

  it("reads the rule files", () => {
    expect(rules.length).toBeGreaterThan(50);
  });

  it("every non-null recurrence is accepted by isValidRule", () => {
    const bad = rules.filter((r) => r.recurrence !== null && !isValidRule(r.recurrence));
    expect(bad.map((r) => `${r.file} ${r.id}: ${JSON.stringify(r.recurrence)}`)).toEqual([]);
  });

  it("every non-null recurrence yields a strictly later next date", () => {
    for (const r of rules.filter((x) => x.recurrence !== null)) {
      const next = nextDueDate(r.recurrence, "2027-04-15");
      expect(next, `${r.file} ${r.id}`).not.toBeNull();
      expect(next! > "2027-04-15", `${r.file} ${r.id}`).toBe(true);
    }
  });

  it("yearly rules (monthly, interval 12) occur in the dataset and advance one year", () => {
    const yearly = rules.filter(
      (r) => r.recurrence?.freq === "monthly" && r.recurrence.interval === 12,
    );
    expect(yearly.length).toBeGreaterThan(0);
    for (const r of yearly) expect(nextDueDate(r.recurrence, "2027-04-15")).toBe("2028-04-15");
  });
});

describe("completing a yearly task materialises next year's task", () => {
  /**
   * Pure mirror of `completeTask` (src/actions/tasks.ts): it computes
   * `nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt)` and, when
   * non-null, inserts `nextOccurrenceValues(task, next)`. No DB is involved.
   */
  function complete(task: Parameters<typeof nextOccurrenceValues>[0] & { dueDate: string }) {
    const next = nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt);
    return next
      ? { next, spawned: nextOccurrenceValues(task, next) }
      : { next: null, spawned: null };
  }

  const base = {
    id: "t1",
    gardenId: "g1",
    objectId: "o1",
    bedId: null,
    plantId: "p1",
    title: "Prune apple tree while dormant",
    notes: "From the care plan",
    type: "pruning" as const,
    dueDate: "2027-03-01",
    recurrence: YEARLY,
    recurrenceEndsAt: null,
    seriesId: null,
    createdBy: "u1",
  };

  it("spawns the same task a year later and keeps links, title and rule", () => {
    const { next, spawned } = complete(base);
    expect(next).toBe("2028-03-01");
    expect(spawned).toMatchObject({
      dueDate: "2028-03-01",
      title: base.title,
      type: "pruning",
      objectId: "o1",
      plantId: "p1",
      recurrence: YEARLY,
      seriesId: "t1",
    });
  });

  it("the spawned task starts the series id and later occurrences keep it", () => {
    const first = complete(base).spawned!;
    const second = complete({ ...first, id: "t2", dueDate: first.dueDate }).spawned!;
    expect(second.seriesId).toBe("t1");
    expect(second.dueDate).toBe("2029-03-01");
  });

  it("spawns nothing once the next year is past recurrenceEndsAt", () => {
    expect(complete({ ...base, recurrenceEndsAt: "2027-12-31" })).toEqual({
      next: null,
      spawned: null,
    });
  });

  it("spawns nothing for a one-off task", () => {
    expect(complete({ ...base, recurrence: null }).spawned).toBeNull();
  });

  it("a leap-day task spawns on 28 Feb", () => {
    expect(complete({ ...base, dueDate: "2028-02-29" }).next).toBe("2029-02-28");
  });
});
