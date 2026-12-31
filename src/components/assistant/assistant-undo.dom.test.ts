// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { ChatSnapshot, UndoState } from "@/lib/assistant/conversation";
import { ConversationLog } from "./assistant-conversation";

/** AI-15: the Undo button on a step that completed a task. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function snapshot(undo?: UndoState, undoError?: string): ChatSnapshot {
  return {
    messages: [
      { id: "u1", role: "user", text: "done" },
      {
        id: "a1",
        role: "assistant",
        kind: "text",
        text: "Done.",
        steps: [
          {
            id: "s1",
            tool: "complete_task",
            status: "done",
            ...(undo ? { undo } : {}),
            ...(undoError ? { undoError } : {}),
          },
        ],
      },
    ],
    busy: false,
    steps: [],
    pending: null,
  };
}

function render(snap: ChatSnapshot, onUndo?: (id: string) => void, locale: "en" | "lt" = "en") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(ConversationLog, { snapshot: snap, onUndo }),
      }),
    );
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = () =>
  [...container.querySelectorAll("button")].find((b) => /Undo|Atšaukti/.test(b.textContent ?? ""));

describe("Undo on a completed task", () => {
  it("shows a button that passes the step id and is at least 44px tall by class", () => {
    const onUndo = vi.fn();
    render(snapshot("available"), onUndo);
    expect(container.textContent).toContain("Marked the task done");
    const b = button()!;
    expect(b.className).toContain("min-h-11");
    act(() => b.click());
    expect(onUndo).toHaveBeenCalledWith("s1");
  });

  it("is in the app language", () => {
    render(snapshot("available"), vi.fn(), "lt");
    expect(container.textContent).toContain("Pažymėjau darbą atliktu");
    expect(button()?.textContent).toContain("Atšaukti");
  });

  it("is disabled while it runs, and says so when it is done or failed", () => {
    render(snapshot("working"), vi.fn());
    expect(button()!.disabled).toBe(true);
    render(snapshot("done"), vi.fn());
    expect(button()).toBeUndefined();
    expect(container.textContent).toContain("Undone");
    render(snapshot("failed"), vi.fn());
    expect(container.textContent).toContain("Could not undo");
    expect(button()!.disabled).toBe(false);
  });

  it("is not shown for a step without undo, or when no handler is given", () => {
    render(snapshot(), vi.fn());
    expect(button()).toBeUndefined();
    render(snapshot("available"));
    expect(button()).toBeUndefined();
  });

  it("a refusal for good shows the errors text and no button, in both languages (D1)", () => {
    render(snapshot("unavailable", "undoUnavailable"), vi.fn());
    expect(container.textContent).toContain(en.errors.undoUnavailable);
    expect(button()).toBeUndefined();
    render(snapshot("unavailable", "undoUnavailable"), vi.fn(), "lt");
    expect(container.textContent).toContain(lt.errors.undoUnavailable);
    expect(button()).toBeUndefined();
  });
});
