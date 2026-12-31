import type { TaskType } from "@/db/schema";
import {
  addDays,
  addMonths,
  format,
  getDaysInMonth,
  isAfter,
  parseISO,
  startOfMonth,
} from "date-fns";

export type RecurrenceFreq = "daily" | "weekly" | "monthly";

/**
 * Recurrence is stored on the task row rather than expanded into a table of
 * occurrences. When an occurrence is completed the next one is materialised —
 * see `nextDueDate`. `weekdays` uses ISO numbering: 1 = Monday … 7 = Sunday.
 */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  weekdays?: number[];
}

/** ISO weekday (1 = Monday … 7 = Sunday). */
function isoWeekday(date: Date): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

function toDate(value: Date | string): Date {
  return typeof value === "string" ? parseISO(value) : value;
}

export function toDateString(value: Date | string): string {
  return format(toDate(value), "yyyy-MM-dd");
}

export function isValidRule(rule: RecurrenceRule | null | undefined): rule is RecurrenceRule {
  if (!rule) return false;
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 365) return false;
  if (rule.freq === "weekly" && rule.weekdays) {
    if (rule.weekdays.length === 0) return false;
    if (rule.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return false;
  }
  return ["daily", "weekly", "monthly"].includes(rule.freq);
}

/**
 * The day of the month a monthly series is anchored to, or undefined when the
 * occurrence `current` does not sit on it. There is no stored anchor column, so
 * it is the day of the series' first occurrence (`seriesFirst`). It only counts
 * while `current` is where the series would naturally be (the anchor day, or the
 * last day of a month too short for it); an occurrence the user moved elsewhere
 * recurs from its own day instead (AI-16).
 */
export function monthlyAnchorDay(
  current: Date | string,
  seriesFirst: Date | string | null | undefined,
): number | undefined {
  if (!seriesFirst) return undefined;
  const cur = toDate(current);
  const anchor = toDate(seriesFirst).getDate();
  if (cur.getDate() !== Math.min(anchor, getDaysInMonth(cur))) return undefined;
  return anchor;
}

/**
 * The next due date strictly after `from`, or null when the rule is invalid or
 * the series has passed `endsAt`. `anchorDay` (monthly only, see
 * `monthlyAnchorDay`) keeps a series started on the 31st from drifting down to
 * the 28th after a short month.
 */
export function nextDueDate(
  rule: RecurrenceRule | null | undefined,
  from: Date | string,
  endsAt?: Date | string | null,
  anchorDay?: number,
): string | null {
  if (!isValidRule(rule)) return null;

  const current = toDate(from);
  let next: Date;

  switch (rule.freq) {
    case "daily":
      next = addDays(current, rule.interval);
      break;

    case "weekly": {
      const weekdays = [...new Set(rule.weekdays ?? [])].sort((a, b) => a - b);
      if (weekdays.length === 0) {
        next = addDays(current, 7 * rule.interval);
        break;
      }
      const currentDay = isoWeekday(current);
      const laterThisWeek = weekdays.find((d) => d > currentDay);
      if (laterThisWeek !== undefined) {
        next = addDays(current, laterThisWeek - currentDay);
      } else {
        // Jump to the Monday of the target week, then to its first weekday.
        const daysToNextMonday = 8 - currentDay;
        const skipWeeks = (rule.interval - 1) * 7;
        next = addDays(current, daysToNextMonday + skipWeeks + (weekdays[0] - 1));
      }
      break;
    }

    case "monthly":
      // Clamp to the last day of a short month, but keep aiming at the anchor day so
      // 31 Jan -> 28 Feb -> 31 Mar rather than 28 Mar.
      next = addMonths(startOfMonth(current), rule.interval);
      next.setDate(Math.min(anchorDay ?? current.getDate(), getDaysInMonth(next)));
      break;
  }

  if (endsAt && isAfter(next, toDate(endsAt))) return null;
  return format(next, "yyyy-MM-dd");
}

/**
 * Translation key plus interpolation values for rendering a rule in the UI.
 * Keeps all copy in messages/*.json rather than hardcoded strings.
 */
export function describeRecurrence(rule: RecurrenceRule): {
  key: string;
  values: Record<string, string | number>;
} {
  if (rule.freq === "weekly" && rule.weekdays?.length) {
    return {
      key: rule.interval === 1 ? "weeklyOnDays" : "everyNWeeksOnDays",
      values: {
        interval: rule.interval,
        days: [...rule.weekdays].sort((a, b) => a - b).join(","),
      },
    };
  }
  const suffix = rule.interval === 1 ? "Every" : "EveryN";
  return { key: `${rule.freq}${suffix}`, values: { interval: rule.interval } };
}

type SpawnSource = {
  gardenId: string;
  objectId: string | null;
  bedId: string | null;
  plantId: string | null;
  title: string;
  notes: string | null;
  type: TaskType;
  recurrence: RecurrenceRule | null;
  recurrenceEndsAt: string | null;
  seriesId: string | null;
  createdBy: string | null;
  id: string;
};

/**
 * Row for the next occurrence of a recurring task. Every link (object, bed,
 * plant) must be carried over or the series silently loses its target.
 */
export function nextOccurrenceValues(task: SpawnSource, dueDate: string) {
  return {
    gardenId: task.gardenId,
    objectId: task.objectId,
    bedId: task.bedId,
    plantId: task.plantId,
    title: task.title,
    notes: task.notes,
    type: task.type,
    dueDate,
    recurrence: task.recurrence,
    recurrenceEndsAt: task.recurrenceEndsAt,
    seriesId: task.seriesId ?? task.id,
    createdBy: task.createdBy,
  };
}
