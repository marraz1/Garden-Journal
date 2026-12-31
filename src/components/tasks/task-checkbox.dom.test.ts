// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  completeTask: vi.fn(),
  reopenTask: vi.fn(),
  release: null as null | (() => void),
}));
vi.mock("@/actions/tasks", () => ({
  completeTask: (...a: unknown[]) => h.completeTask(...a),
  reopenTask: (...a: unknown[]) => h.reopenTask(...a),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { TaskCheckbox } from "./task-checkbox";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  h.completeTask.mockReset();
  h.reopenTask.mockReset();
  h.reopenTask.mockResolvedValue({ ok: true, data: undefined });
  // completeTask stays in flight until the test lets it finish.
  h.completeTask.mockImplementation(
    () =>
      new Promise((resolve) => {
        h.release = () =>
          resolve({
            ok: true,
            data: { spawnedId: "next1", nextDate: "2026-02-28", alreadyDone: false },
          });
      }),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(defaultChecked = false) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(TaskCheckbox, { taskId: "t1", defaultChecked }),
      }),
    );
  });
  return host.querySelector("button[role=checkbox]") as HTMLButtonElement;
}

describe("TaskCheckbox double tap (#259)", () => {
  it("is disabled while the completion is in flight, so a second tap does nothing", async () => {
    const box = render();
    await act(async () => box.click());
    expect(h.completeTask).toHaveBeenCalledTimes(1);
    expect(box.disabled).toBe(true);
    await act(async () => box.click());
    expect(h.completeTask).toHaveBeenCalledTimes(1);
    expect(h.reopenTask).not.toHaveBeenCalled();
    await act(async () => h.release?.());
    expect(box.disabled).toBe(false);
  });

  it("unchecking after a completion removes the occurrence it spawned", async () => {
    const box = render();
    await act(async () => box.click());
    await act(async () => h.release?.());
    // The page revalidates after completing: the row now arrives as checked.
    render(true);
    await act(async () => box.click());
    expect(h.reopenTask).toHaveBeenCalledWith("t1", "next1");
  });
});
