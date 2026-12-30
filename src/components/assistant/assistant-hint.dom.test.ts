// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { ASSISTANT_HINT_KEY, PLAN_FIRST_RUN_HINT_ATTR } from "@/lib/assistant-hint";
import { AssistantHint } from "./assistant-hint";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function OpenBtn() {
  const { setOpen } = useAssistant();
  return createElement("button", { "data-testid": "opener", onClick: () => setOpen(true) });
}
function render() {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(
          AssistantProvider,
          null,
          createElement(ChatButton, { hasActiveGarden: true }),
          createElement(AssistantHint, { hasActiveGarden: true }),
          createElement(OpenBtn),
        ),
      }),
    );
  });
}
const hint = () => document.querySelector<HTMLElement>('[data-testid="assistant-hint"]');
const flush = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("AssistantHint", () => {
  it("shows once next to the button, without taking focus", () => {
    render();
    expect(hint()?.textContent).toContain("garden assistant");
    expect(document.activeElement).toBe(document.body);
    expect(document.querySelector('[role="status"]')).not.toBeNull();
  });

  it("dismiss hides it, stores the flag and it stays gone on remount", () => {
    render();
    act(() => hint()?.querySelector("button")?.click());
    expect(hint()).toBeNull();
    expect(localStorage.getItem(ASSISTANT_HINT_KEY)).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(hint()).toBeNull();
  });

  it("dismiss target is 44px and labelled", () => {
    render();
    const b = hint()?.querySelector("button");
    expect(b?.getAttribute("aria-label")).toBe("Dismiss the hint");
    expect(b?.className).toContain("size-11");
  });

  it("opening the window clears it for good", () => {
    render();
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="opener"]')?.click());
    expect(hint()).toBeNull();
    expect(localStorage.getItem(ASSISTANT_HINT_KEY)).not.toBeNull();
  });

  it("is not shown while the plan first-run hint is, and appears after it goes", async () => {
    const plan = document.createElement("div");
    plan.setAttribute(PLAN_FIRST_RUN_HINT_ATTR, "");
    document.body.append(plan);
    render();
    expect(hint()).toBeNull();
    expect(localStorage.getItem(ASSISTANT_HINT_KEY)).toBeNull();
    plan.remove();
    await flush();
    expect(hint()).not.toBeNull();
  });

  it("hides while a dialog is open without consuming the hint", async () => {
    render();
    const dlg = document.createElement("div");
    dlg.setAttribute("role", "dialog");
    document.body.append(dlg);
    await flush();
    expect(hint()).toBeNull();
    expect(localStorage.getItem(ASSISTANT_HINT_KEY)).toBeNull();
  });

  it("has key-for-key Lithuanian copy", () => {
    expect(lt.assistant.hint).toBeTruthy();
    expect(lt.assistant.hintDismiss).toBeTruthy();
  });
});
