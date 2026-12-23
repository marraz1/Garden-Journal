// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ replace: vi.fn(), search: "add=tree&x=1" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.search) }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/plan",
  useRouter: () => ({ replace: h.replace }),
}));

import { usePendingAdd } from "./use-pending-add";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const probe = { api: null as unknown as ReturnType<typeof usePendingAdd> };

function Probe() {
  const value = usePendingAdd();
  useEffect(() => {
    probe.api = value;
  });
  return null;
}

beforeEach(() => {
  h.replace.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(createElement(Probe)));
});
afterEach(() => act(() => root.unmount()));

describe("usePendingAdd.clear", () => {
  it("replaces the URL without scrolling to the top", () => {
    expect(probe.api.pending).toEqual({ kind: "tree" });
    probe.api.clear();
    expect(h.replace).toHaveBeenCalledWith("/plan?x=1", { scroll: false });
  });

  it("falls back to the bare path when nothing else is left", () => {
    h.search = "add=tree";
    act(() => root.render(createElement(Probe)));
    probe.api.clear();
    expect(h.replace).toHaveBeenCalledWith("/plan", { scroll: false });
    h.search = "add=tree&x=1";
  });
});
