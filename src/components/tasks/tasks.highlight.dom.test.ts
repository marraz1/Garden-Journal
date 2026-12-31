// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { TaskRow as Task } from "@/lib/queries/tasks";
import { HIGHLIGHT_MS, rememberNewTasks } from "@/lib/new-task-highlight";

vi.mock("@/actions/tasks", () => ({
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  completeTask: vi.fn(),
  reopenTask: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/hooks/use-quick-add", () => ({
  useQuickAddDialog: () => ({ open: false, setOpen: () => {} }),
}));
vi.mock("./task-checkbox", () => ({ TaskCheckbox: () => null }));
vi.mock("./task-form-dialog", () => ({ TaskFormDialog: () => null }));

import { TasksView } from "./tasks-view";

/** AI-20: tasks the assistant just saved are highlighted briefly in the task list. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const task = (id: string): Task => ({
  id,
  title: `Task ${id}`,
  notes: null,
  type: "pruning",
  dueDate: "2027-03-01",
  status: "open",
  recurrence: null,
  bedId: null,
  bedName: null,
  plantId: null,
  objectId: null,
  bedObjectId: null,
  tag: null,
});

let container: HTMLDivElement;
let root: Root;

async function mount(strict = false) {
  const wrap = (n: ReturnType<typeof createElement>) =>
    strict ? createElement(StrictMode, null, n) : n;
  await act(async () =>
    root.render(
      wrap(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(TasksView, {
            gardenId: "g1",
            tasks: [task("a"), task("b"), task("c")],
            today: "2027-01-15",
            canEdit: true,
          }),
        }),
      ),
    ),
  );
}
const row = (id: string) => container.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("new tasks in the task list", () => {
  it("highlights exactly the tasks the assistant saved, then removes the highlight", async () => {
    rememberNewTasks(["a", "c"]);
    await mount();
    expect(row("a").dataset.highlight).toBe("true");
    expect(row("c").dataset.highlight).toBe("true");
    expect(row("b").dataset.highlight).toBeUndefined();
    await act(async () => {
      vi.advanceTimersByTime(HIGHLIGHT_MS + 50);
    });
    expect(row("a").dataset.highlight).toBeUndefined();
  });

  it("the highlight fades by a transition that reduced motion switches off", async () => {
    rememberNewTasks(["a"]);
    await mount();
    expect(row("a").className).toContain("transition-[background-color,box-shadow]");
    expect(row("a").className).toContain("motion-reduce:transition-none");
    // The cue is a ring and a tint, not movement, so it is still visible with reduced motion.
    expect(row("a").className).toContain("ring-2");
  });

  it("highlights nothing when the list is opened any other way, and only once", async () => {
    await mount();
    expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0);
    await act(async () => root.unmount());
    rememberNewTasks(["a"]); // stored while no list is open (navigating from another page)
    root = createRoot(container);
    await mount();
    expect(row("a").dataset.highlight).toBe("true");
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount();
    expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0);
  });

  it("highlights at once when the user is already on the list (the link does not remount it)", async () => {
    await mount();
    expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0);
    await act(async () => rememberNewTasks(["b"]));
    expect(row("b").dataset.highlight).toBe("true");
    expect(row("a").dataset.highlight).toBeUndefined();
    await act(async () => {
      vi.advanceTimersByTime(HIGHLIGHT_MS + 50);
    });
    expect(row("b").dataset.highlight).toBeUndefined();
    // consumed once: a remount does not highlight it again
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount();
    expect(container.querySelectorAll("[data-highlight]")).toHaveLength(0);
  });

  it("the highlight fades under StrictMode's repeated effects too", async () => {
    rememberNewTasks(["a"]);
    await mount(true);
    expect(row("a").dataset.highlight).toBe("true");
    await act(async () => {
      vi.advanceTimersByTime(HIGHLIGHT_MS + 50);
    });
    expect(row("a").dataset.highlight).toBeUndefined();
  });

  it("a second batch while the first is showing restarts the fade", async () => {
    await mount();
    await act(async () => rememberNewTasks(["a"]));
    await act(async () => {
      vi.advanceTimersByTime(HIGHLIGHT_MS - 1000);
    });
    await act(async () => rememberNewTasks(["c"]));
    expect(row("c").dataset.highlight).toBe("true");
    await act(async () => {
      vi.advanceTimersByTime(HIGHLIGHT_MS - 500);
    });
    expect(row("c").dataset.highlight).toBe("true");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(row("c").dataset.highlight).toBeUndefined();
  });
});
