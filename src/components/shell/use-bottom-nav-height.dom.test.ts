// @vitest-environment jsdom
// #219: the tab bar publishes its measured height so full-height screens end above it.
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOTTOM_NAV_VAR, useBottomNavHeight } from "./use-bottom-nav-height";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let height = 70;
let fire: (() => void) | null = null;
const disconnect = vi.fn();

function Bar() {
  const ref = useRef<HTMLElement>(null);
  useBottomNavHeight(ref);
  // eslint-disable-next-line react-hooks/refs -- passing the ref to a host element is the intended use
  return createElement("nav", { ref });
}

beforeEach(() => {
  height = 70;
  fire = null;
  disconnect.mockReset();
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        fire = cb;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  host.remove();
});

const read = () => document.documentElement.style.getPropertyValue(BOTTOM_NAV_VAR);

describe("useBottomNavHeight", () => {
  it("publishes the height, follows resizes and cleans up", async () => {
    await act(async () => root.render(createElement(Bar)));
    expect(read()).toBe("70px");
    height = 96; // larger system font, or a safe-area inset appearing
    await act(async () => fire!());
    expect(read()).toBe("96px");
    await act(async () => root.unmount());
    expect(disconnect).toHaveBeenCalled();
    expect(read()).toBe("");
  });
});
