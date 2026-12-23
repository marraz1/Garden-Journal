// @vitest-environment jsdom
// #118 / #190: the screen-reader announcement throttle.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThrottled } from "./use-throttled";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let shown: number;

function Probe({ value, ms = 1000 }: { value: number; ms?: number }) {
  const v = useThrottled(value, ms);
  useEffect(() => {
    shown = v;
  });
  return null;
}
const render = (value: number, ms?: number) =>
  act(async () => root.render(createElement(Probe, { value, ms })));
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("useThrottled", () => {
  it("starts with the initial value", async () => {
    await render(1);
    expect(shown).toBe(1);
  });

  it("applies the first change at once, then at most once per interval, ending on the last value", async () => {
    await render(1);
    await render(2);
    await tick(0);
    expect(shown).toBe(2);

    // A burst inside the interval: nothing new is shown until it elapses...
    await render(3);
    await tick(400);
    await render(4);
    await tick(400);
    await render(5);
    expect(shown).toBe(2);
    // ...then the trailing update carries the LAST value only.
    await tick(1000);
    expect(shown).toBe(5);
  });

  it("clears its pending timer when the value changes again (no stale update)", async () => {
    await render(1);
    await render(2);
    await tick(0);
    await render(3);
    const pending = vi.getTimerCount();
    await render(4);
    expect(vi.getTimerCount()).toBe(pending); // replaced, not stacked
    await tick(1000);
    expect(shown).toBe(4);
  });

  it("clears its timer on unmount and never updates afterwards", async () => {
    await render(1);
    await render(2);
    await tick(0);
    await render(3); // schedules the trailing update
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await tick(5000);
    expect(shown).toBe(2);
    expect(errors).not.toHaveBeenCalled();
    root = createRoot(host); // afterEach unmounts a live root
  });
});
