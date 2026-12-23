// @vitest-environment jsdom
// #134 / #190: two tabs of the same garden keep their plan preferences in sync.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanPrefs } from "@/lib/plan/prefs";
import { usePlanPrefs } from "./use-plan-prefs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "gj:plan:g1";
let host: HTMLDivElement;
let root: Root;
let seen: PlanPrefs;
let write: (p: PlanPrefs) => void;

function Probe({ gardenId }: { gardenId: string }) {
  const [prefs, update] = usePlanPrefs(gardenId);
  useEffect(() => {
    seen = prefs;
    write = update;
  });
  return null;
}

const mount = (gardenId = "g1") => act(async () => root.render(createElement(Probe, { gardenId })));

/**
 * What another tab does: it writes localStorage (shared by both tabs) and the
 * browser then fires a `storage` event in THIS tab only. jsdom does not do the
 * second half on its own for same-window writes.
 */
const otherTabWrites = (value: string | null) =>
  act(async () => {
    if (value === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, value);
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: value }));
  });

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.localStorage.clear();
});

describe("usePlanPrefs across tabs", () => {
  it("picks up a change another tab stored, without a reload", async () => {
    await mount();
    expect(seen).toEqual({});
    await otherTabWrites(JSON.stringify({ background: false, hiddenKinds: ["tree"] }));
    expect(seen).toEqual({ background: false, hiddenKinds: ["tree"] });
    await otherTabWrites(JSON.stringify({ background: true, showNames: true }));
    expect(seen).toEqual({ background: true, showNames: true });
  });

  it("falls back to defaults when the other tab clears or corrupts the entry", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ background: false }));
    await mount();
    expect(seen).toEqual({ background: false });
    await otherTabWrites("{not json");
    expect(seen).toEqual({});
    await otherTabWrites(JSON.stringify({ showNames: true }));
    expect(seen).toEqual({ showNames: true });
    await otherTabWrites(null);
    expect(seen).toEqual({});
  });

  it("a write in this tab merges into what the other tab stored", async () => {
    await mount();
    await otherTabWrites(JSON.stringify({ background: false, futureKey: 7 }));
    await act(async () => write({ showNames: true }));
    expect(seen).toEqual({ background: false, showNames: true });
    // Unknown keys survive the merge: a newer tab's fields are not erased.
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual({
      background: false,
      futureKey: 7,
      showNames: true,
    });
  });

  it("removes its storage listener on unmount", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    await mount();
    const added = add.mock.calls.filter(([t]) => t === "storage").map(([, fn]) => fn);
    expect(added).toHaveLength(1);
    await act(async () => root.unmount());
    expect(remove.mock.calls.filter(([t]) => t === "storage").map(([, fn]) => fn)).toEqual(added);
    root = createRoot(host); // afterEach unmounts a live root
    add.mockRestore();
    remove.mockRestore();
  });

  it("is keyed per garden: another garden's key does not leak in", async () => {
    await mount("g1");
    await act(async () => {
      window.localStorage.setItem("gj:plan:g2", JSON.stringify({ background: false }));
      window.dispatchEvent(new StorageEvent("storage", { key: "gj:plan:g2" }));
    });
    expect(seen).toEqual({});
  });
});
