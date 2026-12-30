// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { AssistantProvider, useAssistant, useReportPlanEditing } from "./assistant-provider";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Plan({ editing }: { editing: boolean }) {
  useReportPlanEditing(editing);
  return null;
}
function OpenProbe() {
  const { open } = useAssistant();
  return createElement("output", { "data-testid": "open" }, String(open));
}

function render(hasActiveGarden: boolean, extra: ReactNode = null) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(
          AssistantProvider,
          null,
          createElement(ChatButton, { hasActiveGarden }),
          createElement(OpenProbe),
          extra,
        ),
      }),
    );
  });
}
const button = () => document.querySelector<HTMLButtonElement>('[data-testid="assistant-button"]');
const flush = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("ChatButton", () => {
  it("is shown with an accessible name when there is a garden", () => {
    render(true);
    expect(button()?.getAttribute("aria-label")).toBe("Open the garden assistant");
  });

  it("is absent without a garden", () => {
    render(false);
    expect(button()).toBeNull();
  });

  it("toggles the shared open state", () => {
    render(true);
    act(() => button()?.click());
    expect(document.querySelector('[data-testid="open"]')?.textContent).toBe("true");
  });

  it("hides while the plan is in a mark/draw mode and returns after", () => {
    render(true, createElement(Plan, { editing: true }));
    expect(button()).toBeNull();
    render(true, createElement(Plan, { editing: false }));
    expect(button()).not.toBeNull();
  });

  it("hides while a dialog is open and returns when it closes", async () => {
    render(true);
    const dlg = document.createElement("div");
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("data-state", "open");
    document.body.append(dlg);
    await flush();
    expect(button()).toBeNull();
    dlg.setAttribute("data-state", "closed");
    await flush();
    expect(button()).not.toBeNull();
  });
});
