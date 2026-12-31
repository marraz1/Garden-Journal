import { describe, expect, it } from "vitest";
import {
  describeRecurrence,
  isValidRule,
  monthlyAnchorDay,
  nextDueDate,
  type RecurrenceRule,
} from "./recurrence";

describe("nextDueDate", () => {
  it("advances daily rules by the interval", () => {
    expect(nextDueDate({ freq: "daily", interval: 1 }, "2026-05-10")).toBe("2026-05-11");
    expect(nextDueDate({ freq: "daily", interval: 2 }, "2026-05-10")).toBe("2026-05-12");
  });

  it("crosses month and year boundaries", () => {
    expect(nextDueDate({ freq: "daily", interval: 3 }, "2026-05-30")).toBe("2026-06-02");
    expect(nextDueDate({ freq: "daily", interval: 1 }, "2026-12-31")).toBe("2027-01-01");
  });

  it("handles leap days", () => {
    expect(nextDueDate({ freq: "daily", interval: 1 }, "2028-02-28")).toBe("2028-02-29");
    expect(nextDueDate({ freq: "monthly", interval: 1 }, "2028-01-31")).toBe("2028-02-29");
  });

  it("clamps monthly overflow to the end of the shorter month", () => {
    expect(nextDueDate({ freq: "monthly", interval: 1 }, "2026-01-31")).toBe("2026-02-28");
    expect(nextDueDate({ freq: "monthly", interval: 3 }, "2026-03-31")).toBe("2026-06-30");
  });

  it("advances weekly rules without weekdays by whole weeks", () => {
    expect(nextDueDate({ freq: "weekly", interval: 1 }, "2026-05-10")).toBe("2026-05-17");
    expect(nextDueDate({ freq: "weekly", interval: 2 }, "2026-05-10")).toBe("2026-05-24");
  });

  it("picks the next selected weekday within the same week", () => {
    // 2026-05-11 is a Monday; next selected day is Thursday (4).
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [1, 4] }, "2026-05-11")).toBe(
      "2026-05-14",
    );
  });

  it("wraps to the following week when no selected weekday remains", () => {
    // 2026-05-14 is a Thursday, the last selected day, so wrap to Monday.
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [1, 4] }, "2026-05-14")).toBe(
      "2026-05-18",
    );
  });

  it("respects the week interval when wrapping", () => {
    // Every 2 weeks on Monday: skip a whole week before landing on Monday.
    expect(nextDueDate({ freq: "weekly", interval: 2, weekdays: [1] }, "2026-05-11")).toBe(
      "2026-05-25",
    );
  });

  it("treats Sunday as ISO weekday 7", () => {
    // 2026-05-17 is a Sunday; wrapping lands on the next Monday.
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [1, 7] }, "2026-05-17")).toBe(
      "2026-05-18",
    );
  });

  it("returns null once the series end date is passed", () => {
    expect(nextDueDate({ freq: "daily", interval: 1 }, "2026-05-10", "2026-05-10")).toBeNull();
    expect(nextDueDate({ freq: "daily", interval: 1 }, "2026-05-10", "2026-05-11")).toBe(
      "2026-05-11",
    );
  });

  it("returns null for missing or invalid rules", () => {
    expect(nextDueDate(null, "2026-05-10")).toBeNull();
    expect(nextDueDate({ freq: "daily", interval: 0 }, "2026-05-10")).toBeNull();
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [0] }, "2026-05-10")).toBeNull();
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [] }, "2026-05-10")).toBeNull();
  });

  it("de-duplicates weekdays", () => {
    expect(nextDueDate({ freq: "weekly", interval: 1, weekdays: [4, 4, 1] }, "2026-05-11")).toBe(
      "2026-05-14",
    );
  });
});

describe("isValidRule", () => {
  it("rejects out-of-range intervals", () => {
    expect(isValidRule({ freq: "daily", interval: 366 })).toBe(false);
    expect(isValidRule({ freq: "daily", interval: 1.5 })).toBe(false);
    expect(isValidRule({ freq: "daily", interval: 1 })).toBe(true);
  });
});

