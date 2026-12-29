import { describe, expect, it, vi } from "vitest";
import { DEMO_STATE_VERSION } from "./model";
import { materialiseSeed } from "./seed";
import { DEMO_STORAGE_KEY, browserStorage, parseStored, serialize } from "./storage";
import { MemoryStorage, TODAY, makeState, seedJson } from "./testkit";

const garden = () => materialiseSeed(seedJson, TODAY, "en");

describe("parseStored", () => {
  it("empty storage is a first visit, not an error", () => {
    expect(parseStored(null)).toEqual({ kind: "empty" });
  });

  it("round-trips a valid envelope", () => {
    const out = parseStored(serialize(garden()));
    expect(out).toEqual({ kind: "loaded", garden: garden() });
  });

  it.each([
    ["not json", "{oops"],
    ["json null", "null"],
    ["an array", "[]"],
    ["a string", '"x"'],
    ["no version", JSON.stringify({ garden: garden() })],
    ["fractional version", JSON.stringify({ version: 1.5, garden: garden() })],
    ["negative version", JSON.stringify({ version: -1, garden: garden() })],
    ["invalid garden", JSON.stringify({ version: DEMO_STATE_VERSION, garden: { beds: [] } })],
    [
      "dangling reference",
      JSON.stringify({
        version: DEMO_STATE_VERSION,
        garden: { ...garden(), tasks: [{ ...garden().tasks[0], plantId: "ghost" }] },
      }),
    ],
    ["extra key", JSON.stringify({ version: DEMO_STATE_VERSION, garden: garden(), admin: true })],
  ])("corrupt storage (%s) resets with storage-corrupt", (_n, raw) => {
    expect(parseStored(raw)).toEqual({ kind: "reset", notice: "storage-corrupt" });
  });

  it("a newer version (rollback) resets with storage-outdated", () => {
    const raw = JSON.stringify({ version: DEMO_STATE_VERSION + 1, garden: garden() });
    expect(parseStored(raw)).toEqual({ kind: "reset", notice: "storage-outdated" });
  });

  it("an older version without a migration resets with storage-outdated", () => {
    const raw = JSON.stringify({ version: 0, garden: {} });
    expect(parseStored(raw)).toEqual({ kind: "reset", notice: "storage-outdated" });
  });

  it("applies a migration chain from an older version", () => {
    const legacy = JSON.stringify({ version: 0, legacyGarden: garden() });
    const migrations = {
      0: (e: Record<string, unknown>) => ({ garden: e.legacyGarden }),
    };
    expect(parseStored(legacy, migrations)).toEqual({ kind: "loaded", garden: garden() });
  });

  it("a throwing or invalid migration resets with storage-corrupt, never throws", () => {
    const raw = JSON.stringify({ version: 0 });
    expect(
      parseStored(raw, {
        0: () => {
          throw new Error("boom");
        },
      }),
    ).toEqual({ kind: "reset", notice: "storage-corrupt" });
    expect(parseStored(raw, { 0: () => null })).toEqual({
      kind: "reset",
      notice: "storage-corrupt",
    });
    expect(parseStored(raw, { 0: () => ({ garden: 1 }) })).toEqual({
      kind: "reset",
      notice: "storage-corrupt",
    });
  });
});

describe("state module persistence", () => {
  it("first load seeds and persists; a second module restores the same state", () => {
    const { state, storage } = makeState();
    expect(state.getState().notice).toBeNull();
    expect(storage.data.has(DEMO_STORAGE_KEY)).toBe(true);
    state.addPlant({ species: "apple", variety: "Lobo" });
    const second = makeState({ storage }).state;
    expect(second.getState().garden).toEqual(state.getState().garden);
  });

  it("corrupt storage falls back to the seed with a notice, and heals the stored value", () => {
    const storage = new MemoryStorage();
    storage.setItem(DEMO_STORAGE_KEY, "{broken");
    const { state } = makeState({ storage });
    const view = state.getState();
    expect(view.notice).toBe("storage-corrupt");
    expect(view.garden).toEqual(garden());
    expect(parseStored(storage.getItem(DEMO_STORAGE_KEY)).kind).toBe("loaded");
    state.dismissNotice();
    expect(state.getState().notice).toBeNull();
  });

  it("outdated storage falls back to the seed with storage-outdated", () => {
    const storage = new MemoryStorage();
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ version: 0 }));
    expect(makeState({ storage }).state.getState().notice).toBe("storage-outdated");
  });

  it("unreadable storage keeps working in memory with storage-unavailable", () => {
    const storage = new MemoryStorage();
    storage.failReads = true;
    const { state } = makeState({ storage });
    const view = state.getState();
    expect(view.notice).toBe("storage-unavailable");
    expect(view.persistent).toBe(false);
    expect(state.addPlant({ species: "plum" }).ok).toBe(true);
  });

  it("no storage at all (null) works in memory", () => {
    const { state } = makeState({ storage: null });
    expect(state.getState().notice).toBe("storage-unavailable");
    expect(state.reset().ok).toBe(true);
    expect(state.getState().notice).toBe("storage-unavailable");
  });

  it("a failing write (quota) keeps the change in memory and reports storage-write-failed", () => {
    const { state, storage } = makeState();
    storage.failWrites = true;
    expect(state.addPlant({ species: "plum" })).toMatchObject({ ok: true });
    const view = state.getState();
    expect(view.notice).toBe("storage-write-failed");
    expect(view.persistent).toBe(false);
    expect(view.garden.plants.some((p) => p.species === "plum" && p.id.startsWith("plant-"))).toBe(
      true,
    );
  });

  it("picks up a change written by another tab before acting", () => {
    const { state, storage } = makeState();
    const other = makeState({ storage }).state;
    other.addPlant({ species: "apple", variety: "Lobo" });
    const before = state.getState().garden.plants.length;
    expect(before).toBe(garden().plants.length + 1);
    const added = state.addPlant({ species: "pear" });
    expect(added.ok).toBe(true);
    const ids = state.getState().garden.plants.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("an externally cleared value reseeds without a notice", () => {
    const { state, storage } = makeState();
    state.addPlant({ species: "plum" });
    storage.data.clear();
    const view = state.getState();
    expect(view.notice).toBeNull();
    expect(view.garden).toEqual(garden());
  });
});

describe("browserStorage", () => {
  it("is null without a window (node)", () => {
    expect(browserStorage()).toBeNull();
  });

  it("returns window.localStorage when usable, null when it throws", () => {
    const mem = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: mem });
    expect(browserStorage()).toBe(mem);
    mem.failWrites = true;
    expect(browserStorage()).toBeNull();
    vi.unstubAllGlobals();
  });
});
