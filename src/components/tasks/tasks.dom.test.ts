// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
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

import { TaskRow } from "./task-row";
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
const byText = (text: string, sel = "button") =>
  [...document.body.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent?.trim() === text);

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

describe("TaskRow object tag", () => {
  const row = (task: Task, messages = en, locale = "en") =>
    mount(
      createElement("ul", null, [
        createElement(TaskRow, {
          key: "r",
          task,
          canEdit: true,
          locale,
          onEdit: vi.fn(),
          onDelete: vi.fn(),
        }),
      ]),
      messages,
      locale,
    );

  it("shows the object's icon and name", async () => {
    await row({ ...base, objectId: "o1", tag: { kind: "tree", name: "Obelis" } });
    const tag = q('[data-testid="task-object-tag"]')!;
    expect(tag.textContent).toBe("Obelis");
    expect(tag.querySelector("svg")).not.toBeNull();
  });

  it("falls back to the kind label for an unnamed object, in the active language", async () => {
    await row({ ...base, tag: { kind: "tree", name: null } }, lt, "lt");
    expect(q('[data-testid="task-object-tag"]')!.textContent).toBe(lt.objectKinds.tree);
  });

  it("still shows a task linked only to a legacy bed", async () => {
    await row({ ...base, bedId: "b1", bedName: "Bed 1", tag: { kind: "bed", name: "Bed 1" } });
    expect(q('[data-testid="task-object-tag"]')!.textContent).toBe("Bed 1");
  });

  it("shows no tag for an unlinked task", async () => {
    await row(base);
    expect(q('[data-testid="task-object-tag"]')).toBeNull();
  });
});

describe("TasksView header", () => {
  it("puts Tasks and New on one row and the view switch on its own full-width row", async () => {
    await mount(
      createElement(TasksView, { gardenId: "g1", tasks: [], today: "2026-12-16", canEdit: true }),
    );
    const heading = q("h1")!;
    const add = byText("New")!;
    const tablist = q('[role="tablist"]')!;
    expect(add.parentElement).toBe(heading.parentElement);
    expect(heading.parentElement!.contains(tablist)).toBe(false);
    expect(tablist.className).toContain("w-full");
    expect(tablist.querySelectorAll('[role="tab"]')).toHaveLength(2);
  });

  it("hides New for a viewer", async () => {
    await mount(
      createElement(TasksView, { gardenId: "g1", tasks: [], today: "2026-12-16", canEdit: false }),
    );
    expect(byText("New")).toBeUndefined();
  });
});

describe("TaskFormDialog", () => {
  const form = (props: Partial<React.ComponentProps<typeof TaskFormDialog>> = {}) =>
    mount(
      createElement(TaskFormDialog, {
        gardenId: "g1",
        open: true,
        onOpenChange: vi.fn(),
        ...props,
      }),
    );
  const submit = async () =>
    act(async () => {
      q<HTMLFormElement>("form")!.requestSubmit();
    });
  const fillTitle = async (value: string) =>
    act(async () => {
      const input = q<HTMLInputElement>("#task-title")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("has one Object field outside More and no bed/plant selects", async () => {
    await form();
    expect(q("#task-object")).not.toBeNull();
    expect(document.body.textContent).not.toContain(en.tasks.linkToBed);
    expect(document.body.textContent).not.toContain(en.tasks.linkToPlant);
    expect(q('label[for="task-object"]')!.textContent).toBe(en.objectPicker.linkTo);
  });

  it("keeps recurrence and notes under More", async () => {
    await form();
    expect(q("#task-notes")).toBeNull();
    expect(document.body.textContent).not.toContain(en.tasks.recurrence.label);
    await act(async () => byText("More")!.click());
    expect(q("#task-notes")).not.toBeNull();
    expect(document.body.textContent).toContain(en.tasks.recurrence.label);
    expect(q('button[aria-expanded="true"]')).not.toBeNull();
  });

  it("sends the picked object id on create", async () => {
    await form();
    await fillTitle("Prune");
    await act(async () => q<HTMLButtonElement>("#task-object")!.click());
    await submit();
    expect(h.createTask).toHaveBeenCalledWith(
      "g1",
      expect.objectContaining({ title: "Prune", objectId: "o-new", bedId: null, plantId: null }),
    );
  });

  it("sends a null object when none is chosen", async () => {
    await form();
    await fillTitle("Prune");
    await submit();
    expect(h.createTask.mock.calls[0][1].objectId).toBeNull();
  });

  it("pre-fills a legacy bed task with the bed's object and keeps its legacy links untouched", async () => {
    await form({ task: { ...base, bedId: "b1", bedObjectId: "o-bed" } });
    expect(q("#task-object")!.getAttribute("data-value")).toBe("o-bed");
    await submit();
    expect(h.updateTask).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ objectId: "o-bed", bedId: "b1" }),
    );
  });

  it("drops the legacy links once the user picks another object", async () => {
    await form({ task: { ...base, bedId: "b1", plantId: "p1", bedObjectId: "o-bed" } });
    await act(async () => q<HTMLButtonElement>("#task-object")!.click());
    await submit();
    expect(h.updateTask).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ objectId: "o-new", bedId: null, plantId: null }),
    );
  });

  it("hides the field when the object is preset by the object page", async () => {
    await form({ objectId: "o9" });
    expect(q("#task-object")).toBeNull();
    await fillTitle("Water");
    await submit();
    expect(h.createTask.mock.calls[0][1].objectId).toBe("o9");
  });
});
