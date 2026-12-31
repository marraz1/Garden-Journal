import { describe, expect, it } from "vitest";
import { rememberNewTasks, takeNewTasks } from "./new-task-highlight";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("new task highlight hand-over", () => {
  it("gives the ids back once, then nothing", () => {
    const s = memory();
    rememberNewTasks(["a", "b"], 1000, s);
    expect(takeNewTasks(2000, s)).toEqual(new Set(["a", "b"]));
    expect(takeNewTasks(2000, s)).toEqual(new Set());
  });

  it("ignores a note older than ten minutes, and malformed or hostile content", () => {
    const s = memory();
    rememberNewTasks(["a"], 0, s);
    expect(takeNewTasks(10 * 60 * 1000 + 1, s)).toEqual(new Set());
    s.setItem("gj:new-tasks", "{not json");
    expect(takeNewTasks(5, s)).toEqual(new Set());
    s.setItem("gj:new-tasks", JSON.stringify({ at: 1, ids: ["ok", 5, { x: 1 }] }));
    expect(takeNewTasks(5, s)).toEqual(new Set(["ok"]));
  });

  it("does nothing without storage or without ids", () => {
    expect(() => rememberNewTasks(["a"], 1, null)).not.toThrow();
    expect(takeNewTasks(1, null)).toEqual(new Set());
    const s = memory();
    rememberNewTasks([], 1, s);
    expect(s.getItem("gj:new-tasks")).toBeNull();
  });
});
