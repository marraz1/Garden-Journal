// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { TaskRow as Task } from "@/lib/queries/tasks";

const h = vi.hoisted(() => ({
  createTask: vi.fn(),
  updateTask: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/actions/tasks", () => ({
  createTask: (...a: unknown[]) => h.createTask(...a),
  updateTask: (...a: unknown[]) => h.updateTask(...a),
  deleteTask: vi.fn(),
  completeTask: vi.fn(),
  reopenTask: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/hooks/use-quick-add", async () => {
  const React = await import("react");
  return {
    useQuickAddDialog: () => {
      const [open, setOpen] = React.useState(false);
      return { open, setOpen };
    },
  };
});
vi.mock("./task-checkbox", () => ({ TaskCheckbox: () => null }));
vi.mock("@/components/objects/object-picker", async () => {
  const React = await import("react");
  return {
    ObjectPicker: (p: {
      id?: string;
      value: string | null;
      onChange: (v: string | null) => void;
    }) =>
      React.createElement(
        "button",
        {
          type: "button",
          id: p.id,
          "data-testid": "picker",
          "data-value": p.value ?? "",
          onClick: () => p.onChange("o-new"),
        },
        "picker",
      ),
  };
});

import { TasksView } from "./tasks-view";
import { TaskFormDialog } from "./task-form-dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base: Task = {
  id: "t1",
  title: "Prune the apple tree",
  notes: null,
  type: "pruning",
  dueDate: "2026-12-16",
  status: "open",
  recurrence: null,
  bedId: null,
  bedName: null,
  plantId: null,
  objectId: null,
  bedObjectId: null,
  tag: null,
};

let container: HTMLDivElement;
let root: Root;

async function mount(node: React.ReactElement, messages = en, locale = "en") {
  await act(async () =>
    root.render(createElement(NextIntlClientProvider, { locale, messages, children: node })),
  );
}
const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel);

beforeEach(() => {
  h.createTask.mockReset().mockResolvedValue({ ok: true });
  h.updateTask.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("QA: surviving-mutant guards", () => {
  const form = (props: Partial<React.ComponentProps<typeof TaskFormDialog>> = {}) =>
    mount(
      createElement(TaskFormDialog, {
        gardenId: "g1",
        open: true,
        onOpenChange: vi.fn(),
        ...props,
      }),
    );

  it("a task with its own object AND a legacy bed prefills the task's own object, not the bed's", async () => {
    await form({ task: { ...base, objectId: "o-own", bedId: "b1", bedObjectId: "o-bed" } });
    expect(q("#task-object")!.getAttribute("data-value")).toBe("o-own");
    await act(async () => {
      q<HTMLFormElement>("form")!.requestSubmit();
    });
    expect(h.updateTask).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ objectId: "o-own", bedId: "b1" }),
    );
  });

  it("title-only edit of a plant-only legacy task keeps plantId", async () => {
    await form({ task: { ...base, plantId: "p1" } });
    await act(async () => {
      q<HTMLFormElement>("form")!.requestSubmit();
    });
    expect(h.updateTask).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ objectId: null, plantId: "p1", bedId: null }),
    );
  });

  it("the view switch has an accessible name", async () => {
    await mount(
      createElement(TasksView, { gardenId: "g1", tasks: [], today: "2026-12-16", canEdit: true }),
    );
    expect(q('[role="tablist"]')!.getAttribute("aria-label")).toBe(en.tasks.viewSwitch);
  });
});
