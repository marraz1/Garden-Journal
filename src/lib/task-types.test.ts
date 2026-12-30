import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
import { taskType } from "@/db/schema";
import { taskSchema } from "@/lib/validation";
import { TASK_TYPES, TASK_TYPE_ICONS } from "./task-types";

const labelKey = (v: string) => `type${v.charAt(0).toUpperCase()}${v.slice(1)}`;
const base = { title: "x", dueDate: "2026-05-01" };

describe("task types", () => {
  it("lists exactly the enum values, with an icon each", () => {
    expect([...TASK_TYPES].sort()).toEqual([...taskType.enumValues].sort());
    for (const v of taskType.enumValues) expect(TASK_TYPE_ICONS[v]).toBeDefined();
  });

  it("has a label in both catalogs for every type", () => {
    for (const v of taskType.enumValues) {
      expect(en.tasks).toHaveProperty(labelKey(v));
      expect(lt.tasks).toHaveProperty(labelKey(v));
    }
  });

  it("validates spraying and every pre-existing type", () => {
    for (const v of [
      "watering",
      "fertilizing",
      "sowing",
      "planting",
      "weeding",
      "pruning",
      "harvest",
      "other",
      "spraying",
    ]) {
      expect(taskSchema.safeParse({ ...base, type: v }).success).toBe(true);
    }
  });

  it("still defaults to other and rejects unknown types", () => {
    expect(taskSchema.parse(base).type).toBe("other");
    expect(taskSchema.safeParse({ ...base, type: "mowing" }).success).toBe(false);
  });
});
