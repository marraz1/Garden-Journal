import { describe, expect, it } from "vitest";
import {
  APP_STORAGE_KEYS,
  DEMO_STORAGE_KEYS,
  SETUP_STORAGE_KEY,
  clearSetup,
  loadSetup,
  saveSetup,
  type AiSetup,
} from "./ai-storage";

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const calls: string[] = [];
  return {
    data,
    calls,
    getItem: (k: string) => {
      calls.push(`get ${k}`);
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      calls.push(`set ${k}`);
      data.set(k, v);
    },
    removeItem: (k: string) => {
      calls.push(`remove ${k}`);
      data.delete(k);
    },
  };
}

const setup: AiSetup = {
  providerId: "otari",
  providerName: "Otari",
  router: "https://api.otari.ai/api/v1",
  model: "alibaba/qwen3.8-flash",
  key: "test-not-a-key",
};

describe("assistant setup storage", () => {
  it("uses names that are different from every name the /agent/ demo uses", () => {
    for (const mine of APP_STORAGE_KEYS) {
      expect(mine.startsWith("nsweb")).toBe(false);
      expect(DEMO_STORAGE_KEYS as readonly string[]).not.toContain(mine);
    }
    expect(new Set([...APP_STORAGE_KEYS, ...DEMO_STORAGE_KEYS]).size).toBe(
      APP_STORAGE_KEYS.length + DEMO_STORAGE_KEYS.length,
    );
  });

  it("round-trips, so the key survives a reload (a fresh read of the same store)", () => {
    const store = fakeStore();
    expect(loadSetup(store)).toBeNull();
    expect(saveSetup(setup, store)).toBe(true);
    expect(loadSetup(store)).toEqual(setup);
  });

  it("does not use a key the demo saved", () => {
    const demoProfiles = JSON.stringify({
      version: 1,
      selectedId: "a",
      profiles: [{ id: "a", key: "test-not-a-key", router: "x", model: "y" }],
    });
    const store = fakeStore(Object.fromEntries(DEMO_STORAGE_KEYS.map((k) => [k, demoProfiles])));
    expect(loadSetup(store)).toBeNull();
  });

  it("never reads, writes or removes a demo entry", () => {
    const store = fakeStore({ "nsweb-byok-profiles-v1": "demo" });
    saveSetup(setup, store);
    loadSetup(store);
    clearSetup(store);
    for (const call of store.calls) {
      for (const demo of DEMO_STORAGE_KEYS) expect(call.endsWith(` ${demo}`)).toBe(false);
    }
    expect(store.data.get("nsweb-byok-profiles-v1")).toBe("demo");
  });

  it("saving changes nothing else in the store (the demo's setup stays as it was)", () => {
    const demo = Object.fromEntries(DEMO_STORAGE_KEYS.map((k) => [k, `demo:${k}`]));
    const store = fakeStore(demo);
    saveSetup(setup, store);
    for (const [k, v] of Object.entries(demo)) expect(store.data.get(k)).toBe(v);
    expect([...store.data.keys()].filter((k) => !(k in demo))).toEqual([SETUP_STORAGE_KEY]);
  });

  it("ignores damaged or incomplete entries", () => {
    expect(loadSetup(fakeStore({ [SETUP_STORAGE_KEY]: "{not json" }))).toBeNull();
    expect(
      loadSetup(fakeStore({ [SETUP_STORAGE_KEY]: JSON.stringify({ ...setup, key: " " }) })),
    ).toBeNull();
    expect(loadSetup(fakeStore({ [SETUP_STORAGE_KEY]: JSON.stringify({ key: "k" }) }))).toBeNull();
  });

  it("reports a browser that refuses to store, and tolerates no storage at all", () => {
    const blocked = {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(saveSetup(setup, blocked)).toBe(false);
    expect(saveSetup(setup, null)).toBe(false);
    expect(loadSetup(null)).toBeNull();
  });

  it("is removed only by clearSetup", () => {
    const store = fakeStore();
    saveSetup(setup, store);
    clearSetup(store);
    expect(loadSetup(store)).toBeNull();
  });
});
