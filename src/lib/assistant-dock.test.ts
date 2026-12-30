import { describe, expect, it } from "vitest";
import {
  ASSISTANT_DOCK_MIN_WIDTH,
  ASSISTANT_DOCK_QUERY,
  ASSISTANT_DOCK_STORAGE_KEY,
  effectiveDocked,
  parseDockPreference,
} from "./assistant-dock";
import { assistantWindowMode } from "./assistant-window";

describe("assistant dock rules", () => {
  it("offers docking only well above the 768px web breakpoint", () => {
    expect(ASSISTANT_DOCK_MIN_WIDTH).toBeGreaterThan(768);
    expect(ASSISTANT_DOCK_QUERY).toBe(`(min-width: ${ASSISTANT_DOCK_MIN_WIDTH}px)`);
  });

  it("uses its own versioned storage key", () => {
    expect(ASSISTANT_DOCK_STORAGE_KEY).toBe("gj-ai-dock-v1");
  });

  it("reads only 'docked' as docked; anything else is floating", () => {
    expect(parseDockPreference("docked")).toBe("docked");
    expect(parseDockPreference("floating")).toBe("floating");
    expect(parseDockPreference(null)).toBe("floating");
    expect(parseDockPreference("garbage")).toBe("floating");
  });

  it("falls back to floating when the viewport is too narrow", () => {
    expect(effectiveDocked("docked", true)).toBe(true);
    expect(effectiveDocked("docked", false)).toBe(false);
    expect(effectiveDocked("floating", true)).toBe(false);
  });

  it("window mode: docked only on the web, never on a phone", () => {
    expect(assistantWindowMode(true, true)).toBe("docked");
    expect(assistantWindowMode(true, false)).toBe("floating");
    expect(assistantWindowMode(true)).toBe("floating");
    expect(assistantWindowMode(false, true)).toBe("sheet");
  });
});
