import { describe, expect, it } from "vitest";
import {
  ASSISTANT_HINT_KEY,
  isAssistantHintSeen,
  isAssistantHintVisible,
  markAssistantHintSeen,
} from "./assistant-hint";

const base = { buttonVisible: true, seen: false, windowOpen: false, planHintShown: false };

describe("assistant hint rules", () => {
  it("shows on first appearance", () => expect(isAssistantHintVisible(base)).toBe(true));
  it.each([
    { buttonVisible: false },
    { seen: true },
    { windowOpen: true },
    { planHintShown: true },
  ])("is hidden when %o", (patch) => {
    expect(isAssistantHintVisible({ ...base, ...patch })).toBe(false);
  });
  it("uses its own key namespace", () => {
    expect(ASSISTANT_HINT_KEY).toBe("gj-ai-hint-v1");
  });
  it("round-trips through storage", () => {
    const m = new Map<string, string>();
    const s = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    expect(isAssistantHintSeen(s)).toBe(false);
    markAssistantHintSeen(s);
    expect(isAssistantHintSeen(s)).toBe(true);
  });
  it("treats unreadable storage as seen and never throws on write", () => {
    const bad = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(isAssistantHintSeen(bad)).toBe(true);
    expect(isAssistantHintSeen(null)).toBe(true);
    expect(() => markAssistantHintSeen(bad)).not.toThrow();
  });
});
