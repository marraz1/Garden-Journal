// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingAdd } from "@/lib/plan/pending-add";

let pending: PendingAdd | null = null;
const clear = vi.fn();
vi.mock("@/hooks/use-pending-add", () => ({ usePendingAdd: () => ({ pending, clear }) }));

import { PlanModeContext } from "./plan-mode-context";
import { PlanPendingAdd } from "./plan-pending-add";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const setMode = vi.fn();
let container: HTMLDivElement;
let root: Root;

const render = (canEdit: boolean) =>
  act(async () =>
    root.render(
      createElement(
        PlanModeContext.Provider,
        { value: { mode: null, setMode } },
        createElement(PlanPendingAdd, { canEdit }),
      ),
    ),
  );

beforeEach(() => {
  pending = null;
  clear.mockReset();
  setMode.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

describe("PlanPendingAdd", () => {
  it.each(["tree", "bush", "plant", "other"] as const)(
    "starts quick mark for %s and clears the URL",
    async (kind) => {
      pending = { kind };
      await render(true);
      expect(setMode).toHaveBeenCalledWith({ type: "mark", kind });
      expect(clear).toHaveBeenCalledTimes(1);
    },
  );

  it("drops the intent for a viewer", async () => {
    pending = { kind: "tree" };
    await render(false);
    expect(setMode).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it.each(["bed", "greenhouse", "patch", "building", "water", "path", "hedge"] as const)(
    "starts drawing for %s and clears the URL",
    async (kind) => {
      pending = { kind };
      await render(true);
      expect(setMode).toHaveBeenCalledWith({ type: "draw", kind });
      expect(clear).toHaveBeenCalledTimes(1);
    },
  );

  it("drops a draw intent for a viewer", async () => {
    pending = { kind: "bed" };
    await render(false);
    expect(setMode).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("never arms the derived lawn", async () => {
    pending = { kind: "lawn" };
    await render(true);
    expect(setMode).not.toHaveBeenCalled();
  });

  it("does nothing without a pending add", async () => {
    await render(true);
    expect(setMode).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });
});