describe("describeRecurrence", () => {
  it("returns translation keys rather than prose", () => {
    expect(describeRecurrence({ freq: "daily", interval: 1 }).key).toBe("dailyEvery");
    expect(describeRecurrence({ freq: "daily", interval: 3 })).toEqual({
      key: "dailyEveryN",
      values: { interval: 3 },
    });
    expect(describeRecurrence({ freq: "weekly", interval: 1, weekdays: [4, 1] })).toEqual({
      key: "weeklyOnDays",
      values: { interval: 1, days: "1,4" },
    });
  });
});

describe("nextOccurrenceValues", () => {
  it("carries object, bed and plant links to the next occurrence", async () => {
    const { nextOccurrenceValues } = await import("@/lib/recurrence");
    const values = nextOccurrenceValues(
      {
        id: "t1",
        gardenId: "g",
        objectId: "o1",
        bedId: "b1",
        plantId: "p1",
        title: "Water",
        notes: null,
        type: "watering",
        recurrence: { freq: "daily", interval: 1 },
        recurrenceEndsAt: null,
        seriesId: null,
        createdBy: "u",
      },
      "2026-05-02",
    );
    expect(values).toMatchObject({
      objectId: "o1",
      bedId: "b1",
      plantId: "p1",
      dueDate: "2026-05-02",
      seriesId: "t1",
    });
  });
});

describe("monthly recurrence keeps the original day anchor (#259)", () => {
  const monthly = { freq: "monthly", interval: 1 } as const;

  /** Walks a series the way completeTask does, passing the anchor derived from the series start. */
  function walk(start: string, steps: number, rule: RecurrenceRule = monthly) {
    const out = [start];
    for (let i = 0; i < steps; i++) {
      const cur = out[out.length - 1];
      out.push(nextDueDate(rule, cur, null, monthlyAnchorDay(cur, start))!);
    }
    return out;
  }

  it("31 Jan -> 28 Feb -> 31 Mar -> 30 Apr -> 31 May (no drift)", () => {
    expect(walk("2026-01-31", 4)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
  });

  it("a leap year gives 29 Feb and returns to the 31st in March", () => {
    expect(walk("2028-01-31", 2)).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
  });

  it("an anchor of 30 or 29 clamps only where the month is shorter", () => {
    expect(walk("2026-01-30", 2)).toEqual(["2026-01-30", "2026-02-28", "2026-03-30"]);
    expect(walk("2026-01-29", 2)).toEqual(["2026-01-29", "2026-02-28", "2026-03-29"]);
    expect(walk("2028-01-29", 2)).toEqual(["2028-01-29", "2028-02-29", "2028-03-29"]);
  });

  it("every 12 months from 29 Feb lands on 28 Feb in common years and 29 Feb in leap years", () => {
    const yearly = { freq: "monthly", interval: 12 } as const;
    expect(walk("2028-02-29", 4, yearly)).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ]);
  });

  it("an interval of 2 keeps the anchor across skipped months", () => {
    const bi = { freq: "monthly", interval: 2 } as const;
    expect(walk("2026-01-31", 3, bi)).toEqual([
      "2026-01-31",
      "2026-03-31",
      "2026-05-31",
      "2026-07-31",
    ]);
  });

  it("a day-of-month still works without an anchor (plain clamp, the old behaviour)", () => {
    expect(nextDueDate(monthly, "2026-01-15")).toBe("2026-02-15");
  });

  it("a moved occurrence recurs from its own new day, not the series start", () => {
    // Series started on the 31st, this occurrence was moved to 10 Mar: the anchor must not drag it back.
    expect(monthlyAnchorDay("2026-03-10", "2026-01-31")).toBeUndefined();
    expect(
      nextDueDate(monthly, "2026-03-10", null, monthlyAnchorDay("2026-03-10", "2026-01-31")),
    ).toBe("2026-04-10");
  });

  it("an occurrence on the clamped day of a short month is on the anchor", () => {
    expect(monthlyAnchorDay("2026-02-28", "2026-01-31")).toBe(31);
    expect(monthlyAnchorDay("2026-03-31", "2026-01-31")).toBe(31);
    expect(monthlyAnchorDay("2026-03-31", null)).toBeUndefined();
  });

  it("endsAt still stops the series", () => {
    expect(nextDueDate(monthly, "2026-01-31", "2026-02-27", 31)).toBeNull();
  });
});
